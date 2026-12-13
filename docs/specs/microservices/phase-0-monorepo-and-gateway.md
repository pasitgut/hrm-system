# Phase 0 Spec & Plan: Bun Monorepo, Shared Packages & API Gateway

> **Parent Spec:** [microservices-and-fe-be-separation.md](../microservices-and-fe-be-separation.md)  
> **Stack:** Bun Workspaces + Turborepo + ElysiaJS Plugins + Cloudflare Workers (Gateway)  
> **ระยะเวลาประมาณ:** 2–3 วัน  
> **Deploy Target:** Cloudflare Workers Free (Gateway, 0ms cold start, ไม่ผูกบัตร) + Next.js เดิมที่รันอยู่แล้ว

---

## 1. เป้าหมาย & ขอบเขต (Scope)

- **เป้าหมาย:** วางรากฐาน Monorepo, Shared Packages และ API Gateway เพื่อให้ Phase 1–5 สามารถแตก Microservice ทีละตัวได้โดยไม่ต้องแก้โครงสร้างซ้ำ และไม่กระทบพฤติกรรมระบบเดิมแม้แต่จุดเดียว
- **Non-goals (ยังไม่ทำใน Phase นี้):**
  - ยังไม่ย้ายหน้า UI เข้า `apps/web` (ทำใน Phase 3)
  - ยังไม่ย้าย Route Handlers จาก `app/api/**` (ทยอยทำใน Phase 1–5)

---

## 2. โครงสร้างไฟล์ที่จะสร้างใหม่

```text
hrm-system/
├── turbo.json
├── tsconfig.base.json
├── packages/
│   ├── contracts/
│   │   ├── package.json          # "@hrm/contracts"
│   │   └── src/{index,errors,auth,checker,storage,export}.ts
│   ├── auth/
│   │   ├── package.json          # "@hrm/auth"
│   │   └── src/{index,permissions,roles,page-access,jwt,elysia-plugin}.ts
│   ├── logger/
│   │   ├── package.json          # "@hrm/logger"
│   │   └── src/{index,redact}.ts
│   └── service-clients/
│       ├── package.json          # "@hrm/service-clients"
│       └── src/{index,http}.ts
└── infra/
    └── gateway/
        ├── package.json
        ├── wrangler.toml         # Cloudflare Worker + KV + Cron Triggers scaffold
        └── src/{index,routes}.ts
```

---

## 3. สเปคทางเทคนิค (Technical Specification)

### 3.1 `@hrm/auth` (ElysiaJS Plugins & Shared RBAC)
- Re-export `PERMISSIONS`, `ROLES`, `PAGE_ACCESS` จากจุดเดียว (ให้ทั้ง Next.js เดิมและทุก ElysiaJS service import จาก `@hrm/auth`)
- `verifySessionToken(token, secret)` ใช้ `jose` (รองรับทั้ง Node, Bun, Cloudflare Workers)
- `elysiaInternalAuthPlugin`: ตรวจ Header `Authorization: Bearer <INTERNAL_SERVICE_SECRET>` ด้วย `timingSafeEqual` (คืน `401` ถ้าไม่ตรง, `503` ถ้าไม่ได้ตั้งค่า secret)
- `elysiaUserAuthPlugin`: อ่าน `hrm_session` cookie → verify JWT → เรียก `introspect` (พร้อม in-memory TTL cache 15s) → แนบ `user` เข้า Elysia context

### 3.2 `@hrm/logger`
- Output JSON ต่อบรรทัด: `{ ts, level, service, requestId, method, path, status, durationMs, msg }`
- Redact keys อัตโนมัติ: `password`, `authorization`, `cookie`, `set-cookie`, `private_key`, `refresh_token`, `api_secret`, `channel_secret`, `access_token`

### 3.3 `infra/gateway` (Cloudflare Worker — Zero Dependencies)
- สร้าง/ส่งต่อ Header `X-Request-Id` (UUID) ทุก Request
- **Block จากภายนอกทันที (`404`):** `/internal/*`, `/v1/*`
- **Routing Table เริ่มต้น (Phase 0):** ทุก Path ที่ยังไม่แยก Proxy ไปยัง `ORIGIN_WEB_URL` (Next.js เดิม) แบบ Transparent (ส่งต่อ `Cookie`, `Set-Cookie`, Raw Body สำหรับ `/api/line/webhook` โดยไม่ parse body)
- **Cron Trigger Scaffold (`scheduled` handler):** เตรียมไว้สำหรับ Phase 5 (LINE retry 5m) และ Supabase daily ping

