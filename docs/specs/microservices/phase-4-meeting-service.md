# Phase 4 Spec & Plan: แยก `meeting-service` (Zero Playwright Chromium)

> **Parent Spec:** [microservices-and-fe-be-separation.md](../microservices-and-fe-be-separation.md)  
> **Stack:** ElysiaJS + Bun Runtime (`bunVersion: "1.x"`) — **ไม่มี Playwright / ไม่มี Chromium / ไม่ต้องใช้ Render Free**  
> **ระยะเวลาประมาณ:** 3–4 วัน  
> **Deploy Target:** **Vercel Serverless Functions (Region `sin1`)** + **Supabase Free** (Schema `meeting`) + **Cloudinary** (รูป Feedback)


> **สถานะการลงมือ (2026-12-13):** โค้ด `P4-01`–`P4-06` เสร็จแล้วตามแพทเทิร์น Phase 1–3 (service ใหม่ + env-gated delegation + fallback ใน monolith สำหรับ rollback): `services/meeting-service` ทำงานบน Vercel Bun (`sin1`, port 4004) โดยไม่มี Chromium เลย — Export PDF/XLSX ผ่าน `document-export-service`, รูป Feedback ใหม่ขึ้น Cloudinary ผ่าน `media-storage-service`, directory/auth introspect ผ่าน `coreClient` ของ `@hrm/service-clients` (cache 60s), `playwright-core` ถูกลบออกจากทั้ง repo พร้อม `lib/meeting/chromium.ts` และ migration 0036 ย้ายให้ service เป็นเจ้าของ เหลือ **`P4-07` Deploy + สลับ Gateway** (Gateway route `/api/meeting/*` → `MEETING_ORIGIN` พร้อมแล้ว) — `bun run test:packages` 50 tests ผ่าน, `next build` ผ่านโดยไม่มี `DATABASE_URL`

---

## 1. เป้าหมาย & ขอบเขต (Scope)

- **เป้าหมาย:** แยกระบบ **T.HOME Meeting**, **QR Join (`/join/[token]`)**, **Customer Feedback**, และ **Internal Errors** ออกเป็น `services/meeting-service` พร้อม **ถอด `playwright-core` / Chromium ออก 100%** และย้ายรูป Feedback จาก Local Disk ขึ้น Cloudinary
- **ไฟล์ต้นทางที่จะย้าย/ลบ:**
  - ย้าย: `app/api/meeting/app/[[...path]]/route.ts`, `app/api/meeting/join/[token]/route.ts`, `app/api/meeting/export/[id]/route.ts`, `lib/meeting/{db,domain,feedback-image-config,feedback-images,feedback-period,feedback-validation,report,server,types}.ts`
  - **ลบทิ้ง:** `lib/meeting/chromium.ts` และ dependency `playwright-core` จากทั้ง Repository
  - **ปรับใหม่:** `lib/meeting/feedback-image-storage.ts` (เปลี่ยนจาก Local Disk `uploads/feedback` → เรียก `media-storage-service` อัปโหลดขึ้น Cloudinary `hrm/feedback`)

---

## 2. สเปคทางเทคนิค (Technical Specification)

### 2.1 Database Ownership (9 ตาราง)
`meetings`, `participants`, `topics`, `suggestions`, `evaluations`, `participant_sessions`, `customer_feedback`, `customer_feedback_images`, `feedback_settings`

- ระยะแรกอยู่บน Supabase Free เดิมโดยแยก DB Role/Permissions (และเตรียมย้าย Schema/DB ได้ทันทีผ่าน `MEETING_DATABASE_URL`)
- **ตัด SQL Join ข้ามโดเมน:**
  - แทนที่ `listHrmEmployeesForMeeting` / `findActiveHrmEmployeesByIds` ใน `lib/meeting/db.ts` ด้วย `coreClient.getEmployeeDirectory({ activeOnly })` (มี In-memory cache 60 วินาที)
  - แทนที่การ query `users` / `employees` ใน `meetingManager()` ด้วย `coreClient.introspectAuth(token)`

### 2.2 การส่งออกรายงานการประชุมแบบ Zero Chromium (`GET /api/meeting/export/:id`)
| `format` | การทำงานใหม่ |
| :--- | :--- |
| `?format=pdf` | `meeting-service` ตรวจสิทธิ์ + โหลด `MeetingData` → ส่งไป `POST ${DOCUMENT_EXPORT_SERVICE_URL}/v1/render/meeting-report` (`{ format: "pdf", scores, data }`) → Stream PDF (`pdfmake` + `Prompt-Regular.ttf` + โลโก้ T.HOME) กลับให้ผู้ใช้ภายใน < 1 วินาที |
| `?format=xlsx` | ส่งไป `POST ${DOCUMENT_EXPORT_SERVICE_URL}/v1/render/meeting-report` (`{ format: "xlsx", scores, data }`) → Stream `.xlsx` |
| `?format=html` | เรนเดอร์ HTML เดิมจาก `reportHtml(data, scores)` (มีปุ่ม `window.print()` + `@media print` ไว้เป็นทางเลือกพิมพ์จาก Browser) |

