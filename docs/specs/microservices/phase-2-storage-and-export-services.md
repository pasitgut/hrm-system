# Phase 2 Spec & Plan: แยก `media-storage-service` และ `document-export-service`

> **Parent Spec:** [microservices-and-fe-be-separation.md](../microservices-and-fe-be-separation.md)  
> **Stack:** ElysiaJS + Bun Runtime (`bunVersion: "1.x"`)  
> **ระยะเวลาประมาณ:** 4–5 วัน  
> **Deploy Target:** **Vercel Serverless Functions (Region `sin1`, `maxDuration = 60`)** — 2 โปรเจกต์แยก (ฟรี 100% ไม่ผูกบัตร)

---

## 1. เป้าหมาย & ขอบเขต (Scope)

- **เป้าหมาย:** ดึง 2 ส่วนที่เป็น **Stateless / External Adapter** ออกจาก Monolith:
  1. **`media-storage-service`:** แยก Cloudinary (Direct Signed Upload + ImgBB migration) และ Google Drive (OAuth2 + 3 MiB Resumable Chunked Upload/Stream) พร้อมเพิ่ม Scope `feedback` สำหรับเตรียมรับรูปจาก Phase 4
  2. **`document-export-service`:** แยก Stateless PDF/XLSX Engine (`salary-slips`, `pdfmake`, `exceljs`, ฟอนต์ไทย, เทมเพลต) **พร้อมสร้าง Meeting Report PDF Builder (`pdfmake`) แทน Playwright Chromium**
- **ผลลัพธ์:** Monolith ไม่ต้องถือ Credentials ของ Cloudinary/Google Drive และไม่ต้อง Bundle ฟอนต์ไทย/เทมเพลต Excel ไว้ใน Core

---

## 2. สเปคทางเทคนิค (Technical Specification)

### 2.1 `services/media-storage-service`
- **ไฟล์ต้นทาง:** `lib/cloudinary.ts`, `lib/cloudinary-migration.ts` (เฉพาะส่วน Provider), `lib/google-drive.ts`, `lib/upload-token.ts`, `app/api/media/**`
- **Cloudinary Folders:** `asset`, `signature`, `avatar`, `agreement`, `leave`, **เพิ่ม `feedback: "hrm/feedback"`**
- **API Contract:**
  - **Public (ผ่าน Gateway, ตรวจ JWT):**
    - `POST /api/media/signature` → คืน Signed params สำหรับ Browser Direct Upload ไป Cloudinary
    - `POST /api/media/upload` → Server fallback upload (จำกัดขนาด < 4 MB)
    - `POST /api/media/migrate-imgbb` → (Admin only) สั่ง migrate batch
  - **Internal (`Bearer <INTERNAL_SERVICE_SECRET>`):**
    - `GET /health` → `{ cloudinaryConfigured: boolean, googleDriveConfigured: boolean }`
    - `POST /v1/cloudinary/upload` (multipart/base64 สำหรับ server-to-server เช่น `meeting-service` อัปโหลดรูป Feedback)
    - `POST /v1/cloudinary/migrate-url` `{ url, scope }` → `{ url, migrated }`
    - `POST /v1/cloudinary/migrate-html` `{ html, scope }` → `{ html, migratedCount, failedUrls }`
    - `POST /v1/drive/uploads/init` `{ fileName, mimeType, fileSize, employeeDocumentId }` → `{ uploadToken, chunkSize }`
    - `PUT /v1/drive/uploads/chunk` (3 MiB chunk + `uploadToken`) → `{ done: false, nextByte } | { done: true, driveFileId }`
    - `DELETE /v1/drive/uploads/cancel`
    - `GET /v1/drive/files/:driveFileId/stream` → Binary stream
    - `DELETE /v1/drive/files/:driveFileId`
- **ข้อกำหนดความปลอดภัย:** ห้ามเปิด `driveFileId` เป็น Public endpoint — `hrm-core-api` ต้องตรวจสิทธิ์ตาราง `employee_documents` ก่อนแล้วค่อย Stream ผ่าน Internal API