---

## 4. รายการ Task ย่อย (Task Breakdown)

- [x] **`P0-01` ตั้งค่า Bun Workspaces & Turborepo**
  - อัปเดต `package.json` root เพิ่ม `"workspaces": ["packages/*", "services/*", "apps/*", "infra/*"]`
  - สร้าง `turbo.json` สำหรับ task `build`, `typecheck`, `test`, `dev`
  - สร้าง `tsconfig.base.json` และให้ `tsconfig.json` เดิม extends โดยไม่ทำให้ `bun run typecheck` พัง
- [x] **`P0-02` สร้างแพ็กเกจ `@hrm/contracts`**
  - นิยาม Standard Error Schema (`{ success: false, error: string, code?: string, fieldErrors?: Record<string, string> }`)
  - นิยาม Zod v4 schemas สำหรับ `HealthResponse`, `AuthMeResponse`, `CheckerInspectionQuery/Response`, `StorageUploadInit/Chunk`, `ExportRenderRequest`
- [x] **`P0-03` สร้างแพ็กเกจ `@hrm/auth`**
  - ย้าย logic pure (ไม่แตะ DB) จาก `lib/auth/{permissions,roles,page-access}.ts` มาไว้ใน `packages/auth/src/` และให้ `lib/auth/*` เดิม re-export เพื่อไม่ให้ไฟล์เดิมพัง
  - เขียน `verifySessionToken` + `elysiaInternalAuthPlugin` + `elysiaUserAuthPlugin` พร้อม Unit Test
- [x] **`P0-04` สร้างแพ็กเกจ `@hrm/logger`**
  - เขียน JSON logger + `redactSecrets()` + Elysia request-logging plugin พร้อม Unit Test ตรวจว่า secret ไม่หลุดลง log
- [x] **`P0-05` สร้างแพ็กเกจ `@hrm/service-clients`**
  - เขียน Base `serviceFetch()` รองรับ `timeoutMs`, `X-Request-Id`, `Authorization: Bearer <INTERNAL_SERVICE_SECRET>`, และ Typed `ServiceClientError`
- [x] **`P0-06` สร้าง `infra/gateway` (Cloudflare Worker)**
  - เขียน `infra/gateway/src/index.ts` และ `routes.ts` (อ่าน upstream URLs จาก env vars: `WEB_ORIGIN`, `CORE_API_ORIGIN`, `CHECKER_ORIGIN`, `STORAGE_ORIGIN`, `EXPORT_ORIGIN`, `MEETING_ORIGIN`, `LINE_BOT_ORIGIN`)
  - ตรวจให้แน่ใจว่า `/internal/*` และ `/v1/*` ถูก Block จาก Public
  - สร้าง `wrangler.toml` (compatibility_date >= `2025-06-01`)
- [x] **`P0-07` Local Verification & Regression Check**
  - รัน `bun run typecheck:packages`, `bun run typecheck`, `bun run test:packages` (15/15 pass) และ Vitest auth/proxy suite (41/41 pass) ผ่าน 100%

---

## 5. Verification & Definition of Done (DoD)

- [ ] `bun install` และ `bun run typecheck` ผ่านทั้ง workspace
- [ ] Test suite เดิมทั้งหมด (`npm test` / `bun run test`) ผ่านโดยไม่มี Regression
- [ ] เรียก `/internal/anything` หรือ `/v1/anything` ผ่าน Gateway ได้ HTTP `404`
- [ ] Login / Logout ผ่าน Gateway เก็บ Cookie `hrm_session` แบบ Same-Origin ได้ปกติ

---

## 6. Rollback Plan

- Phase 0 ไม่เปลี่ยน Runtime Behavior ของแอปหลัก หากพบปัญหาจาก Gateway สามารถชี้ Traffic ตรงกลับไปที่ Vercel URL ของแอปเดิมได้ทันที
