# Spec & แผนการทำงาน: แยก Frontend / Backend และแยก Microservices ระบบ HRM

> **สถานะ:** Draft Specification & Execution Plan (Updated for 100% Free / No-Credit-Card Deployment)  
> **วันที่จัดทำ:** 2026-12-13  
> **ขอบเขตผู้ใช้งาน:** 10–20 คน (Internal Team)  
> **เงื่อนไขโครงสร้างพื้นฐาน:** **ฟรี 100% ไม่ผูกบัตรเครดิต (Zero-Cost / No-CC)**  
> **เป้าหมายหลัก:** แยก Frontend ออกจาก Backend อย่างชัดเจน และแยกระบบย่อยที่มีความผันผวนสูง/พึ่งพาบริการภายนอก (เช่น API Checker, LINE Bot, Meeting/Feedback + Playwright, Media/Drive Storage, Document Export) ออกเป็น Microservices เพื่อให้แก้ไข บำรุงรักษา ทดสอบ และ Deploy แยกส่วนได้ง่าย โดยไม่สร้างความซับซ้อนเกินจำเป็น และทำงานได้เสถียรภายใต้ Free Tier ที่ไม่ต้องผูกบัตรเครดิต

---

## 1. สรุปการสำรวจระบบปัจจุบัน (As-Is Assessment)

จากการสำรวจโค้ดใน Repository ปัจจุบัน (`hrm-system`):

| มิติ | สถานะปัจจุบัน | ข้อสังเกตสำหรับการแยกส่วน |
| :--- | :--- | :--- |
| **Framework & Runtime** | Next.js 16 (App Router) + React 19 + Tailwind v4 แบบ Full-stack Monolith | 25 หน้า (`app/**/page.{jsx,tsx}`), 68 API Route Handlers (`app/api/**/route.ts`) |
| **Frontend → DB Coupling** | **ต่ำมาก (แยกได้ง่ายกว่าที่คิด)** | โฟลเดอร์ `components/` ไม่มี import `@/lib/db` เลยแม้แต่ไฟล์เดียว; ฝั่ง UI เรียก API ผ่าน `fetch("/api/...")` ทั้งหมด (~89 จุด) |
| **จุดผูกติดระหว่าง FE กับ BE** | มีเพียง **3 จุดหลัก** | 1) `app/login/actions.ts` (Server Action ต่อ DB โดยตรง)<br>2) `app/layout.jsx` (Query `employees` และ `lib/integrations/status.ts` โดยตรง)<br>3) `app/*/page.jsx` เรียก `requirePageAccess()` ใน `lib/auth/dal.ts` ซึ่ง Query ตาราง `users` |
| **Database** | PostgreSQL (Supabase/Postgres 16) + Drizzle ORM | 29+ ตาราง, 8 Enums ใน `lib/db/schema.ts`, รัน Migration ผ่าน `drizzle/` และ `instrumentation.ts` |
| **External Integrations & Subsystems** | รวมอยู่ในโปรเซส Next.js เดียวกัน | - **API Checker** (`lib/work-tracking/checker.ts`) เก็บ `ci_session` และ Cache ใน Memory<br>- **LINE Leave & Calendar Bot** (`lib/line/*`) ใช้ Outbox/Job queue + Next.js `after()` + External Cron<br>- **T.HOME Meeting & Feedback** (`lib/meeting/*`, 9 ตาราง) ใช้ Raw SQL + `playwright-core` (Chromium) + Local Disk `uploads/feedback`<br>- **Media/Storage** (`lib/cloudinary.ts`, `lib/google-drive.ts`)<br>- **Document Export** (`lib/salary-slips/*` ซึ่งเป็น Stateless อยู่แล้ว + `lib/pdfmake/*` + `exceljs`)<br>- **Asset Borrowing** (`asset-borrowing/`) มีโครงสร้าง Hexagonal Architecture แยก Domain/Ports อยู่แล้ว |

---

## 2. หลักการออกแบบสถาปัตยกรรมเป้าหมาย (Target Architecture Principles)

1. **Right-Sized Microservices (ไม่แยกย่อยเกินจำเป็น):**
   - **แยกออกเป็น Microservice** เฉพาะระบบที่มีขอบเขตชัดเจน, เปลี่ยนแปลงบ่อยตามระบบภายนอก (เช่น Checker, LINE), มีภาระทรัพยากรเฉพาะทาง (Playwright Chromium, PDF/Excel rendering), หรือเป็น Bounded Context แยกต่างหาก (Meeting & Feedback)
   - **คงไว้เป็น Modular Monolith ใน `hrm-core-api`** สำหรับโดเมน HR แกนกลางที่ต้อง Join/Transaction ร่วมกันแน่น (`Auth`, `Employees`, `Master Data`, `Leave`, `OT`, `Approvals`, `Work Tracking DB`, `Payroll`, `Sheet Import`) เพื่อไม่ให้ต้องทำ Distributed Transaction หรือแก้โค้ดข้าม 5 เซอร์วิสเวลาปรับสูตรเงินเดือน/อนุมัติ
2. **Strangler Fig Pattern (ค่อยๆ แยกทีละส่วน ไม่ Rewrite ทั้งระบบ):**
   - คง Path เดิม `/api/*` ผ่าน API Gateway เพื่อให้ Frontend ใช้งานได้ต่อเนื่องในทุก Phase และ Rollback ได้ทันทีหากพบปัญหา
3. **Same-Origin Gateway สำหรับ Cookie & Auth:**
   - Browser เรียกทุกอย่างผ่าน Domain เดียว (`https://<domain>/*` และ `/api/*`) แล้ว Gateway ค่อย Route ไปยัง `apps/web` หรือ Microservice ที่รับผิดชอบ → ไม่ต้องปวดหัวกับ Cross-Origin Cookie / CORS และคงความปลอดภัย `HttpOnly; SameSite=Lax`
4. **Monorepo (`pnpm` หรือ `bun` Workspaces + Turborepo):**
   - รวม Frontend, Backend และทุก Microservice ไว้ใน Repo เดียวแต่แยกโฟลเดอร์และ `vercel.json` (serverless) ชัดเจน ทำให้แชร์ TypeScript DTO / Zod Schema / Permission Keys ได้โดยไม่ซ้ำซ้อน แต่สามารถ **Build / Test / Deploy แยกทีละ Service ได้อิสระ**

---

## 3. แผนผังสถาปัตยกรรมเป้าหมาย (Target Architecture)

```mermaid
flowchart TB
    Browser["Browser / Mobile Web\n(10-20 Users)"]
    LinePlatform["LINE Messaging Platform"]
    CFCron["Cloudflare Workers Cron\n(Free, No-CC)\nLINE Retry 5m / DB Daily Ping"]

    subgraph Edge["API Gateway (Cloudflare Workers Free — No-CC)"]
        GW["Unified Same-Origin Entry Point\n(100k req/day, 0ms cold start)"]
    end

    subgraph Frontend["Frontend Layer (Vercel Hobby Free — No-CC)"]
        Web["apps/web\nNext.js 16 UI-Only\n(Zero DB / Zero Backend SDK)"]
    end

    subgraph Core["Core Backend (Vercel Serverless Free — Bun + sin1)"]
        CoreAPI["services/hrm-core-api\n(ElysiaJS + Bun + Drizzle)\nAuth, Employees, Leave, OT,\nApprovals, Work DB, Payroll, Settings"]
    end

    subgraph Microservices["Microservices (ElysiaJS + Bun — 100% Free / No-CC / No Sleep / No Chromium)"]
        Checker["services/checker-service\nVercel Bun (sin1, 60s)\nNo 50-subrequest limit +\nKV/TTL Cache & Chunked API"]
        Storage["services/media-storage-service\nVercel Bun (sin1)\nCloudinary & Google Drive"]
        DocExport["services/document-export-service\nVercel Bun (sin1)\nStateless PDFMake & ExcelJS\n(Salary Slips, OT/Leave, Payroll, Meeting PDF)"]
        Meeting["services/meeting-service\nVercel Bun (sin1)\nMeetings, Join, Feedback,\nInternal Errors (Zero Chromium)"]
        LineBot["services/line-bot-service\nVercel Bun (sin1)\nLINE Webhook + Retry Handler"]
    end

    subgraph External["External Services (Free Tiers — No-CC)"]
        ExtChecker["checker.thomeinspector.com"]
        ExtCloud["Cloudinary Free\n(รูปทั้งหมด + รูป Feedback)"]
        ExtDrive["Google Drive Free (15 GB)\n(เอกสารพนักงาน)"]
        ExtGCal["Google Calendar API"]
    end

    subgraph Data["Data Layer (100% Free — No-CC)"]
        DBCore[("Supabase Free (PostgreSQL)\nSchema: core / public")]
        DBMeeting[("Supabase Free\nSchema: meeting (9 tables)")]
        DBLine[("Supabase Free\nSchema: line (5 tables)")]
        CFKV[("Cloudflare Workers KV\n(หรือ Supabase TTL Cache)\nChecker Session & Cache")]
    end

    Browser --> GW
    LinePlatform --> GW
    CFCron -->|"Every 5m"| LineBot
    CFCron -->|"Daily ping"| CoreAPI

    GW -->|"/* (Pages & Static)"| Web
    GW -->|"/api/auth/*, /api/employees/*,\n/api/leave/*, /api/ot/*, /api/work/*,\n/api/payroll/*, /api/approvals/*, ..."| CoreAPI
    GW -->|"/api/checker/*"| Checker
    GW -->|"/api/meeting/*"| Meeting
    GW -->|"/api/line/*"| LineBot
    GW -->|"/api/media/*"| Storage
    GW -->|"/api/salary-slips/*"| DocExport

    Web -. "SSR /api/auth/me\n(Forward Cookie)" .-> GW

    CoreAPI --> DBCore
    CoreAPI -->|"Internal HTTP"| Checker
    CoreAPI -->|"Internal HTTP"| Storage
    CoreAPI -->|"Internal HTTP"| DocExport
    CoreAPI -->|"Event / Webhook"| LineBot

    Checker --> ExtChecker
    Checker --> CFKV

    Meeting --> DBMeeting
    Meeting -->|"Internal HTTP (Auth + Directory)"| CoreAPI
    Meeting -->|"Upload Feedback Images"| Storage
    Meeting -->|"Render PDF/XLSX"| DocExport

    LineBot --> DBLine
    LineBot -->|"Internal HTTP (Leave/Auth)"| CoreAPI
    LineBot --> ExtGCal

    Storage --> ExtCloud
    Storage --> ExtDrive
```