### 2.2 `services/document-export-service`
- **ไฟล์ต้นทาง:** `lib/salary-slips/*` (พร้อม `assets/`), `lib/pdfmake/server.ts`, `lib/reports/{ot,leave}/pdfmake.ts`, `lib/reports/pdf.ts`, `lib/payroll/{exports,workbook,summary-sheet}.ts`, `app/api/salary-slips/**`
- **Assets ที่ย้ายมาเก็บใน `services/document-export-service/assets/`:**
  - `template.xlsx`, `logo.png`, `LICENSE` (จาก `lib/salary-slips/assets/`)
  - ฟอนต์ไทย (`THSarabunNew`, `NotoSansThai`, `Prompt-Regular.ttf` จาก `public/fonts/`)
  - โลโก้ `thome-inspector-logo.jpg` (จาก `public/images/`)
- **API Contract:**
  - **Public (ผ่าน Gateway, ตรวจ JWT + Permission):**
    - `POST /api/salary-slips/parse` → แปลง `.xlsx` เป็น JSON model
    - `POST /api/salary-slips/export` → Stream `.pdf` หรือ `.xlsx`
  - **Internal (`Bearer <INTERNAL_SERVICE_SECRET>`):**
    - `GET /health` → `{ status: "ok", fontsLoaded: true }`
    - `POST /v1/render/ot-report` `{ format: "pdf"|"xlsx", document: OtReportDocument }` → Stream
    - `POST /v1/render/leave-report` `{ format: "pdf"|"xlsx", document: LeaveReportDocument }` → Stream
    - `POST /v1/render/payroll` `{ format, payload }` → Stream
    - **`POST /v1/render/meeting-report`** `{ format: "pdf"|"xlsx", scores: boolean, data: MeetingData }` → Stream
      - **Meeting PDF (`pdfmake`) Spec:** ใช้ฟอนต์ `Prompt-Regular.ttf`, โลโก้ `thome-inspector-logo.jpg`, กระดาษ A4 (margin 14–15mm), ครบทุก Section ตาม `lib/meeting/report.ts` (Header, ตารางข้อมูลการประชุม 2 คอลัมน์, หัวข้อการประชุมครั้งนี้, บรรทัดสรุป, ตารางผู้เข้าประชุม, รายการหัวข้อและมติ, ตารางข้อเสนอแนะ, หมายเหตุครั้งถัดไป, และขึ้นหน้าใหม่ `pageBreak: "before"` สำหรับตารางผลประเมินรายบุคคลเมื่อ `scores = true`)

---

## 3. รายการ Task ย่อย (Task Breakdown)

### Part A: `media-storage-service`
- [ ] **`P2-01` Scaffold `services/media-storage-service`**
  - สร้าง ElysiaJS + Bun project พร้อม `vercel.json` (`bunVersion: "1.x"`, `regions: ["sin1"]`)
- [ ] **`P2-02` ย้าย Cloudinary & Google Drive Adapters**
  - ย้าย `lib/cloudinary.ts`, `lib/google-drive.ts`, `lib/upload-token.ts` เข้า `src/providers/`
  - เพิ่ม `feedback: "hrm/feedback"` ใน `CLOUDINARY_FOLDERS`
- [ ] **`P2-03` สร้าง Public & Internal Routes**
  - Public: `/api/media/{signature,upload,migrate-imgbb}`
  - Internal: `/v1/cloudinary/*`, `/v1/drive/*`, `/health`
- [ ] **`P2-04` เชื่อมต่อ HRM → `media-storage-service`**
  - เพิ่ม `storageClient` ใน `@hrm/service-clients`
  - ปรับ `app/api/employees/[id]/documents/upload/{init,chunk}/route.ts`, `app/api/employee-documents/[id]/file/route.ts`, `app/api/employee-documents/[id]/route.ts` (DELETE), และ `lib/cloudinary-migration.ts` ให้เรียก `storageClient`
  - อัปเดต `infra/gateway` Route `/api/media/*` → `media-storage-service`

