# Phase 5 Spec & Plan: แยก `line-bot-service` (LINE Leave Bot & Google Calendar Worker)

> **Parent Spec:** [microservices-and-fe-be-separation.md](../microservices-and-fe-be-separation.md)  
> **Stack:** ElysiaJS + Bun Runtime (`bunVersion: "1.x"`) + Cloudflare Workers Cron Triggers  
> **ระยะเวลาประมาณ:** 4–5 วัน  
> **Deploy Target:** **Vercel Serverless Functions (Region `sin1`, `maxDuration = 60`)** + **Cloudflare Cron (ทุก 5 นาที)** + **Supabase Free** (Schema `line`)



> **สถานะการลงมือ (2026-12-13):** โค้ด `P5-01`–`P5-06` เสร็จแล้วตามแพทเทิร์น Phase 1–4: `services/line-bot-service` (ElysiaJS + Bun, `sin1`, port 4005) ใช้ raw-body webhook, retry endpoint สำหรับ Cloudflare Cron ทุก 5 นาที (เปิด cron ใน `infra/gateway/wrangler.toml` แล้ว พร้อม daily `/api/system/ready`), รับ `POST /v1/events/leave-changed` แบบ idempotent; ฝั่ง `hrm-core-api` มี internal LINE/Leave endpoints ครบพร้อม idempotency ledger (migration 0038) และ notify แบบ non-blocking หลัง commit, ฝั่ง monolith `enqueueLeaveChange` ยังเขียน DB outbox เดิมควบคู่กับการยิง event ให้ bot (dedupe ด้วย operation_key จึงไม่ส่งซ้ำ) — bot ใช้ core ผ่าน HTTP เมื่อตั้ง `HRM_CORE_API_URL` และ fallback โลคอลเมื่อไม่ตั้ง; admin data ตาราง `line_*` proxy ไป bot เมื่อตั้ง `LINE_BOT_SERVICE_URL` เหลือ **`P5-07` Deploy + สลับ Gateway** และ **`P5-08` E2E ตาม runbook** — `bun run test:packages` 64 tests ผ่าน, `next build` ผ่าน

---

## 1. เป้าหมาย & ขอบเขต (Scope)

- **เป้าหมาย:** แยกระบบ LINE Leave & Calendar Bot (`lib/line/*`) ออกเป็น `services/line-bot-service` เพื่อ:
  1. แก้ไข Flex Message / Conversation Flow / Google Calendar Sync ได้อิสระโดยไม่แตะ `hrm-core-api`
  2. ตอบ LINE Webhook ภายใน < 1 วินาที (วางบน Vercel `sin1` ไม่หลับ)
  3. รัน Retry Worker ทุก 5 นาทีฟรี 100% ผ่าน **Cloudflare Workers Cron Trigger**
- **ไฟล์ต้นทางที่จะย้าย:**
  - `lib/line/{bot,calendar,jobs,messages,outbox,registration,statistics,webhook}.ts`
  - `app/api/line/webhook/route.ts`, `app/api/internal/integrations/retry/route.ts`

---

## 2. สเปคทางเทคนิค (Technical Specification)

### 2.1 Database Ownership (5 ตาราง)
`line_bot_states`, `line_link_codes`, `line_webhook_events`, `line_integration_jobs`, `line_calendar_events`

### 2.2 การสื่อสารสองทางระหว่าง `line-bot-service` ↔ `hrm-core-api`
- **Inbound (`line-bot-service` → `hrm-core-api` ผ่าน `Bearer <INTERNAL_SERVICE_SECRET>`):**
  - `POST /internal/line/register` `{ lineUid, empCode }` → ผูก `employees.line_uid` คืน `{ success, name, alreadyRegistered, alreadyLinked, unavailable }`
  - `GET /internal/line/actor/:lineUid` → คืน `{ employeeId, userId, permissions, firstName, isActive }`
  - `GET /internal/leave/types` → ประเภทลาที่เปิดใช้งาน
  - `GET /internal/leave/statistics/:employeeId` → สถิติวันลาคงเหลือสำหรับใส่ใน Flex Message
  - `POST /internal/leave` → สร้างใบลาจาก LINE (เรียก `createLeave` ใน Core)
  - `POST /internal/leave/:id/decision` → อนุมัติ/ปฏิเสธใบลาจาก LINE (เรียก `decideLeave` พร้อม `expectedRevision`)
  - `POST /internal/leave/:id/cancel` → ยกเลิกใบลาจาก LINE
- **Outbound (`hrm-core-api` → `line-bot-service` ผ่าน `Bearer <INTERNAL_SERVICE_SECRET>`):**
  - เมื่อมีการสร้าง/อนุมัติ/ปฏิเสธ/ยกเลิกใบลาจากเว็บ `hrm-core-api` จะส่ง Event:
    - `POST /v1/events/leave-changed` *(Header `Idempotency-Key: leave:<id>:<status>:<updatedAt>`)*
    - Body: `{ leaveRequestId, status, channel, employee, leaveSummary, statistics, approverRecipients }`
  - `line-bot-service` บันทึกลง `line_integration_jobs` (idempotent ด้วย `operation_key`) แล้วส่ง LINE Push + ซิงก์ Google Calendar
  - **Resilience:** หาก `line-bot-service` ตอบช้า/ล้มเหลว การบันทึกใบลาใน `hrm-core-api` ยังต้องสำเร็จปกติ (ไม่ทำให้การลาบนเว็บพัง) โดยเก็บ Pending event ไว้ Retry