---

## 4. โครงสร้าง Monorepo เป้าหมาย (Target Directory Layout)

```text
hrm-system/
├── package.json                         # Bun Workspaces root + turbo scripts
├── bun.lock                             # Shared lockfile
├── turbo.json
├── (ไม่มี Docker)                        # Production เป็น Vercel Serverless 100% — local dev ใช้ Supabase/test DB ภายนอก
├── infra/
│   └── gateway/
│       ├── wrangler.toml                # Cloudflare Worker (API Gateway + Cron Triggers + KV)
│       └── src/index.ts                 # Same-origin proxy & path routing (Zero deps)
├── packages/
│   ├── contracts/                       # Shared Zod / TypeBox schemas, DTOs, error types
│   ├── auth/                            # Shared PERMISSIONS, ROLES, PAGE_ACCESS, JWT & Elysia auth plugin
│   ├── service-clients/                 # Typed clients (Eden Treaty / fetch wrapper) + X-Request-Id
│   └── logger/                          # Structured JSON logger + secret redaction
├── apps/
│   └── web/                             # Frontend-only Next.js 16 (app/* UI, components/*, styles/*, public/*)
│       ├── next.config.mjs              # Dev rewrites → API Gateway
│       ├── proxy.ts                     # Lightweight JWT redirect only (no DB)
│       └── vercel.json
└── services/
    ├── hrm-core-api/                    # Core HRM Backend (ElysiaJS + Bun + Drizzle)
    │   ├── src/index.ts                 # export default app (Vercel serverless entry)
    │   ├── src/dev.ts                   # app.listen(4000) สำหรับ Local Dev
    │   ├── src/modules/{auth,employees,master-data,leave,ot,approvals,work-tracking,payroll,documents,assets,admin-data,migration,profile,settings}/
    │   ├── drizzle/                     # Core DB migrations
    │   └── vercel.json                  # { "bunVersion": "1.x", "regions": ["sin1"] }
    ├── checker-service/                 # Microservice 1: Checker Integration & Cache (ElysiaJS + Bun)
    ├── media-storage-service/           # Microservice 2: Cloudinary & Google Drive Gateway (ElysiaJS + Bun)
    ├── document-export-service/         # Microservice 3: Stateless PDFMake & ExcelJS Renderer (ElysiaJS + Bun)
    │   └── assets/                      # Thai fonts (THSarabunNew, Prompt-Regular), salary slip template.xlsx, logos
    ├── meeting-service/                 # Microservice 4: Meeting, Join, Feedback — Zero Chromium (ElysiaJS + Bun)
    └── line-bot-service/                # Microservice 5: LINE Leave Bot + Calendar Retry Handler (ElysiaJS + Bun)
```

> **มาตรฐาน Backend Framework (ElysiaJS + Bun):**
> - ใช้ **ElysiaJS + Bun Workspaces** สำหรับทุก Service ใน `services/*` (สอดคล้องกับ `bun.lock` ที่มีอยู่แล้วใน Repo)
> - **Vercel Serverless Entry (`src/index.ts`):** `export default app` โดย **ห้ามเรียก `.listen()`** ในไฟล์นี้ และตั้ง `vercel.json` เป็น `{ "bunVersion": "1.x", "regions": ["sin1"] }` (แยก `src/dev.ts` สำหรับรัน `.listen(port)` ในเครื่อง)
> - **Type-Safety ข้าม Service:** ใช้ **Eden Treaty (`@elysiajs/eden`)** หรือ `packages/service-clients` ร่วมกับ **Standard Schema (Zod v4 เดิมของโปรเจกต์)** หรือ Elysia `t` (TypeBox) + `@elysiajs/openapi`
> - **Workspace Imports:** ใช้ชื่อแพ็กเกจ `@hrm/contracts`, `@hrm/auth`, `@hrm/service-clients`, `@hrm/logger` แทน `@/*` ข้ามโปรเจกต์ เพื่อให้ Vercel Bun Bundler resolve ได้ 100%
> - **API Gateway (`infra/gateway`):** ใช้ Plain Cloudflare Worker (ไม่มี Dependency หนัก, 0ms cold start, ส่งผ่าน Raw Body สำหรับ LINE Webhook ได้ตรงๆ) และหากย้าย Service ใดไป Cloudflare Workers ในอนาคต ใช้ `new Elysia({ adapter: CloudflareAdapter }).compile()` ได้ทันที

---

## 5. สเปคงานรายบริการ (Detailed Service Specifications)

### 5.1 Frontend (`apps/web`)

| หัวข้อ | รายละเอียดสเปค |
| :--- | :--- |
| **ความรับผิดชอบ** | แสดงผล UI ทั้ง 25 หน้า, จัดการ State ฝั่ง Client, Theme (Light/Dark), ฟอร์ม, ตาราง และเรียก API ผ่าน Gateway |
| **สิ่งที่ต้องตัดออก** | ห้ามมี Dependency `drizzle-orm`, `postgres`, `bcryptjs`, `playwright-core`, `pdfmake`, `exceljs` (ฝั่ง server), `lib/db/*`, `lib/line/*`, `lib/work-tracking/checker.ts` |
| **การแก้จุดผูกติด (Decoupling)** | 1. **Login/Logout:** ยกเลิก Server Action `app/login/actions.ts` → เปลี่ยนฟอร์ม `/login` และปุ่ม Logout ใน `HrmShell.jsx` ให้เรียก `POST /api/auth/login` และ `POST /api/auth/logout`<br>2. **RootLayout (`app/layout.jsx`):** แทนที่การ Query DB `employees` + `getIntegrationStatus()` ด้วยการเรียก `GET /api/auth/me` และ `GET /api/system/integrations` (ส่งต่อ `Cookie` header จาก Server Component ไปยัง Gateway)<br>3. **Page Guard (`requirePageAccess`):** เปลี่ยนจาก Query DB ใน `lib/auth/dal.ts` เป็นการตรวจผลจาก `GET /api/auth/me` (cache ต่อ request ด้วย React `cache()`)<br>4. **API Client Layer:** สร้าง `apps/web/lib/api-client.ts` รวมศูนย์การเรียก `/api/*`, จัดการ Error 401 (redirect `/login`), 503 (แสดง `DatabaseStatusBanner`), และรองรับ `NEXT_PUBLIC_API_BASE_URL` (default เป็น relative `""` เมื่อผ่าน Gateway) |
| **Route Preservation** | คง URL หน้าเว็บเดิมทั้งหมด (`/`, `/login`, `/employees`, `/work-tracking`, `/ot`, `/leave`, `/assets`, `/approvals`, `/payroll`, `/reports`, `/documents`, `/settings/*`, `/meetings`, `/feedback`, `/internal-errors`, `/join/[token]`) |
| **UI Convention** | คงตาม `AGENTS.md` และ `docs/DESIGN_SYSTEM.md` ทุกประการ |

---

### 5.2 Microservice 1: `checker-service` (ลำดับความสำคัญสูงสุด — Pilot)

