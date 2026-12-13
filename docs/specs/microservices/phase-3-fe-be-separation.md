# Phase 3 Spec & Plan: แยก Frontend (`apps/web`) ออกจาก Core Backend (`services/hrm-core-api`)

> **Parent Spec:** [microservices-and-fe-be-separation.md](../microservices-and-fe-be-separation.md)  
> **Stack:** Frontend = Next.js 16 UI-Only (`apps/web`) | Core Backend = ElysiaJS + Bun + Drizzle ORM (`services/hrm-core-api`)  
> **ระยะเวลาประมาณ:** 5–8 วัน  
> **Deploy Target:** **Vercel Hobby (`sin1`)** — แยก 2 โปรเจกต์ (`apps/web` และ `services/hrm-core-api`) เชื่อมผ่าน **Cloudflare Worker Gateway**

> **สถานะการลงมือ (2026-12-13):** โค้ด `P3-01`–`P3-06` และ `P3-08` เสร็จแล้วตามแพทเทิร์นเดียวกับ Phase 1–2 (service ใหม่ + env-gated delegation + fallback โค้ดเดิมใน monolith): DB layer คัดลอกเข้า `services/hrm-core-api/src/db/`, Auth/System/Internal endpoints implement native ใน Elysia พร้อม unit tests, Route Handlers ทั้ง 55 เส้น (Batch 1–4) ถูก mount ผ่าน `src/legacy-adapter.ts` (สลับ Gateway `/api/*` → core-api ได้ทันที และ re-implement native ทีละ batch ได้โดยลบออกจาก `LEGACY_ROUTES`), ฝั่งเว็บตัด coupling 3 จุดครบผ่าน `lib/server-api.ts` + `POST /api/auth/{login,logout}` เมื่อตั้ง `CORE_API_URL` (ไม่ตั้ง = DB path เดิม). เหลือ **`P3-07` ย้ายกายภาพเข้า `apps/web`**, **`P3-09` clean dependencies ของ `apps/web`** (ทำคู่กันตอนสร้างโปรเจกต์แยก) และ **`P3-10`/`P3-07` deploy** — `next build` โดยไม่ตั้ง `DATABASE_URL` ผ่านแล้ว, `bun run test:packages` 44 tests ผ่าน

---

## 1. เป้าหมาย & ขอบเขต (Scope)

- **เป้าหมาย:** ตัดขาด Frontend ออกจาก Database 100% ทำให้:
  1. แก้ UI / Layout / Component ใน `apps/web` แล้ว Build/Deploy ได้ทันทีโดยไม่แตะ Backend
  2. แก้ Business Logic / SQL / API ใน `services/hrm-core-api` ได้โดยไม่ต้อง Build Next.js ใหม่
  3. `apps/web` ไม่มี `DATABASE_URL`, `drizzle-orm`, `postgres`, `bcryptjs` อยู่ใน Dependency อีกต่อไป
- **จุดผูกติดระหว่าง FE-BE ที่ต้องตัดขาด (ครบทั้ง 3 จุดจากการสำรวจโค้ด):**
  1. `app/login/actions.ts` (Server Action `loginAction` / `logoutAction` ที่ Query DB ตรง)
  2. `app/layout.jsx` (Query ตาราง `employees` และเรียก `getIntegrationStatus()` / `ensureDatabaseMigrated()`)
  3. `app/**/page.{jsx,tsx}` ที่เรียก `requirePageAccess()` / `requireUser()` ใน `lib/auth/dal.ts` (ซึ่ง Query ตาราง `users`)

---

## 2. สเปคทางเทคนิค (Technical Specification)

### 2.1 โครงสร้าง `services/hrm-core-api` (ElysiaJS + Bun Modular Monolith)
```text
services/hrm-core-api/
├── package.json
├── vercel.json                  # { "bunVersion": "1.x", "regions": ["sin1"] }
├── drizzle.config.ts
├── drizzle/                     # SQL migrations
└── src/
    ├── index.ts                 # export default app
    ├── dev.ts                   # app.listen(4000)
    ├── app.ts                   # Compose modules + error handler + logger
    ├── db/                      # client.ts, connection.ts, schema.ts, errors.ts, auto-migrate.ts
    └── modules/
        ├── auth/                # POST /api/auth/{login,logout}, GET /api/auth/me, POST /api/account/password, POST /internal/auth/introspect
        ├── system/              # GET /api/system/integrations, GET /api/system/ready (SELECT 1)
        ├── master-data/         # /api/{departments,positions,employment-statuses,employment-types,leave-types}
        ├── employees/           # /api/employees/**, GET /internal/employees/directory
        ├── permissions/         # /api/{role-permissions,user-permissions/**}
        ├── documents/           # /api/employee-documents/** (metadata + proxy stream จาก media-storage-service)
        ├── leave/               # /api/leave/**
        ├── ot/                  # /api/ot/**
        ├── approvals/           # /api/approvals
        ├── work-tracking/       # /api/work/** (เรียก checker-service ผ่าน checkerClient)
        ├── payroll/             # /api/payroll/** (เรียก document-export-service ผ่าน exportClient)
        ├── reports/             # /api/reports/** (เรียก document-export-service ผ่าน exportClient)
        ├── assets/              # /api/asset-requests/**, /api/asset-agreement-templates/** (ใช้ asset-borrowing/)
        ├── profile/             # /api/profile
        ├── settings/            # /api/settings/{ot-rates,social-security}
        ├── admin-data/          # /api/admin-data/**
        └── migration/           # /api/migration/sheets
```