### 2.3 Raw Body Preservation สำหรับ LINE Signature
- **ข้อกำหนดสำคัญมาก:** ใน `infra/gateway` (Cloudflare Worker) และ ElysiaJS route `POST /api/line/webhook` ต้องอ่าน **Raw Text Body** ก่อนตรวจสอบ `x-line-signature` ด้วย HMAC-SHA256 (`LINE_CHANNEL_SECRET`) ห้ามให้ Middleware parse JSON แล้ว re-stringify

### 2.4 Cloudflare Workers Cron Triggers (`infra/gateway/wrangler.toml`)
```toml
[triggers]
crons = [
  "*/5 * * * *",   # ทุก 5 นาที: ยิง POST /api/internal/integrations/retry (LINE & Calendar outbox)
  "0 1 * * *"      # วันละ 1 ครั้ง (08:00 ICT): ยิง GET /api/system/ready (กัน Supabase Pause หลัง 7 วัน)
]
```

### 2.5 Environment Variables (`services/line-bot-service`)
```env
LINE_DATABASE_URL=
LINE_BOT_ENABLED=false
LINE_CHANNEL_SECRET=
LINE_CHANNEL_ACCESS_TOKEN=
LINE_INTEGRATION_SECRET=
GOOGLE_SERVICE_ACCOUNT_EMAIL=
GOOGLE_PRIVATE_KEY=
GOOGLE_CALENDAR_ID=
HRM_CORE_API_URL=
INTERNAL_SERVICE_SECRET=
```

---

## 3. รายการ Task ย่อย (Task Breakdown)

- [x] **`P5-01` Scaffold `services/line-bot-service`**
  - สร้าง ElysiaJS + Bun project + `vercel.json` (`bunVersion: "1.x"`, `regions: ["sin1"]`, `maxDuration: 60`)
- [x] **`P5-02` ย้าย LINE Bot, Messages, Calendar & Outbox Worker**
  - ย้าย `lib/line/*` เข้า `services/line-bot-service/src/`
  - สร้าง Routes: `POST /api/line/webhook` (parse: `"text"` เพื่อรักษา Raw Body), `POST /api/internal/integrations/retry`, `POST /v1/events/leave-changed`, `GET /health`
- [x] **`P5-03` สร้าง Internal LINE & Leave Endpoints ใน `hrm-core-api`**
  - Implement `/internal/line/{register,actor/:lineUid}`
  - Implement `/internal/leave/{types,statistics/:employeeId}`, `POST /internal/leave`, `POST /internal/leave/:id/{decision,cancel}`
- [x] **`P5-04` ปรับ `lib/leave/commands.ts` ใน `hrm-core-api`**
  - แทนที่ `enqueueLeaveChange(tx, ...)` (ที่เขียนตรงลง `line_integration_jobs`) ด้วยการส่ง Event ไปยัง `line-bot-service` (`POST /v1/events/leave-changed`) แบบ Non-blocking + Retryable Outbox
- [x] **`P5-05` ตั้ง Cloudflare Workers Cron Triggers**
  - เปิดใช้งาน `scheduled()` ใน `infra/gateway/src/index.ts` เพื่อยิง `POST /api/internal/integrations/retry` ทุก 5 นาที และ `GET /api/system/ready` วันละ 1 ครั้ง
- [x] **`P5-06` ปรับ Admin Data (`/settings/admin-data`) สำหรับตาราง `line_*`**
  - เพิ่ม Internal Admin Read/Edit Endpoint ใน `line-bot-service` สำหรับ `line_calendar_events`, `line_integration_jobs`, `line_bot_states`, `line_webhook_events` และให้ `hrm-core-api` Proxy มาเรียกแทนการ Query ข้ามโดเมน
- [ ] **`P5-07` สลับ Gateway & Deploy**
  - Deploy `services/line-bot-service` ขึ้น Vercel (`sin1`, Bun Runtime)
  - อัปเดต Gateway Route `/api/line/webhook` และ `/api/internal/integrations/retry` → `line-bot-service`
  - Deploy `infra/gateway` พร้อม Cron Triggers
- [ ] **`P5-08` End-to-End Verification ตาม Runbook**
  - ทดสอบครบตาม `docs/runbooks/line-cutover.md`: ตรวจ `x-line-signature`, ลงทะเบียนรหัสพนักงาน, ยื่นใบลาจาก LINE, อนุมัติจากเว็บแล้วแจ้งเตือน LINE + ซิงก์ Google Calendar, และทดสอบ Retry งานล้มเหลวผ่าน Cron

---

## 4. Verification & Definition of Done (DoD)

- [ ] `POST /api/line/webhook` Verify `x-line-signature` ผ่าน 100% เมื่อวิ่งผ่าน Cloudflare Gateway
- [ ] ตอบกลับ LINE Webhook ภายใน < 2 วินาที
- [ ] Cloudflare Cron Trigger รันทุก 5 นาทีและประมวลผล `line_integration_jobs` สำเร็จโดยไม่ต้องจ่ายค่า Cron เพิ่ม
- [ ] หากปิด `line-bot-service` ชั่วคราว การยื่น/อนุมัติใบลาบนหน้าเว็บยังคงสำเร็จตามปกติ

---

## 5. Rollback Plan

- ตั้ง `LINE_BOT_ENABLED=false` ใน `line-bot-service` หรือสลับ Gateway Route `/api/line/webhook` กลับไปยัง Origin เดิมได้ทันทีโดยไม่กระทบการใช้งานเว็บ HRM หลัก