| หัวข้อ | รายละเอียดสเปค |
| :--- | :--- |
| **ที่มาในระบบเดิม** | `lib/work-tracking/checker.ts` + logic ดึง/จัดกลุ่ม Checker ใน `app/api/work/_shared.ts`, `app/api/work/route.ts`, `app/api/work/sub-status/route.ts` |
| **ปัญหาที่แก้ไข** | 1) เมื่อ `checker.thomeinspector.com` เปลี่ยนหน้า Login/โครงสร้าง JSON แก้และ Deploy แค่ Service นี้ได้ทันที<br>2) แก้ปัญหา `ci_session` และ `checkerCache` หายเมื่อ Serverless/Next.js รีสตาร์ท ทำให้ไม่ต้องล็อกอินซ้ำทุก Cold Start<br>3) ป้องกันการล็อกอินชนกันพร้อมกันด้วย Single-Flight Lock (Coalescing) |
| **จุด Deploy (Free 100%)** | **Vercel Serverless Functions (ElysiaJS + Bun, Region `sin1`, `maxDuration=60`)** — **ไม่ติด Limit 50 subrequests/req** ของ Cloudflare Workers และไม่หลับ 50s เหมือน Render |
| **Database / Cache** | **ไม่มี Core DB** — เก็บ `ci_session` และ Cache 2 นาทีใน **Cloudflare Workers KV** (ผ่าน REST API ฟรี 100k reads / 1k writes ต่อวัน) หรือ **In-Memory + Supabase TTL Cache Table** เพื่อไม่ให้ Session หายตอน Cold Start |
| **การแก้ปัญหา 50 Subrequests (Dual Protection)** | 1) **ระดับ Runtime:** รันบน **Vercel Serverless (`sin1`)** ซึ่งไม่มีเพดาน 50 subrequests ต่อ request จึงดึง `MAX_CHECKER_PAGES=50+` (หรือมากกว่า) ได้เต็มที่ภายใน 60 วินาที<br>2) **ระดับสถาปัตยกรรม (รองรับย้ายไป Cloudflare Workers ได้ในอนาคต):** แบ่ง Cache ตาม **ช่วงวันย่อย (Date-Window Chunking ทีละ 7 วัน)** และรองรับพารามิเตอร์ `startPage` + `maxPages` (คืน `nextPage` / `hasMore`) เพื่อให้หากย้ายไปรันบน Cloudflare Workers ในอนาคต แต่ละ invocation ยิงไม่เกิน 25–30 subrequests |
| **Environment Variables** | `CHECKER_BASE_URL=https://checker.thomeinspector.com`, `CHECKER_API_EMAIL`, `CHECKER_API_PASSWORD`, `CHECKER_CACHE_TTL_MS=120000`, `CHECKER_TIMEOUT_MS=15000`, `CHECKER_MAX_PAGES=50`, `CF_KV_NAMESPACE_ID` *(optional)*, `INTERNAL_SERVICE_SECRET` |
| **API Contract** | - `GET /health` → `{ status: "ok", configured: boolean, sessionActive: boolean, cacheEntries: number, upstream: "checker.thomeinspector.com" }`<br>- `GET /v1/inspections?start=DD/MM/YYYY&end=DD/MM/YYYY&grouped=true&startPage=0&maxPages=50` *(Header: `Authorization: Bearer <INTERNAL_SERVICE_SECRET>`)*<br>  - Response `200`: `{ success: true, cached: boolean, fetchedAt: string, rows: CheckerRow[], grouped?: WorkTrackingApiRecord[], nextPage: number | null, hasMore: boolean }`<br>  - Response `503`: ยังไม่ได้ตั้งค่า `CHECKER_API_EMAIL`/`CHECKER_API_PASSWORD`<br>  - Response `502`/`504`: เชื่อมต่อ Checker ไม่สำเร็จหรือ Timeout พร้อม `code` ชัดเจน (`CHECKER_AUTH_FAILED`, `CHECKER_UPSTREAM_HTML`, `CHECKER_TIMEOUT`)<br>- `POST /v1/cache/invalidate` → ล้าง Cache ทั้งหมดหรือเฉพาะช่วงวันที่ `{ start?, end? }` |
| **ความทนทาน (Resilience)** | - Single-flight login lock: หากมี 5 requests เข้ามาพร้อมกันตอน Session หมดอายุ ให้ Login แค่ 1 ครั้งแล้วรอผลร่วมกัน<br>- Circuit Breaker แบบเบา: ถ้า Upstream ล่มต่อเนื่อง > 3 ครั้ง ให้เปิด Circuit 30 วินาทีและคืน Error ชัดเจนเพื่อให้ `hrm-core-api` Fallback แสดงข้อมูล Local DB ได้ (Degrade Gracefully) |

---

### 5.3 Microservice 2: `media-storage-service`