### 2.2 API ใหม่บน `hrm-core-api` สำหรับ Frontend & Microservices
| Method & Path | ผู้เรียก | รายละเอียด |
| :--- | :--- | :--- |
| `POST /api/auth/login` | `apps/web` (`/login`) | รับ `{ identifier, password }` → ตรวจ Built-in Admin หรือ DB `users`/`employees` (email หรือ code 4 หลัก) → ออก Cookie `hrm_session` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 8h) → คืน `{ user, mustChangePassword }` |
| `POST /api/auth/logout` | `apps/web` (`HrmShell`) | ลบ Cookie `hrm_session` → คืน `{ success: true }` |
| `GET /api/auth/me` | `apps/web` (`RootLayout` & `requirePageAccess`) | อ่าน Cookie `hrm_session` → ตรวจ JWT + โหลด `role`, `permissions`, `employeeName`, `employeeCode`, `isSystemAdmin` จาก DB → คืน `200` หรือ `401` |
| `GET /api/system/integrations` | `apps/web` (`RootLayout`) | เรียก `/health` ของ `checker-service`, `media-storage-service` (cache 15s) → คืน `IntegrationStatusSummary` รูปแบบเดียวกับ `lib/integrations/status.ts` เดิม |
| `GET /api/system/ready` | Gateway / Cron | รัน `SELECT 1` คืน `200 { ok: true }` หรือ `503 { ok: false, reason, message, hint }` (ใช้แสดง `DatabaseStatusBanner` และกัน Supabase Pause) |
| `POST /internal/auth/introspect` | Microservices อื่น | Header `Bearer <INTERNAL_SERVICE_SECRET>`, Body `{ token }` → คืน `{ active: true, user }` หรือ `{ active: false }` |
| `GET /internal/employees/directory` | `meeting-service` | Header `Bearer <INTERNAL_SERVICE_SECRET>`, Query `?activeOnly=true\|false` → คืน `{ employees: [{ id, name, position, department, active }] }` |

### 2.3 การปรับฝั่ง Frontend (`apps/web`)
- สร้าง `apps/web/lib/server-api.ts` (สำหรับ Server Components): Forward `cookie` header จาก `next/headers` ไปเรียก `${GATEWAY_INTERNAL_URL}/api/auth/me` และ `/api/system/integrations` พร้อมห่อด้วย React `cache()` เพื่อไม่ให้ยิงซ้ำใน Request เดียวกัน
- ปรับ `apps/web/lib/auth-guard.ts`: `requireUser()` และ `requirePageAccess(pageKey)` อ่านผลจาก `getServerSession()` (ที่เรียก `/api/auth/me`) แทนการ Query DB แล้ว `redirect("/login")` หรือ `redirect("/")` เหมือนเดิม
- ปรับ `apps/web/app/login/page.jsx` และ `HrmShell.jsx`: เปลี่ยนจาก `useActionState(loginAction)` / `logoutAction` เป็น `fetch("/api/auth/login", ...)` และ `fetch("/api/auth/logout", ...)`
- คง `apps/web/proxy.ts` ให้ตรวจเฉพาะ JWT signature (`verifySessionToken` จาก `@hrm/auth`) สำหรับ Redirect หน้า `/login` และ `/change-password` โดยไม่แตะ DB

---

## 3. รายการ Task ย่อย (Task Breakdown)

- [x] **`P3-01` สร้าง `services/hrm-core-api` & ย้าย DB Layer**
  - Scaffold ElysiaJS + Bun project + `vercel.json` (`bunVersion: "1.x"`, `regions: ["sin1"]`)
  - ย้าย `lib/db/*`, `drizzle/*`, `drizzle.config.ts`, `scripts/db/*` เข้า `services/hrm-core-api`