### Part B: `document-export-service`
- [ ] **`P2-05` Scaffold `services/document-export-service` & ย้าย Assets**
  - สร้าง ElysiaJS + Bun project พร้อม `vercel.json` (`bunVersion: "1.x"`, `regions: ["sin1"]`)
  - คัดลอก `assets/` (ฟอนต์ไทยทั้งหมด + โลโก้ + `template.xlsx`) และตั้ง path resolution ด้วย `import.meta.dir`
- [ ] **`P2-06` ย้าย Salary Slips, Reports & Payroll Renderers**
  - ย้าย `lib/salary-slips/*`, `lib/pdfmake/server.ts`, `lib/reports/{ot,leave}/pdfmake.ts`, `lib/payroll/{exports,workbook,summary-sheet}.ts`
  - สร้าง Routes `/api/salary-slips/{parse,export}` และ `/v1/render/{ot-report,leave-report,payroll}`
- [ ] **`P2-07` สร้าง Meeting Report PDF (`pdfmake`) & XLSX (`exceljs`) Builder**
  - เขียน `src/renderers/meeting-pdf.ts` (เทียบโครงสร้างกับ `lib/meeting/report.ts` ทุก Section + `Prompt-Regular.ttf` + `thome-inspector-logo.jpg`)
  - เขียน `src/renderers/meeting-xlsx.ts` (ย้าย logic ExcelJS จาก `app/api/meeting/export/[id]/route.ts`)
  - เปิด Endpoint `POST /v1/render/meeting-report` พร้อม Fixture Test ตรวจสระ/วรรณยุกต์ภาษาไทยและ Page break
- [ ] **`P2-08` เชื่อมต่อ HRM & Gateway → `document-export-service`**
  - เพิ่ม `exportClient` ใน `@hrm/service-clients`
  - ปรับ `app/api/reports/{ot,leave}/export/route.ts` และ `app/api/payroll/route.ts` (ส่วน export format) ให้เรียก `exportClient`
  - อัปเดต `infra/gateway` Route `/api/salary-slips/*` → `document-export-service`
- [ ] **`P2-09` ทดสอบ & Deploy ขึ้น Vercel (`sin1`)**
  - Deploy ทั้ง 2 โปรเจกต์บน Vercel (`sin1`, Bun Runtime)
  - ทดสอบ Upload รูป (Cloudinary) + Upload/Download เอกสาร >5 MB (Drive) + Export PDF/XLSX ทุกประเภท (OT, Leave, Payroll, Salary Slips, Meeting PDF fixture)

---

## 4. Verification & Definition of Done (DoD)

- [ ] อัปโหลดรูปโปรไฟล์, รูปทรัพย์สิน, ลายเซ็น, ใบลา สำเร็จผ่าน `media-storage-service`
- [ ] อัปโหลดเอกสารพนักงานขนาด >5 MB (Chunked) และดาวน์โหลดแบบตรวจสิทธิ์สำเร็จ
- [ ] Export PDF/XLSX ทุกประเภท (สลิปเงินเดือน, OT, Leave, Payroll, Meeting PDF) แสดงภาษาไทยสมบูรณ์ไม่มีสระลอย/ทับกัน และใช้เวลาเรนเดอร์ < 2 วินาที
- [ ] ลบ Credentials ของ Cloudinary และ Google Drive ออกจาก Env ของ HRM Core ได้อย่างปลอดภัย

---

## 5. Rollback Plan

- สลับ Route `/api/media/*` และ `/api/salary-slips/*` ใน Gateway กลับไปที่ Origin เดิม และเว้นว่าง `STORAGE_SERVICE_URL` / `EXPORT_SERVICE_URL` เพื่อ Fallback กลับโค้ดเดิม