| หัวข้อ | รายละเอียดสเปค |
| :--- | :--- |
| **ที่มาในระบบเดิม** | `lib/cloudinary.ts`, `lib/cloudinary-migration.ts`, `lib/google-drive.ts`, `lib/upload-token.ts`, `app/api/media/**`, และส่วนเชื่อมต่อ Drive ใน `app/api/employees/[id]/documents/upload/**` + `app/api/employee-documents/[id]/file/route.ts` |
| **ความรับผิดชอบ** | เป็น Adapter กลางสำหรับบริการเก็บไฟล์ภายนอกทั้งหมด (Cloudinary และ Google Drive) แยก Secrets และ Retry/Timeout Logic ออกจากทุกโดเมน |
| **Database** | **ไม่มี Database** (Metadata เช่น `employee_documents` ยังอยู่ที่ `hrm-core-api` เพื่อตรวจสิทธิ์ก่อนขอ Stream/Upload) |
| **Environment Variables** | `PORT=4002`, `CLOUDINARY_URL` หรือ (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`), `GOOGLE_DRIVE_OAUTH_CLIENT_ID`, `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`, `UPLOAD_TOKEN_SECRET`, `INTERNAL_SERVICE_SECRET`, `HRM_CORE_API_URL` |
| **API Contract** | **Public (ผ่าน Gateway, ตรวจ JWT + Permission):**<br>- `POST /api/media/signature` (ขอ Signed params สำหรับ Direct Upload ไป Cloudinary)<br>- `POST /api/media/upload` (Server fallback upload)<br>**Internal (Service-to-Service เท่านั้น):**<br>- `GET /health` → `{ cloudinaryConfigured: boolean, googleDriveConfigured: boolean }`<br>- `POST /v1/cloudinary/migrate-url` `{ url, scope }` → `{ url, migrated: boolean }`<br>- `POST /v1/cloudinary/migrate-html` `{ html, scope }` → `{ html, migratedCount, failedUrls }`<br>- `POST /v1/drive/uploads/init` `{ fileName, mimeType, fileSize, employeeDocumentId }` → `{ uploadToken, chunkSize }`<br>- `PUT /v1/drive/uploads/chunk` (Stream 3 MiB chunk) → `{ done: false, nextByte } | { done: true, driveFileId }`<br>- `DELETE /v1/drive/uploads/cancel`<br>- `GET /v1/drive/files/:driveFileId/stream` → Binary stream<br>- `DELETE /v1/drive/files/:driveFileId` |
| **หมายเหตุความปลอดภัย** | `hrm-core-api` เป็นผู้ตรวจสิทธิ์ `employee_documents` ก่อนเสมอ แล้วค่อย Proxy/Stream จาก `media-storage-service` เพื่อไม่ให้เปิด Google Drive file ID โดยตรง |

---

### 5.4 Microservice 3: `document-export-service`

| หัวข้อ | รายละเอียดสเปค |
| :--- | :--- |
| **ที่มาในระบบเดิม** | `lib/salary-slips/*`, `lib/pdfmake/*`, `lib/reports/{ot,leave}/pdfmake.ts`, `lib/reports/pdf.ts`, `lib/payroll/{exports,workbook,summary-sheet}.ts`, `app/api/salary-slips/**`, และ **การสร้าง PDF/XLSX รายงานการประชุม** (แทน `playwright-core` ใน `app/api/meeting/export/[id]/route.ts`) |
| **ความรับผิดชอบ** | Stateless Engine สำหรับแปลงไฟล์ Excel (`.xlsx`) และเรนเดอร์ไฟล์ PDF/XLSX ทั้งระบบ (สลิปเงินเดือน, รายงาน OT, รายงานวันลา, สรุปเงินเดือน, **และรายงานการประชุม T.HOME Meeting ด้วย `pdfmake` แทน Playwright Chromium**) |
| **Database** | **ไม่มี Database** (Stateless 100%) |
| **Assets ที่ย้ายมา** | `lib/salary-slips/assets/*` (`template.xlsx`, `logo.png`, `LICENSE`), ฟอนต์ไทย (`THSarabunNew`, `NotoSansThai`, `public/fonts/Prompt-Regular.ttf`), โลโก้ `public/images/thome-inspector-logo.jpg` |
| **Environment Variables** | `PORT=4003`, `INTERNAL_SERVICE_SECRET`, `HRM_CORE_API_URL` |
| **API Contract** | **Public (ผ่าน Gateway, ตรวจ JWT + Permission):**<br>- `POST /api/salary-slips/parse` (อัปโหลด Excel → แปลงเป็น JSON model)<br>- `POST /api/salary-slips/export` (รับ JSON model → Stream `.pdf` หรือ `.xlsx`)<br>**Internal (รับข้อมูลที่ `hrm-core-api` หรือ `meeting-service` ตรวจสิทธิ์และคำนวณแล้ว):**<br>- `GET /health`<br>- `POST /v1/render/ot-report` `{ format: "pdf"|"xlsx", document: OtReportDocument }` → Binary stream<br>- `POST /v1/render/leave-report` `{ format: "pdf"|"xlsx", document: LeaveReportDocument }` → Binary stream<br>- `POST /v1/render/payroll` `{ format, payload }` → Binary stream<br>- `POST /v1/render/meeting-report` `{ format: "pdf"|"xlsx", scores: boolean, data: MeetingData }` → Binary stream *(สร้าง PDF ด้วย `pdfmake` + `Prompt-Regular.ttf` + โลโก้ T.HOME Inspector โดยไม่ใช้ Chromium)* |
| **ประโยชน์** | รวมงานสร้าง PDF/XLSX ทั้งหมดไว้ที่เดียวด้วย `pdfmake` + `exceljs` ใช้ RAM < 50 MB เร็วกว่า Chromium ~10 เท่า และไม่ต้องพึ่ง Docker/Render ที่มี Chromium เลย |

---

### 5.5 Microservice 4: `meeting-service`

| หัวข้อ | รายละเอียดสเปค |
| :--- | :--- |
| **ที่มาในระบบเดิม** | `app/api/meeting/**`, `lib/meeting/**` (**ยกเลิก `lib/meeting/chromium.ts` และลบ `playwright-core` ออกทั้งหมด**) |
| **ความรับผิดชอบ** | ระบบการประชุม (T.HOME Meeting), หน้าผู้เข้าร่วม (`/api/meeting/join/[token]`), ระบบบันทึก Feedback ลูกค้า และ Internal Errors, การอัปโหลดรูป Feedback ผ่าน `media-storage-service`, และการส่งออกรายงาน `.html` (รองรับ `@media print`) / `.xlsx` / `.pdf` (ส่ง Data ไปเรนเดอร์ที่ `document-export-service` ด้วย `pdfmake`) |
| **การยกเลิก Playwright Chromium (PDF Redesign)** | แทนที่การบูต Chromium ใน `app/api/meeting/export/[id]/route.ts` ด้วย **2 ช่องทางที่เบาและเร็วกว่า:**<br>1. **`?format=pdf` (Server-side `pdfmake`):** ส่ง `MeetingData` + `scores` ไปยัง `POST ${DOCUMENT_EXPORT_SERVICE_URL}/v1/render/meeting-report` เพื่อสร้าง PDF A4 ภาษาไทย (`Prompt-Regular.ttf` + โลโก้ T.HOME Inspector + ตารางผู้เข้าประชุม/หัวข้อและมติ/ข้อเสนอแนะ/หมายเหตุ/หน้าแยกผลประเมินรายบุคคลเมื่อ `scores=1`) โดยใช้ RAM น้อยและตอบกลับใน ~100–300ms<br>2. **`?format=html` (Client Print-to-PDF):** คงรายงาน HTML เดิมที่มีปุ่ม `window.print()` และ CSS `@media print` ไว้เป็นทางเลือกเพิ่มเติม |
| **Database Ownership** | Schema `meeting` (9 ตาราง): `meetings`, `participants`, `topics`, `suggestions`, `evaluations`, `participant_sessions`, `customer_feedback`, `customer_feedback_images`, `feedback_settings` |
| **การตัด Coupling กับ Core** | - เดิม `lib/meeting/db.ts` Query ตรงเข้า `employees`, `positions`, `departments`, `users`<br>- **หลังแยก:** เรียก `GET ${HRM_CORE_API_URL}/internal/employees/directory` (มี In-memory cache 60s) และเก็บ `employee_id` แบบ Reference ID (ไม่พึ่ง Cross-schema FK ที่ล็อกการแยก DB ในอนาคต; ใช้ Snapshot `name`, `position` ซึ่งตาราง `participants` และ `customer_feedback` เก็บไว้อยู่แล้ว)<br>- ตรวจสิทธิ์ Manager ผ่าน `POST ${HRM_CORE_API_URL}/internal/auth/introspect` |
| **จุด Deploy (Free 100%)** | **Vercel Serverless Functions (ElysiaJS + Bun, Region `sin1`)** — **ไม่ต้องใช้ Render Free อีกต่อไป!** ไม่มี Cold start 50 วินาที, ไม่ติดโควตา 750 ชม./เดือน และไม่เสี่ยง OOM 512 MB |
| **File Storage (สำคัญมาก)** | **ย้ายรูป Feedback (`uploads/feedback`) ไปเก็บที่ Cloudinary ผ่าน `media-storage-service`** เพื่อให้ `meeting-service` เป็น Stateless 100% บน Serverless (ไม่พึ่ง Local Disk) |
| **Environment Variables** | `MEETING_DATABASE_URL`, `APP_BASE_URL`, `HRM_CORE_API_URL`, `MEDIA_STORAGE_SERVICE_URL`, `DOCUMENT_EXPORT_SERVICE_URL`, `INTERNAL_SERVICE_SECRET` |
| **API Contract** | คง Path เดิม 100% ผ่าน Gateway:<br>- `ALL /api/meeting/app/*`<br>- `ALL /api/meeting/join/:token`<br>- `GET /api/meeting/export/:id?format=xlsx|html|pdf&scores=0|1`<br>- `GET /health` (ตรวจ DB connectivity) |

---

### 5.6 Microservice 5: `line-bot-service`

| หัวข้อ | รายละเอียดสเปค |
| :--- | :--- |
| **ที่มาในระบบเดิม** | `lib/line/*`, `app/api/line/webhook/route.ts`, `app/api/internal/integrations/retry/route.ts` |
| **ความรับผิดชอบ** | 1) รับ Webhook จาก LINE Messaging API (ตรวจ `x-line-signature` และ Dedupe)<br>2) จัดการ Conversation Flow (ลงทะเบียนรหัสพนักงาน, ยื่นใบลา, อนุมัติใบลา, นัดหมาย Calendar)<br>3) รัน **Background Outbox Worker** (ส่ง LINE Reply/Push พร้อม `X-Line-Retry-Key` และซิงก์ Google Calendar ด้วย Service Account) |
| **Database Ownership** | Schema `line` (5 ตาราง): `line_bot_states`, `line_link_codes`, `line_webhook_events`, `line_integration_jobs`, `line_calendar_events` |
| **การสื่อสารกับ `hrm-core-api`** | - **Inbound (Bot → Core):** เรียก Internal API ของ `hrm-core-api` แทนการ Import `lib/leave/commands.ts` โดยตรง:<br>  - `POST /internal/line/register` (ผูก `line_uid` กับรหัสพนักงาน)<br>  - `GET /internal/line/actor/:lineUid` (ดึง `employeeId`, `permissions`, active status)<br>  - `GET /internal/leave/types`, `GET /internal/leave/statistics/:employeeId`<br>  - `POST /internal/leave`, `POST /internal/leave/:id/decision`, `POST /internal/leave/:id/cancel`<br>- **Outbound (Core → Bot):** เมื่อมีการสร้าง/อนุมัติ/ปฏิเสธ/ยกเลิกใบลาจากเว็บ `hrm-core-api` จะส่ง Event (ผ่าน Outbox table ใน Core → `POST ${LINE_BOT_SERVICE_URL}/v1/events/leave-changed` พร้อม `Idempotency-Key`) เพื่อให้ `line-bot-service` ส่ง Flex Notification และอัปเดต Google Calendar |
| **จุด Deploy (Free 100%)** | **Vercel Serverless Functions (ElysiaJS + Bun, Region `sin1`) + Cloudflare Workers Cron Trigger** *(ไม่วางบน Render Free เพราะ LINE Webhook มี Timeout สั้น หากเจอ Render Cold Start 50–60 วินาทีจะ Timeout ทันที)* |
| **Background Worker** | ใช้ **Cloudflare Workers Cron Trigger** (ฟรี ไม่ผูกบัตร) ยิง `POST /api/internal/integrations/retry` พร้อม `Authorization: Bearer <LINE_INTEGRATION_SECRET>` ทุก **5 นาที** (แทน Paid Cron/Worker; ส่วน serverless จะพึ่ง Cron เป็นหลัก) |
| **Environment Variables** | `LINE_DATABASE_URL`, `LINE_BOT_ENABLED`, `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_INTEGRATION_SECRET`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID`, `HRM_CORE_API_URL`, `INTERNAL_SERVICE_SECRET` |
| **หมายเหตุ Companion เดิม** | `line-work-tracking` (บอทส่งงานตรวจบ้าน/OT) แยกอยู่แล้วตาม `docs/DEPLOYMENT.md` — คงการแยก LINE OA ไว้เหมือนเดิม และในอนาคตสามารถนำมาอยู่ใน `services/line-work-tracking-service` เพื่อบริหารใต้ Monorepo เดียวกันได้ |

---

### 5.7 Core Backend: `hrm-core-api` (Modular Monolith)

| หัวข้อ | รายละเอียดสเปค |
| :--- | :--- |
| **ความรับผิดชอบ** | แหล่งความจริงหลัก (Source of Truth) สำหรับ Identity/RBAC, บุคลากร, ข้อมูลหลัก, วันลา, OT, ศูนย์อนุมัติ, บันทึกติดตามงานใน DB, เงินเดือน, เอกสารพนักงาน (metadata), สินทรัพย์ (เฟส 1–5), ตั้งค่า, Admin Data และ Sheet Migration |
| **โครงสร้างภายใน (Clean Modules)** | จัดระเบียบเป็น Feature Modules ที่มีขอบเขตชัดเจนใน `src/modules/`:<br>`auth`, `employees`, `master-data`, `leave`, `ot`, `approvals`, `work-tracking`, `payroll`, `documents`, `assets`, `reports`, `profile`, `settings`, `admin-data`, `migration`, `system` |
| **Database Ownership** | Schema `public` / `core` (ตาราง Core HRM ทั้งหมด ยกเว้น 9 ตารางของ `meeting` และ 5 ตารางของ `line`) |
| **API ใหม่ที่ต้องเพิ่ม (เพื่อแยก FE & Microservices)** | **สำหรับ Frontend (`apps/web`):**<br>- `POST /api/auth/login` (แทน `loginAction` ใน `app/login/actions.ts`, ออก `Set-Cookie: hrm_session`)<br>- `POST /api/auth/logout` (แทน `logoutAction`, ลบ Cookie)<br>- `GET /api/auth/me` (คืน `user`, `role`, `permissions`, `employeeName`, `employeeCode`, `mustChangePassword`)<br>- `GET /api/system/integrations` (เช็ค `/health` ของ `checker-service`, `media-storage-service`, `line-bot-service`, `meeting-service` พร้อม Cache 15s แทน `getIntegrationStatus()` เดิม)<br>**สำหรับ Microservices (Internal API, ต้องใช้ `INTERNAL_SERVICE_SECRET`):**<br>- `POST /internal/auth/introspect` (รับ Cookie/JWT → ตรวจ active user & permissions จาก DB)<br>- `GET /internal/employees/directory` (สำหรับ `meeting-service`)<br>- `GET/POST /internal/line/*` และ `/internal/leave/*` (สำหรับ `line-bot-service`) |
| **API เดิมที่คง Path ไว้** | `/api/account/password`, `/api/employees/**`, `/api/departments/**`, `/api/positions/**`, `/api/employment-statuses/**`, `/api/employment-types/**`, `/api/leave/**`, `/api/leave-types/**`, `/api/ot/**`, `/api/approvals`, `/api/work/**`, `/api/payroll/**`, `/api/reports/**`, `/api/employee-documents/**`, `/api/asset-requests/**`, `/api/asset-agreement-templates/**`, `/api/profile`, `/api/settings/**`, `/api/role-permissions`, `/api/user-permissions/**`, `/api/admin-data/**`, `/api/migration/sheets` |

---

### 5.8 Optional Phase 6: `asset-service` (แยกเพิ่มเติมภายหลังเมื่อพร้อม)

- โฟลเดอร์ `asset-borrowing/` มี Domain Model และ `AssetApplicationService` แยก Port/Adapter (`lib/assets/DrizzleAssetRepository.ts`) อยู่แล้ว และตาราง `asset_requests` เก็บ Snapshot ชื่อ/รหัส/แผนก/ตำแหน่งผู้ยืมไว้ครบ
- **เหตุผลที่ยังจัดให้อยู่ใน `hrm-core-api` ช่วง Phase 1–5:**
  1. `GET /api/approvals` รวมคิว OT + Leave + Asset เข้าด้วยกัน
  2. `POST /api/migration/sheets` นำเข้า 5 ชีต (รวม Asset + Agreements) ใน 1 ACID Transaction
- เมื่อต้องการแยกใน Phase 6: ย้าย 8 ตาราง `asset_*` ไป Schema `asset` และให้ `approvals` เรียก `asset-service` แบบ Parallel HTTP Aggregation (พร้อม Fallback หาก `asset-service` ช้า)

---

## 6. การออกแบบ Cross-Cutting Concerns (มาตรฐานกลางทุก Service)

### 6.1 Authentication, Authorization & Internal Security
- **User Session:**
  - คง Cookie `hrm_session` (`HttpOnly`, `Secure` ใน Production, `SameSite=Lax`, อายุ 8 ชั่วโมง, JWT HS256)
  - ทุก Request จาก Browser ส่ง Cookie ผ่าน Same-Origin API Gateway
  - Service ปลายทางตรวจสอบตัวตนด้วย `@hrm/auth` middleware:
    - `hrm-core-api`: ตรวจ JWT + อ่าน `users.isActive`, `role`, `permissions` จาก DB โดยตรง (คงกติกา Revoke สิทธิ์มีผลทันที)
    - Microservice อื่น (`meeting-service`, `media-storage-service`, `document-export-service`): ตรวจลายเซ็น JWT ก่อน (Fail-fast ใน <1ms) จากนั้นเรียก `POST /internal/auth/introspect` พร้อม Short-TTL Cache 15 วินาที (หรือส่ง Cache-bust event เมื่อ HR แก้สิทธิ์/ปิดบัญชี)
- **Service-to-Service Auth:**
  - ทุก Endpoint ใต้ `/v1/*` และ `/internal/*` **ต้องไม่อนุญาตให้เข้าถึงจากภายนอกผ่าน Public Gateway** (Block ที่ Gateway + Bind internal network)
  - บังคับ Header `Authorization: Bearer <INTERNAL_SERVICE_SECRET>` (เปรียบเทียบด้วย `timingSafeEqual`) และรองรับการแยก Secret รายคู่ Service ในอนาคต

### 6.2 API Gateway Route Table (`infra/gateway`)

| Path Pattern | Target Service | หมายเหตุ |
| :--- | :--- | :--- |
| `/api/checker/*` | `checker-service:4001` | เฉพาะ Admin/Health หรือ Diagnostic (Internal ใช้ `/v1/*` ตรงไม่ผ่าน Public) |
| `/api/media/*` | `media-storage-service:4002` | Body limit 15 MB |
| `/api/salary-slips/*` | `document-export-service:4003` | Body limit 25 MB, Timeout 60s |
| `/api/meeting/*` | `meeting-service:4004` | Body limit 25 MB, Timeout 60s (PDF Chromium) |
| `/api/line/webhook` | `line-bot-service:4005` | ห้ามแก้ Raw Body (ต้องตรวจ `x-line-signature`) |
| `/api/internal/integrations/retry` | `line-bot-service:4005` | ตรวจ `LINE_INTEGRATION_SECRET` |
| `/api/*` (อื่นๆ ทั้งหมด) | `hrm-core-api:4000` | Body limit 55 MB สำหรับ upload/migration |
| `/v1/*`, `/internal/*` | **BLOCK (404/403)** | เข้าถึงได้เฉพาะ internal bearer เท่านั้น (Service-to-Service) |
| `/*` (ทุกหน้าเว็บ & `_next/*`) | `apps/web:3000` | Frontend Next.js |

### 6.3 Database Strategy (แบบ 2 ระยะเพื่อลดความเสี่ยง)
- **ระยะที่ 1 (Logical Separation ใน Postgres เดียวกัน):**
  - ใช้ฐานข้อมูล PostgreSQL / Supabase เดิมเพื่อลดค่าใช้จ่ายและไม่ต้องย้ายข้อมูลครั้งใหญ่ทันที
  - แบ่งความเป็นเจ้าของตารางอย่างเคร่งครัด:
    - `hrm-core-api` เป็นเจ้าของตาราง Core (ไม่ให้ Service อื่น `SELECT`/`UPDATE` ตรง)
    - `meeting-service` เป็นเจ้าของ 9 ตาราง Meeting/Feedback (ย้ายไป Schema `meeting` หรือกำหนด DB Role ที่มีสิทธิ์เฉพาะ 9 ตารางนี้)
    - `line-bot-service` เป็นเจ้าของ 5 ตาราง LINE/Calendar (กำหนด DB Role เฉพาะ 5 ตารางนี้)
  - ปรับหน้า **Admin Data (`/settings/admin-data`)**: สำหรับตาราง `line_*` ให้ `hrm-core-api` Proxy ไปยัง Internal Admin Endpoint ของ `line-bot-service` แทนการ Query ข้ามโดเมน
- **ระยะที่ 2 (Physical Split เมื่อจำเป็น):**
  - เนื่องจากแต่ละ Service ใช้ Env แยก (`CORE_DATABASE_URL`, `MEETING_DATABASE_URL`, `LINE_DATABASE_URL`) และไม่ทำ Cross-service SQL Join แล้ว จึงสามารถย้าย Database ของ Service ใดๆ ไปยัง Instance ใหม่ได้โดยไม่ต้องแก้โค้ด

### 6.4 Observability, Error Handling & Health Checks
- **Standard Health Endpoint:** ทุก Service ต้องมี `GET /health` (liveness) และ `GET /ready` (readiness ตรวจ DB/Upstream config)
- **Correlation ID:** Gateway สร้าง `X-Request-Id` (UUID) ทุก Request และทุก Service Client ส่งต่อ `X-Request-Id` เพื่อให้ไล่ Log ข้าม Service ได้ครบเส้นทาง
- **Structured Logging (`@hrm/logger`):** JSON log ระบุ `service`, `requestId`, `method`, `path`, `status`, `durationMs` และ Redact `password`, `authorization`, `cookie`, `private_key`, `refresh_token` เสมอ
- **Standard Timeout & Fallback:**
  - `checker-service` ล่ม → `GET /api/work` คืนข้อมูล Local DB พร้อม `warning` (ไม่พังทั้งหน้า)
  - `line-bot-service` ล่ม → การยื่น/อนุมัติใบลาบนเว็บยังสำเร็จปกติ และ Outbox ใน Core จะ Retry ส่ง Event ทีหลัง

---

## 7. แผนการทำงานและรายการ Task ย่อยแต่ละระยะ (Phased Execution Plan & WBS)

> หลักสำคัญ: **จบแต่ละ Phase ระบบต้อง Build ผ่าน, Test ผ่าน, และ Deploy ขึ้นใช้งานจริงได้ทันที** โดยแต่ละ Phase มีไฟล์ Spec + Plan ฉบับละเอียดแยกต่างหากใน `docs/specs/microservices/`

| Phase | เป้าหมายหลัก | ระยะเวลาประมาณ | เอกสาร Spec + Plan ย่อย |
| :--- | :--- | :---: | :--- |
| **Phase 0** | วางโครงสร้าง Bun Monorepo, Shared Packages & Cloudflare API Gateway | 2–3 วัน | [phase-0-monorepo-and-gateway.md](./microservices/phase-0-monorepo-and-gateway.md) |
| **Phase 1** | แยก **`checker-service`** (ElysiaJS + Bun บน Vercel `sin1` + KV/TTL Cache) | 2–3 วัน | [phase-1-checker-service.md](./microservices/phase-1-checker-service.md) |
| **Phase 2** | แยก **`media-storage-service`** และ **`document-export-service`** (+ `pdfmake` Meeting PDF) | 4–5 วัน | [phase-2-storage-and-export-services.md](./microservices/phase-2-storage-and-export-services.md) |
| **Phase 3** | แยก **Frontend (`apps/web`)** ออกจาก **Core Backend (`services/hrm-core-api`)** | 5–8 วัน | [phase-3-fe-be-separation.md](./microservices/phase-3-fe-be-separation.md) |
| **Phase 4** | แยก **`meeting-service`** (ถอด Playwright Chromium + ย้ายรูป Feedback ขึ้น Cloudinary) | 3–4 วัน | [phase-4-meeting-service.md](./microservices/phase-4-meeting-service.md) |
| **Phase 5** | แยก **`line-bot-service`** (ElysiaJS + Bun + Cloudflare Cron Retry) | 4–5 วัน | [phase-5-line-bot-service.md](./microservices/phase-5-line-bot-service.md) |
| **Phase 6** *(Optional)* | แยก `asset-service` & Physical DB Split (ทำเมื่อทีม/โหลดโตขึ้น) | 3–4 วัน | ระบุในหัวข้อ 5.8 ของเอกสารหลักนี้ |

---

### Phase 0: Monorepo, Shared Packages & API Gateway (2–3 วัน) — ✅ เสร็จแล้ว
- [x] `P0-01` ตั้งค่า Bun Workspaces (`package.json` root + `turbo.json` + `tsconfig.base.json`)
- [x] `P0-02` สร้าง `@hrm/contracts` (Zod v4 schemas, DTOs, Standard API error format)
- [x] `P0-03` สร้าง `@hrm/auth` (ย้าย `permissions`, `roles`, `page-access`, JWT verify, Elysia auth & internal-secret plugins)
- [x] `P0-04` สร้าง `@hrm/logger` (Structured JSON logger + `X-Request-Id` + secret redaction)
- [x] `P0-05` สร้าง `@hrm/service-clients` (Base HTTP/Eden client + timeout + correlation ID propagation)
- [x] `P0-06` สร้าง `infra/gateway` (Cloudflare Worker Reverse Proxy + `wrangler.toml` + block `/internal/*`, `/v1/*` + Cron scaffold)
- [x] `P0-07` ทดสอบ packages/gateway (`bun run typecheck:packages`, `bun run typecheck`, `bun run test:packages`, Vitest auth/proxy) ผ่าน 100%

### Phase 1: แยก `checker-service` (Pilot Microservice) (2–3 วัน) — ✅ โค้ดเสร็จแล้ว (รอ Deploy Vercel `P1-08`)
- [x] `P1-01` สร้าง `services/checker-service` (ElysiaJS + Bun, `src/index.ts` สำหรับ Vercel + `src/dev.ts` + `vercel.json` `bunVersion: "1.x"`, `regions: ["sin1"]`)
- [x] `P1-02` ย้าย logic จาก `lib/work-tracking/checker.ts` และ `groupCheckerWorkTrackingRecords` จาก `app/api/work/_shared.ts`
- [x] `P1-03` ทำ Single-Flight Login Lock + Circuit Breaker + `CacheStore` (Cloudflare KV REST / In-Memory)
- [x] `P1-04` ทำ Date-Window Chunking (แคชทีละ 7 วัน) + Chunked Pagination (`startPage`, `maxPages`, `nextPage`, `hasMore`) รองรับ >50 หน้า
- [x] `P1-05` สร้าง Endpoints `GET /health`, `GET /v1/inspections`, `POST /v1/cache/invalidate` + Internal Bearer auth
- [x] `P1-06` เพิ่ม `checkerClient` ใน `@hrm/service-clients` และสลับ `app/api/work/route.ts`, `app/api/work/sub-status/route.ts`, `lib/work-tracking/checker.ts` มาเรียกผ่าน `CHECKER_SERVICE_URL` พร้อม Graceful Degradation
- [x] `P1-07` เขียน Unit/Integration Tests (Mock `checker.thomeinspector.com`: login, HTML retry, >50 pages, single-flight, circuit breaker, 503, 401)
- [ ] `P1-08` Deploy `checker-service` ขึ้น Vercel (`sin1`) + เชื่อม Cloudflare KV + Verify หน้า `/work-tracking`

### Phase 2: แยก `media-storage-service` และ `document-export-service` (4–5 วัน) — ✅ โค้ดเสร็จแล้ว (รอ Deploy Vercel `P2-09`)
- [x] `P2-01` สร้าง `services/media-storage-service` (ElysiaJS + Bun + `vercel.json`)
- [x] `P2-02` ย้าย `lib/cloudinary.ts`, `lib/google-drive.ts`, `lib/upload-token.ts` + เพิ่ม Cloudinary scope `feedback: "hrm/feedback"`
- [x] `P2-03` สร้าง Public routes (`/api/media/signature`, `/api/media/upload`) และ Internal routes (`/v1/cloudinary/*`, `/v1/drive/*`, `/health`)
- [x] `P2-04` เพิ่ม `storageClient` ใน `@hrm/service-clients`
- [x] `P2-05` สร้าง `services/document-export-service` (ElysiaJS + Bun + `vercel.json`) + ย้าย assets (`template.xlsx`, `logo.png`, `THSarabunNew`, `Prompt-Regular.ttf`, `thome-inspector-logo.jpg`)
- [x] `P2-06` สร้าง `pdfmake` server + `POST /v1/render/pdfmake` (รองรับฟอนต์ไทยครบทั้ง `THSarabunNew`, `NotoSansThai`, `Prompt`)
- [x] `P2-07` สร้าง **Meeting Report PDF Builder (`pdfmake`) + XLSX Builder (`exceljs`)** ใน `document-export-service` (`POST /v1/render/meeting-report`) แทน Playwright Chromium
- [x] `P2-08` เพิ่ม `exportClient` ใน `@hrm/service-clients` และเชื่อม `app/api/meeting/export/[id]/route.ts` ผ่าน `EXPORT_SERVICE_URL`
- [ ] `P2-09` Deploy ทั้ง 2 Service ขึ้น Vercel (`sin1`) + สลับ Gateway `/api/media/*`, `/api/salary-slips/*` + Smoke Test Production

### Phase 3: แยก Frontend (`apps/web`) ออกจาก Core Backend (`services/hrm-core-api`) (5–8 วัน) — ✅ โค้ดเสร็จแล้ว (รอ Deploy Vercel `P3-10` + ย้ายกายภาพ `apps/web` `P3-07/P3-09`)
- [x] `P3-01` สร้าง `services/hrm-core-api` (ElysiaJS + Bun + Drizzle + `vercel.json`) + ย้าย `lib/db/*`, `drizzle/*`, `scripts/db/*` (คัดลอก DB layer เข้า `src/db/` ให้ deploy แยกโปรเจกต์ได้แบบเดียวกับ Phase 1–2; monolith คง fallback ไว้)
- [x] `P3-02` สร้าง Auth & Internal Endpoints: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET /api/system/integrations`, `GET /api/system/ready`, `POST /internal/auth/introspect`, `GET /internal/employees/directory` (+ Unit Tests: built-in admin, email/code login, first-login `mustChangePassword`, inactive, revoked permission)
- [x] `P3-03` ย้าย Route Handlers Batch 1: Account Password, Profile, Settings (`ot-rates`, `social-security`), Master Data (`departments`, `positions`, `employment-statuses`, `employment-types`, `leave-types`) — ผ่าน Elysia legacy adapter (`src/legacy-adapter.ts`) ที่ mount handler เดิมครบทั้ง 4 batch
- [x] `P3-04` ย้าย Route Handlers Batch 2: Employees, User Permissions, Role Permissions, Employee Documents (metadata)
- [x] `P3-05` ย้าย Route Handlers Batch 3: Leave, OT, Approvals, Work Tracking
- [x] `P3-06` ย้าย Route Handlers Batch 4: Assets (`asset-borrowing`), Payroll, Reports (options/data), Admin Data, Migration Sheets (ยกเว้น `/api/meeting/*`, `/api/line/*`, `/api/media/*`, `/api/salary-slips/*` ที่ Gateway แยกไป microservice ของตัวเอง)
- [ ] `P3-07` ย้าย Frontend (`app/` เฉพาะ UI, `components/`, `styles/`, `public/`, `lib/client/`) เข้า `apps/web` — **ยังไม่ย้ายกายภาพ**: seam ทั้งหมดพร้อมแล้ว (`lib/server-api.ts` = ต้นแบบ `apps/web/lib/server-api.ts`) ย้ายได้ทันทีตอน deploy โดยไม่ต้องแก้ logic
- [x] `P3-08` ตัด DB Coupling: ลบ `loginAction`/`logoutAction` ออกจาก `app/login/actions.ts` (เหลือ `authenticate` ให้ route handler ใช้), ปรับ `/login` + `HrmShell.jsx` + meeting workspace ใช้ `POST /api/auth/{login,logout}` (`lib/client/auth.ts`), ปรับ `app/layout.jsx` + `requireUser`/`requirePageAccess` ใช้ `GET /api/auth/me` ผ่าน `lib/server-api.ts` เมื่อตั้ง `CORE_API_URL` (ไม่ตั้ง = fallback DB เดิมแบบเดียวกับ Phase 1–2)
- [ ] `P3-09` ลบ `app/api/**`, `drizzle-orm`, `postgres`, `bcryptjs` ออกจาก `apps/web/package.json` — ทำพร้อม `P3-07` ตอนขึ้นโปรเจกต์ `apps/web` แยก; ตรวจแล้ว `next build` ผ่านโดยไม่ตั้ง `DATABASE_URL`
- [ ] `P3-10` สลับ Gateway `/api/*` → `hrm-core-api`, รัน Test Suite + UI Smoke Test ครบ 3 บทบาท (`employee`, `hr`, `executive`) + Deploy

### Phase 4: แยก `meeting-service` (Zero Playwright Chromium) (3–4 วัน) — ✅ โค้ดเสร็จแล้ว (รอ Deploy Vercel `P4-07`)
- [x] `P4-01` สร้าง `services/meeting-service` (ElysiaJS + Bun + `vercel.json` `sin1`, port 4004)
- [x] `P4-02` ย้าย `app/api/meeting/**` และ `lib/meeting/**` (ยกเว้น `chromium.ts`) เข้า `services/meeting-service` — domain คัดลอกเข้า `src/meeting/`, handlers mount ผ่าน Elysia adapter (`src/adapter.ts`) คง path/mutationGuard/response format เดิม; monolith คง handler เดิมไว้เป็น rollback (สลับ Gateway กลับได้ทันที)
- [x] `P4-03` ปรับ `GET /api/meeting/export/:id`: `?format=pdf` และ `?format=xlsx` เรียก `document-export-service` (`POST /v1/render/meeting-report`); คง `?format=html` (`window.print()`) — ทั้งใน service และ monolith, ไม่มี Chromium fallback แล้ว (ไม่ตั้ง `EXPORT_SERVICE_URL` = 502 ชัดเจน)
- [x] `P4-04` เปลี่ยน `feedback-image-storage.ts` จาก Local Disk (`uploads/feedback`) เป็นอัปโหลดผ่าน `media-storage-service` (Cloudinary `hrm/feedback`, เก็บ URL ใน `storage_path`, endpoint อ่านรูป redirect ไป Cloudinary) + เขียนสคริปต์ Migrate รูปเก่า `scripts/migrate-feedback-images-cloudinary.ts`
- [x] `P4-05` แทน SQL Join เข้าตาราง `employees`/`users` ด้วย `coreClient.getEmployeeDirectory()` (cache 60s) และ `coreClient.introspectAuth()` ใน `@hrm/service-clients` (`src/core.ts`) — ไม่ตั้ง `HRM_CORE_API_URL` = fallback SQL เดิมบน DB เดียวกัน
- [x] `P4-06` ลบ `playwright-core` และ `lib/meeting/chromium.ts` ออกจากทั้ง Repository (ตรวจแล้ว 0 ครั้งใน `package.json`/`bun.lock`/ซอร์ส) + ย้าย migration 0036 (9 ตาราง) ให้ `services/meeting-service/drizzle/` เป็นเจ้าของ, เพิ่ม `MEETING_DATABASE_URL` env สำหรับแยก DB ในอนาคต
- [ ] `P4-07` สลับ Gateway `/api/meeting/*` → `meeting-service` + ทดสอบ End-to-End (`/meetings`, `/join/[token]`, `/feedback`, `/internal-errors`, Export PDF/XLSX/HTML) + Deploy

### Phase 5: แยก `line-bot-service` (4–5 วัน) — ✅ โค้ดเสร็จแล้ว (รอ Deploy + E2E `P5-07/P5-08`)
- [x] `P5-01` สร้าง `services/line-bot-service` (ElysiaJS + Bun + `vercel.json` `sin1`, port 4005)
- [x] `P5-02` ย้าย `lib/line/*`, `app/api/line/webhook`, `app/api/internal/integrations/retry` เข้า `services/line-bot-service` — webhook อ่าน raw body ตรวจ `x-line-signature` ก่อน parse, retry endpoint ตรวจ `LINE_INTEGRATION_SECRET` แบบเดิม, migration 0029 (5 ตาราง) ย้ายให้ service เป็นเจ้าของ + `LINE_DATABASE_URL` env; monolith คง handler เดิมไว้ rollback (`LINE_BOT_ENABLED=false` หรือสลับ Gateway กลับ)
- [x] `P5-03` เพิ่ม Internal Endpoints ใน `hrm-core-api`: `/internal/line/{register,actor/:lineUid,recipient/:employeeId}`, `/internal/leave/{types,statistics/:employeeId}`, `POST /internal/leave`, `/internal/leave/:id/{decision,cancel}` — write endpoints รองรับ `Idempotency-Key` (ตาราง `line_bot_command_keys`, migration 0038) กัน webhook retry สร้างใบลาซ้ำ
- [x] `P5-04` ปรับ `lib/leave/commands.ts`/`lib/line/outbox.ts` ให้ส่ง Event `POST /v1/events/leave-changed` (พร้อม Outbox เดิมใน DB + `Idempotency-Key: leave:<id>:<status>:<revision>`) แบบ fire-and-forget — bot ล่ม/ช้าไม่ทำให้การยื่น-อนุมัติบนเว็บพัง, bot dedupe ด้วย operation_key; ฝั่ง core-api endpoints เรียก `notifyLeaveChanged` หลัง tx commit สำเร็จเท่านั้น
- [x] `P5-05` ตั้ง Cloudflare Workers Cron Trigger ใน `infra/gateway/wrangler.toml` (ทุก 5 นาที → `POST /api/internal/integrations/retry` + วันละ 1 ครั้ง → `GET /api/system/ready`) — `scheduled()` มีอยู่แล้วตั้งแต่ Phase 0 + tests ครอบคลุม
- [x] `P5-06` ปรับ Admin Data ใน `hrm-core-api` ให้ Proxy ตาราง `line_*` ไปยัง Internal Admin API ของ `line-bot-service` (`GET/PATCH/DELETE /internal/admin/line/:table[/:id]` ฝั่ง bot, proxy ใน `app/api/admin-data/**` เมื่อตั้ง `LINE_BOT_SERVICE_URL`; authorization ยังตรวจที่ route handler เดิมก่อน proxy)
- [ ] `P5-07` สลับ Gateway `/api/line/webhook` (preserve raw body) และ `/api/internal/integrations/retry` → `line-bot-service` (route table พร้อมแล้วตั้งแต่ Phase 0, ตั้ง `LINE_BOT_ORIGIN` ตอน deploy)
- [ ] `P5-08` ทดสอบ End-to-End ตาม `docs/runbooks/line-cutover.md` + Deploy

### Phase 6 (Optional — ทำเมื่อทีมหรือปริมาณงานโตขึ้น): แยก `asset-service` & Physical DB Split
- [ ] `P6-01` แยก `asset-borrowing` + 8 ตาราง `asset_*` เป็น `services/asset-service` (ElysiaJS + Bun)
- [ ] `P6-02` ปรับ `GET /api/approvals` ให้ Aggregate ผลจาก `asset-service` แบบ Parallel HTTP (พร้อม Fallback)
- [ ] `P6-03` แยก Physical DB Instance ของ `meeting-service` / `line-bot-service` หากเกินโควตา 500 MB ของ Supabase Free

---

## 8. แผนผังจุด Deploy แบบฟรี 100% ไม่ผูกบัตร (Zero-Cost Deployment Blueprint)

ออกแบบมาโดยเฉพาะสำหรับ **ผู้ใช้งาน 10–20 คน** และ **ไม่ผูกบัตรเครดิตแม้แต่บริการเดียว ($0/เดือน)** โดยหลังจากถอด Playwright Chromium ออกแล้ว **ไม่จำเป็นต้องใช้ Render Free เลย** ทำให้ทั้งระบบ **ไม่มีปัญหา Cold Start 50–60 วินาที (Spin-down)** และดูแลเพียง **3 แพลตฟอร์มหลัก** (Cloudflare + Vercel + Supabase):

### 8.1 ตารางกำหนดจุด Deploy ราย Service

| ส่วนประกอบ (Component) | จุด Deploy (Free 100%, ไม่ผูกบัตร) | โควตา Free Tier | เหตุผลที่เลือกจุดนี้ & ข้อจำกัดที่ต้องจัดการ |
| :--- | :--- | :--- | :--- |
| **API Gateway (`infra/gateway`)** | **Cloudflare Workers** *(Free)* | 100,000 req/วัน, 0ms cold start, SSL ฟรี | เป็นจุดเข้าเดียว (`https://<domain>`) ให้ Browser คุยแบบ Same-Origin ส่ง Cookie `HttpOnly` ได้โดยไม่ติด CORS และ Block `/internal/*`, `/v1/*` จากภายนอก |
| **Frontend (`apps/web`)** | **Vercel Hobby** *(Free)*<br>*(ทางเลือกเชิงพาณิชย์: Cloudflare Pages)* | 100 GB bandwidth/เดือน, Auto-deploy จาก GitHub | รองรับ Next.js 16 100%, ไม่หลับ (No spin-down), เดิมมี `vercel.json` อยู่แล้ว *(ดูหมายเหตุ ToS ด้านล่าง)* |
| **Core Backend (`hrm-core-api`)** | **Vercel Serverless (ElysiaJS + Bun, Region `sin1`)** | 1M invocations/เดือน, Timeout สูงสุด 60s | อยู่ Region Singapore ใกล้ Supabase `ap-southeast-1`, Cold start < 500ms, Deploy แยกโปรเจกต์ใน Monorepo ได้อิสระ |
| **MS 1: `checker-service`** | **Vercel Serverless (ElysiaJS + Bun, `sin1`, `maxDuration=60`)** + **Cloudflare KV** *(หรือ Supabase TTL Cache)* | **ไม่ติด Limit 50 subrequests/req**, 1M invocations/เดือน, KV 100k reads / 1k writes ต่อวัน | ดึงข้อมูลได้ >50 หน้าเต็มที่โดยไม่ชนเพดาน 50 subrequests ของ Workers + แคช `ci_session` และผลลัพธ์ทีละ 7 วันใน KV/TTL พร้อมรองรับ `startPage`/`maxPages` หากย้ายไป Workers ในอนาคต |
| **MS 2: `media-storage-service`** | **Vercel Serverless (ElysiaJS + Bun, Region `sin1`)** | 1M invocations/เดือน, Payload limit 4.5 MB | โค้ดเดิมใช้ Direct Signed Cloudinary + Drive Resumable Chunk 3 MiB อยู่แล้ว จึงไม่ติด Limit 4.5 MB |
| **MS 3: `document-export-service`** | **Vercel Serverless (ElysiaJS + Bun, Region `sin1`)** | รัน `pdfmake` + `exceljs` + ฟอนต์ไทย, Timeout 60s | เรนเดอร์ PDF/XLSX ทั้งระบบ (Salary Slips, OT/Leave, Payroll **และ Meeting Report ด้วย `pdfmake`** แทน Chromium) |
| **MS 4: `meeting-service`** | **Vercel Serverless (ElysiaJS + Bun, Region `sin1`)** | 1M invocations/เดือน, ไม่หลับ 50s, ไม่มี OOM | เมื่อย้าย PDF ไป `pdfmake` (`document-export-service`) และย้ายรูป Feedback ไป Cloudinary (`media-storage-service`) แล้ว กลายเป็น Serverless น้ำหนักเบา 100% |
| **MS 5: `line-bot-service`** | **Vercel Serverless (ElysiaJS + Bun, Region `sin1`)** | ตอบ Webhook < 1 วินาที (ไม่หลับ) | LINE Webhook ไม่ Timeout และใช้ Cloudflare Cron Trigger ยิง `/api/internal/integrations/retry` ทุก 5 นาที |
| **Database** | **Supabase Free (PostgreSQL, `ap-southeast-1`)** | 500 MB DB, 5 GB egress, 2 โปรเจกต์ฟรี | 10–20 คนใช้พื้นที่ < 50 MB; ป้องกัน Pause หลัง 7 วันด้วย Cron Ping รายวัน |
| **Scheduler / Keep-Alive** | **Cloudflare Workers Cron Triggers** *(สำรอง: cron-job.org)* | ฟรี ไม่ผูกบัตร, รันได้หลายตารางเวลา | 1) ทุก 5 นาที → ยิง `line-bot-service` `/retry`<br>2) วันละ 1 ครั้ง → Ping `hrm-core-api/ready` (`SELECT 1`) กัน Supabase Pause หลัง 7 วัน *(ไม่ต้องมี Keep-alive ให้ Render แล้ว)* |
| **Image & Document Storage** | **Cloudinary Free** + **Google Drive Free** | Cloudinary 25 credits/เดือน + Drive 15 GB | เก็บรูปทั้งหมด (รวมรูป Feedback) บน Cloudinary และเอกสารพนักงาน (สูงสุด 50 MB) บน Google Drive |

### 8.2 บัญชีที่ต้องสมัคร (ทั้งหมดสมัครด้วย GitHub / Email โดยไม่ต้องใส่บัตร)
1. **GitHub** (เก็บ Monorepo + CI รัน Test)
2. **Cloudflare** (ใช้ Workers เป็น API Gateway + Workers KV สำหรับ Cache + Cron Triggers)
3. **Vercel** (สร้างโปรเจกต์ย่อยจาก Monorepo เดียวกัน โดยระบุ Root Directory แยก: `apps/web`, `services/hrm-core-api`, `services/checker-service`, `services/media-storage-service`, `services/document-export-service`, `services/meeting-service`, `services/line-bot-service`)
4. **Supabase** (PostgreSQL หลัก)
5. **Cloudinary + Google Account (Drive/Calendar) + LINE Developers** (บริการภายนอกเดิมของระบบ)

> [!NOTE]
> **ข้อควรทราบเรื่องเงื่อนไขการใช้งาน (Terms of Service) ของ Vercel Hobby:**
> - **Cloudflare Workers/Pages และ Supabase Free** อนุญาตให้ใช้งานในองค์กร/เชิงพาณิชย์ได้บนแผนฟรีโดยไม่ต้องผูกบัตร
> - **Vercel Hobby** ตามข้อกำหนดอย่างเป็นทางการระบุสำหรับงาน Personal / Non-commercial — หากบริษัทต้องการให้ถูกเงื่อนไขเชิงพาณิชย์ 100% แบบ $0 สามารถย้ายไป **Cloudflare 100% + Supabase Free** ได้ทันทีโดยไม่ติดข้อจำกัดเดิมแล้ว:
>   - `apps/web` → **Cloudflare Pages** (`@opennextjs/cloudflare`)
>   - `hrm-core-api`, `media-storage-service`, `meeting-service`, `line-bot-service` → **Cloudflare Workers** (`new Elysia({ adapter: CloudflareAdapter }).compile()`)
>   - `checker-service` → **Cloudflare Workers + KV** โดยใช้ **Chunked Pagination (`startPage`/`maxPages=25`) + Date-Window Cache 7 วัน** ที่ออกแบบไว้แล้ว จึงไม่ชนเพดาน 50 subrequests
>   - `document-export-service` → **Cloudflare Workers (`nodejs_compat`)** หรือรันบน Render Free (1 Service ล้วน ใช้ RAM < 100 MB ไม่มี Chromium)

---

## 9. ความเสี่ยงหลักบน Free Tier และแผนรับมือ (Risks & Mitigations)

| ความเสี่ยง | ผลกระทบ | แนวทางป้องกัน |
| :--- | :--- | :--- |
| **หน้าตา PDF รายงานการประชุมจาก `pdfmake` ต่างจาก HTML เดิมเล็กน้อย** | รูปแบบตาราง/ระยะขอบต่างจากที่ Chromium พิมพ์เดิม | ใช้ฟอนต์ `Prompt-Regular.ttf` + โลโก้ `thome-inspector-logo.jpg` เดียวกัน, ตรวจเทียบ Visual Fixture กับต้นฉบับ, และคง `?format=html` ที่มีปุ่ม `window.print()` ไว้ให้เลือกใช้คู่กัน |
| **ดึงข้อมูล Checker ช่วงวันที่กว้างมาก (>50 หน้า)** | ใช้เวลาดึงนานหรือชน Timeout 60s | รันบน **Vercel Serverless (`sin1`, 60s)** ไม่มี limit 50 subrequests + แบ่ง Cache ตามช่วงวันย่อย (7 วัน) ใน KV/TTL + รองรับ `startPage`/`maxPages` pagination |
| **Serverless Cold Start ทำ `ci_session` ของ Checker หาย** | ต้อง Login `checker.thomeinspector.com` บ่อย | เก็บ `ci_session` (พร้อม expiry) ไว้ใน Cloudflare KV หรือ Supabase TTL Cache และใช้ Single-Flight Lock |
| **รูป Feedback เดิมอยู่บน Local Disk (`uploads/feedback`)** | บน Serverless ไม่สามารถเก็บไฟล์ถาวรบน Disk ได้ | ย้ายไปเก็บที่ **Cloudinary** (`hrm/feedback`) ผ่าน `media-storage-service` พร้อมสคริปต์ Migrate รูปเก่าใน Phase 4 |
| **Supabase Free หยุดทำงาน (Pause) หลังไม่มีการใช้งาน 7 วัน** | ช่วงวันหยุดยาวระบบเข้าไม่ได้ ต้องกด Restore เอง | ให้ Cloudflare Cron Ping `GET /api/system/ready` (ทำ `SELECT 1`) วันละ 1 ครั้ง |
| **Latency & Auth Overhead จากการเรียก `/internal/auth/introspect`** | Request ไป Microservice อื่นช้าลง | ตรวจ JWT Signature ใน Service ปลายทางก่อน + Cache ผล Introspect 15–30 วินาที (และล้าง Cache เมื่อ HR แก้สิทธิ์/ปิดบัญชี) |
| **LINE Webhook Signature ผิดพลาดหลังผ่าน Gateway** | LINE ปฏิเสธหรือ Verify Signature ไม่ผ่าน | ห้าม Gateway/Middleware ดัดแปลง Raw Request Body ของ `/api/line/webhook` |

---

## 10. Checklist การตัดสินใจก่อนเริ่มลงมือ (Open Decisions)

สแต็กที่ยืนยันแล้ว: **ElysiaJS + Bun Workspaces**, **Zero Playwright Chromium (`pdfmake`)**, **100% Free / No-CC**, **10–20 Users** — เหลือยืนยัน 2 ข้อก่อนเริ่มลงมือ Phase 0:

1. **แผนหลักของ Frontend & Services:** ใช้ **Vercel Hobby (`sin1`, Bun Runtime) + Cloudflare Workers (Gateway/KV/Cron) + Supabase Free** หรือต้องการ **Cloudflare 100% + Supabase Free** (เพื่อเลี่ยงข้อจำกัด Non-commercial ของ Vercel Hobby)
2. **`line-work-tracking`:** ต้องการดึงบอทส่งงานตรวจบ้านเข้ามารวมเป็นอีก 1 Service ใน Monorepo นี้ด้วย หรือคงแยก Repo เดิมไว้ก่อน