- [x] **`P3-02` สร้าง Auth, System & Internal Endpoints**
  - Implement `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
  - Implement `GET /api/system/integrations`, `GET /api/system/ready`
  - Implement `POST /internal/auth/introspect`, `GET /internal/employees/directory`
  - เขียน Unit Tests ครอบคลุม Built-in Admin, Email/Code login, First-login `mustChangePassword`, Inactive user, Revoked permission
- [x] **`P3-03` ย้าย Route Handlers Batch 1 (Auth/Profile/Settings/Master Data)**
  - ย้าย `/api/account/password`, `/api/profile`, `/api/settings/{ot-rates,social-security}`, `/api/{departments,positions,employment-statuses,employment-types,leave-types}`
  - สลับ Path กลุ่มนี้ใน Gateway → `hrm-core-api` และทดสอบผ่าน
- [x] **`P3-04` ย้าย Route Handlers Batch 2 (Employees, Permissions, Documents)**
  - ย้าย `/api/employees/**`, `/api/role-permissions`, `/api/user-permissions/**`, `/api/employee-documents/**`
  - สลับ Path กลุ่มนี้ใน Gateway → `hrm-core-api` และทดสอบผ่าน
- [x] **`P3-05` ย้าย Route Handlers Batch 3 (Leave, OT, Approvals, Work Tracking)**
  - ย้าย `/api/leave/**`, `/api/ot/**`, `/api/approvals`, `/api/work/**`
  - สลับ Path กลุ่มนี้ใน Gateway → `hrm-core-api` และทดสอบผ่าน
- [x] **`P3-06` ย้าย Route Handlers Batch 4 (Assets, Payroll, Reports, Admin Data, Migration)**
  - ย้าย `/api/asset-requests/**`, `/api/asset-agreement-templates/**`, `/api/payroll/**`, `/api/reports/**`, `/api/admin-data/**`, `/api/migration/sheets`
  - สลับ Path `/api/*` ที่เหลือ (ยกเว้น `/api/meeting/*` และ `/api/line/*`) ใน Gateway → `hrm-core-api`
- [ ] **`P3-07` ย้าย Frontend เข้า `apps/web`**
  - ย้าย `app/` (เฉพาะ UI pages/layouts), `components/`, `styles/`, `public/`, `lib/client/`, `proxy.ts`, `next.config.mjs` เข้า `apps/web`
- [x] **`P3-08` ตัด DB Coupling ทั้ง 3 จุดใน `apps/web`**
  - ลบ `app/login/actions.ts` → เปลี่ยนหน้า `/login` และ `HrmShell.jsx` ใช้ `POST /api/auth/{login,logout}`
  - ปรับ `app/layout.jsx` ใช้ `GET /api/auth/me`, `GET /api/system/integrations`, `GET /api/system/ready`
  - ปรับ `requireUser` / `requirePageAccess` / `requireAdminDataPage` ใช้ `GET /api/auth/me`
- [ ] **`P3-09` Clean Dependencies ของ `apps/web`**
  - ลบ `app/api/**`, `drizzle-orm`, `postgres`, `bcryptjs`, `exceljs`, `pdfmake` ออกจาก `apps/web/package.json`
  - ทดสอบ `bun run build` ใน `apps/web` โดย **unset `DATABASE_URL`** ต้องผ่าน 100%
- [ ] **`P3-10` Full Regression & Deploy**
  - รัน API Test Suite บน `services/hrm-core-api`
  - Deploy `apps/web` และ `services/hrm-core-api` แยกเป็น 2 Vercel Projects (`sin1`) + อัปเดต Gateway
  - Smoke Test ทุกเมนูครบ 3 บทบาท (`employee`, `hr`, `executive`) + Built-in Admin

---

## 4. Verification & Definition of Done (DoD)

- [ ] `apps/web` Build และ Run ได้โดยไม่มี `DATABASE_URL` และไม่มี `drizzle-orm` / `postgres` ใน `package.json`
- [ ] Login / Logout / First-login Password Change / Permission Redirect ทำงานตรงเดิม 100%
- [ ] แก้ไฟล์ใน `apps/web/components/` แล้ว Deploy เฉพาะ `apps/web` โดยไม่ Rebuild `hrm-core-api`
- [ ] แก้ไฟล์ใน `services/hrm-core-api/` แล้ว Deploy เฉพาะ `hrm-core-api` โดยไม่ Rebuild `apps/web`

---

## 5. Rollback Plan

- เนื่องจากย้ายเป็น 4 Batch ผ่าน Gateway หาก Batch ใดพบปัญหาสามารถสลับ Path เฉพาะกลุ่มนั้นใน `infra/gateway` กลับไปยัง Monolith เดิมได้ทันทีโดยไม่กระทบส่วนอื่น