### 2.3 การย้ายรูป Feedback จาก Local Disk → Cloudinary
- เดิม `customer_feedback_images.storage_path` เก็บ path บนดิสก์ (เช่น `uploads/feedback/<uuid>`)
- **แบบใหม่:**
  - อัปโหลดรูปใหม่ผ่าน `storageClient.uploadCloudinary({ scope: "feedback", ... })` แล้วเก็บ `https://res.cloudinary.com/...` ใน `storage_path` (หรือคอลัมน์ URL เดิมโดยไม่ต้องแก้โครงสร้างตารางมาก)
  - Endpoint แสดงรูป (`GET /api/meeting/app/feedback/images/:id`) หาก `storage_path` เป็น `https://...` ให้ Redirect หรือ Proxy stream จาก Cloudinary
  - เขียนสคริปต์ One-off `scripts/migrate-feedback-images-cloudinary.ts` ย้ายไฟล์เดิมใน `uploads/feedback/` ขึ้น Cloudinary และอัปเดต `customer_feedback_images.storage_path`

### 2.4 Environment Variables
```env
MEETING_DATABASE_URL=
APP_BASE_URL=
HRM_CORE_API_URL=
MEDIA_STORAGE_SERVICE_URL=
DOCUMENT_EXPORT_SERVICE_URL=
INTERNAL_SERVICE_SECRET=
```

---

## 3. รายการ Task ย่อย (Task Breakdown)

- [x] **`P4-01` Scaffold `services/meeting-service`**
  - สร้าง ElysiaJS + Bun project + `vercel.json` (`bunVersion: "1.x"`, `regions: ["sin1"]`)
- [x] **`P4-02` ย้าย Meeting & Feedback API Routes**
  - แปลง `app/api/meeting/app/[[...path]]/route.ts`, `app/api/meeting/join/[token]/route.ts`, `app/api/meeting/export/[id]/route.ts` เป็น ElysiaJS route modules (`meetings`, `participants`, `topics`, `suggestions`, `evaluations`, `join`, `feedback`, `export`)
  - คง `mutationGuard` (Origin + Content-Type check) และ Response format เดิม 100%
- [x] **`P4-03` ปรับ Export Endpoint ให้ใช้ `document-export-service` แทน Chromium**
  - `?format=pdf` และ `?format=xlsx` เรียก `exportClient.renderMeetingReport(...)`
  - `?format=html` คง `reportHtml()` เดิม
- [x] **`P4-04` ย้าย Feedback Image Storage → Cloudinary**
  - ปรับ `feedback-image-storage.ts` ให้อัปโหลด/ลบผ่าน `storageClient` (scope `"feedback"`)
  - เขียนสคริปต์ One-off ย้ายรูปเดิมใน `uploads/feedback/` ขึ้น Cloudinary + ทดสอบแสดงผลรูปเก่าและรูปใหม่
- [x] **`P4-05` ตัด Direct SQL Join กับ Core HRM**
  - เปลี่ยน `listHrmEmployeesForMeeting` / `findActiveHrmEmployeesByIds` ไปเรียก `coreClient.getEmployeeDirectory()` (cache 60s)
  - เปลี่ยน `meetingManager()` ไปใช้ `@hrm/auth` + `coreClient.introspectAuth()`
- [x] **`P4-06` ถอด `playwright-core` และแยก Ownership ของ 9 ตาราง**
  - ลบ `lib/meeting/chromium.ts`, ลบ `playwright-core` ออกจาก `package.json` ทุกตัว, ลบ `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` และ `MEETING_UPLOAD_DIR` ออกจาก `.env.example`
  - แยก Migration scripts ของ 9 ตาราง Meeting/Feedback ให้เป็นของ `services/meeting-service`
- [ ] **`P4-07` สลับ Gateway, ทดสอบ End-to-End & Deploy**
  - Deploy `services/meeting-service` ขึ้น Vercel (`sin1`, Bun Runtime)
  - อัปเดต `infra/gateway` Route `/api/meeting/*` → `meeting-service`
  - ทดสอบครบทุก Flow: สร้างประชุม → QR Join (`/join/[token]`) → เสนอหัวข้อ/ข้อเสนอแนะ → ประเมินผล → Export PDF (`pdfmake`), XLSX, HTML → สร้าง Feedback พร้อมรูป → Internal Errors

---

## 4. Verification & Definition of Done (DoD)

- [ ] ไม่มี `playwright-core` หลงเหลือใน `package.json` หรือ `bun.lock`
- [ ] Export PDF รายงานการประชุมทำงานได้ภายใน < 1 วินาที ภาษาไทยครบถ้วน และแสดงตารางประเมินผลแยกหน้าเมื่อ `scores=1`
- [ ] อัปโหลดและเปิดดูรูป Feedback ทำงานผ่าน Cloudinary ได้โดยไม่ใช้ Local Disk
- [ ] หน้า `/meetings`, `/join/[token]`, `/feedback`, `/internal-errors` ทำงานเหมือนเดิม 100% และไม่มี Cold Start 50 วินาที

---

## 5. Rollback Plan

- สลับ Route `/api/meeting/*` ใน Gateway กลับไปยังorigin เดิมได้ทันที (โดยเก็บ `uploads/feedback` backup ไว้ก่อนลบจนกว่าจะยืนยันรูปบน Cloudinary ครบ 100%)
