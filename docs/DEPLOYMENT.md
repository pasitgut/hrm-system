# คู่มือ Deploy ระบบ HRM ขึ้น Production ฉบับสมบูรณ์

> อัปเดตล่าสุด: **16 ธันวาคม 2026**
> สถาปัตยกรรม: **Next.js (Vercel) + Elysia Microservices (Vercel Bun Runtime) + Cloudflare Workers Gateway + Supabase PostgreSQL + Cloudinary + Google Drive**
> ไม่มี Docker/container ใน production — ใช้ Serverless ทั้งหมด

เอกสารนี้เป็นคู่มือหลักสำหรับ deploy ตั้งแต่เริ่มต้นจนเปิดใช้งานจริง รวมถึงการตรวจรับ (smoke test) การ backup การ rollback และการแก้ปัญหาที่พบบ่อย
เอกสารประกอบ: [Google Drive Storage](./GOOGLE_DRIVE_STORAGE.md), [LINE Bot Cutover](./runbooks/line-cutover.md), [Vercel Deployment Spec](./specs/vercel-deployment.md), [Production Audit](./audits/PRODUCTION-AUDIT-2026-12-13.md), [Design System](./DESIGN_SYSTEM.md)

---

## สารบัญ

1. [สรุปสถาปัตยกรรม](#1-สรุปสถาปัตยกรรม)
2. [สิ่งที่ต้องเตรียมก่อน Deploy](#2-สิ่งที่ต้องเตรียมก่อน-deploy)
3. [ตั้งค่าบริการภายนอก](#3-ตั้งค่าบริการภายนอก)
4. [Environment Variables ทั้งหมด (Matrix ต่อโปรเจกต์)](#4-environment-variables-ทั้งหมด-matrix-ต่อโปรเจกต์)
5. [ตรวจสอบโค้ดก่อน Deploy](#5-ตรวจสอบโค้ดก่อน-deploy)
6. [Migration และข้อมูลตั้งต้นบนฐานข้อมูลจริง](#6-migration-และข้อมูลตั้งต้นบนฐานข้อมูลจริง)
7. [ลำดับการ Deploy (Web → Services → Gateway)](#7-ลำดับการ-deploy-web--services--gateway)
8. [Cutover ทีละ Service และ Rollback Plan](#8-cutover-ทีละ-service-และ-rollback-plan)
9. [Post-Deploy Verification Checklist](#9-post-deploy-verification-checklist)
10. [Operations: Backup, Monitoring, Quota, Cron](#10-operations-backup-monitoring-quota-cron)
11. [Troubleshooting ที่พบบ่อย](#11-troubleshooting-ที่พบบ่อย)
12. [Checklist สรุปก่อน Go-Live](#12-checklist-สรุปก่อน-go-live)
13. [ผลตรวจความพร้อมล่าสุด (2026-12-16)](#13-ผลตรวจความพร้อมล่าสุด-2026-12-16)

---

## 1. สรุปสถาปัตยกรรม

```
Browser / LINE Platform
        │
        ▼
Cloudflare Workers Gateway (infra/gateway)  ── Cron: ทุก 5 นาที + ทุกวัน 08:00 ICT
        │
        ├──► Web: hrm-system (Vercel root, Next.js)  ── UI + fallback API ทั้งหมด (monolith mode)
        ├──► /api/checker/*      ──► checker-service
        ├──► /api/media/*        ──► media-storage-service
        ├──► /api/salary-slips/* ──► document-export-service
        ├──► /api/meeting/*      ──► meeting-service
        ├──► /api/line/webhook,
        │    /api/internal/integrations/retry ──► line-bot-service
        └──► /api/* (อื่น ๆ)     ──► hrm-core-api
                 │
                 ▼
        Supabase PostgreSQL (Pooler)  +  Google Drive  +  Cloudinary
```

### 1.1 องค์ประกอบและหน้าที่

| องค์ประกอบ | Deploy ที่ | หน้าที่ | หมายเหตุ |
| :--- | :--- | :--- | :--- |
| **hrm-system (web)** | Vercel project ที่ 1 — Root Directory `/` | หน้าเว็บ Next.js ทั้งหมด + API route fallback ทุกตัว | Framework Preset: Next.js, Region `sin1` |
| **hrm-core-api** | Vercel project ที่ 2 — `services/hrm-core-api` | Auth, employees, leave, OT, payroll, assets, reports, LINE/Leave internal | Bun Runtime, `maxDuration: 60` |
| **checker-service** | Vercel project ที่ 3 — `services/checker-service` | เชื่อม API Checker และ cache ข้อมูลงานตรวจบ้าน | ใช้ Cloudflare KV ได้ถ้าตั้งค่า |
| **media-storage-service** | Vercel project ที่ 4 — `services/media-storage-service` | Cloudinary upload/signature และ Google Drive เอกสารพนักงาน | รับ chunk 3 MiB |
| **document-export-service** | Vercel project ที่ 5 — `services/document-export-service` | แปลง/ส่งออก PDF, XLSX, salary slips | Stateless |
| **meeting-service** | Vercel project ที่ 6 — `services/meeting-service` | ระบบ T.HOME Meeting & Feedback | ใช้ media-storage/export service |
| **line-bot-service** | Vercel project ที่ 7 — `services/line-bot-service` | LINE webhook, leave/calendar bot, outbox retry | ปิดไว้ก่อนด้วย `LINE_BOT_ENABLED=false` |
| **Cloudflare Gateway** | Cloudflare Workers (`infra/gateway`) | รวมทุก service เป็น same-origin เดียว + บล็อก `/internal/*`, `/v1/*` + Cron | ต้อง deploy ผ่าน Wrangler |
| **Supabase PostgreSQL** | Supabase (แนะนำ `ap-southeast-1`) | ฐานข้อมูลหลักทั้งหมด | Runtime ใช้ Transaction Pooler `:6543`, Migration ใช้ Session Pooler `:5432` |
| **Google Drive** | Google Cloud OAuth | เก็บไฟล์เอกสารพนักงาน (สูงสุด 50 MB/ไฟล์) | Chunked resumable upload 3 MiB |
| **Cloudinary** | Cloudinary | รูปโปรไฟล์/ทรัพย์สิน/ลายเซ็น/รูปในสัญญา/feedback | Direct Signed Upload จาก browser |

> **สำคัญ:** Web project ที่ root เป็น **monolith ที่ทำงานได้ครบทุกฟีเจอร์ด้วยตัวเอง** ถ้ายังไม่ตั้ง `*_SERVICE_URL` ใด ๆ ระบบจะ fallback ไปใช้ handler ในตัว web ทันที ดังนั้นการ deploy เริ่มต้นจึง deploy เฉพาะ web ก็ใช้งานได้ก่อน แล้วค่อย cutover service ทีละตัวได้

### 1.2 เส้นทาง Routing ของ Gateway

| Path | ปลายทาง | ตัวแปรใน Gateway |
| :--- | :--- | :--- |
| `/internal`, `/internal/*`, `/v1`, `/v1/*` | **404 บล็อก** (ไม่ส่งต่อ) | — |
| `/api/checker`, `/api/checker/*` | checker-service | `CHECKER_ORIGIN` (ไม่ตั้ง = `WEB_ORIGIN`) |
| `/api/media`, `/api/media/*` | media-storage-service | `STORAGE_ORIGIN` |
| `/api/salary-slips`, `/api/salary-slips/*` | document-export-service | `EXPORT_ORIGIN` |
| `/api/meeting`, `/api/meeting/*` | meeting-service | `MEETING_ORIGIN` |
| `/api/line/webhook`, `/api/internal/integrations/retry` | line-bot-service | `LINE_BOT_ORIGIN` |
| `/api`, `/api/*` (ที่เหลือ) | hrm-core-api | `CORE_API_ORIGIN` |
| อื่น ๆ ทั้งหมด (หน้าเว็บ) | web | `WEB_ORIGIN` |

### 1.3 Cron ของ Gateway

ดูที่ `infra/gateway/wrangler.toml`:

| Cron (UTC) | เวลาไทย | การทำงาน |
| :--- | :--- | :--- |
| `*/5 * * * *` | ทุก 5 นาที | `POST {LINE_BOT_ORIGIN หรือ WEB_ORIGIN}/api/internal/integrations/retry` พร้อม `Authorization: Bearer $LINE_INTEGRATION_SECRET` |
| `0 1 * * *` | 08:00 | `GET {CORE_API_ORIGIN หรือ WEB_ORIGIN}/api/system/ready` (keep-alive Supabase Free ไม่ให้ pause) |

> **หมายเหตุ:** endpoint `/api/system/ready` มีอยู่ใน `hrm-core-api` เท่านั้น ถ้าใช้งานโหมด monolith ล้วน (ไม่ตั้ง `CORE_API_ORIGIN`) Cron keep-alive จะยิงไปที่ web แล้วได้ 404 — ควรตั้ง `CORE_API_ORIGIN` เมื่อเปิดใช้ Gateway หรือใช้บริการภายนอก ping หน้าเว็บแทน

---

## 2. สิ่งที่ต้องเตรียมก่อน Deploy

### 2.1 บัญชีและสิทธิ์

- [ ] บัญชี **Vercel** (Hobby ใช้ได้ ไม่ต้องผูกบัตร) — สิทธิ์สร้าง 7 projects
- [ ] โปรเจกต์ **Supabase** อย่างน้อย 1 โปรเจกต์สำหรับ production (แนะนำแยกโปรเจกต์ที่ 2 สำหรับ test DB — Free รองรับ 2 active projects)
- [ ] บัญชี **Cloudflare** (Workers Free) สำหรับ Gateway + Cron
- [ ] **Google Cloud Project** เปิด Google Drive API + Google Calendar API (ถ้าใช้ LINE Bot) + OAuth Consent Screen
- [ ] บัญชี **Cloudinary** (Free 25 credits/เดือน)
- [ ] **LINE Developers** Messaging API Channel + LINE OA แยกจาก `line-work-tracking` (ถ้าเปิดใช้ LINE Bot)
- [ ] บัญชี **API Checker** (`CHECKER_API_EMAIL`, `CHECKER_API_PASSWORD`) (ถ้าใช้ Work Tracking)

### 2.2 เครื่องมือบนเครื่องที่ใช้ deploy

- **Node.js 22 LTS** ขึ้นไป (Next.js 16 ต้องการ ≥ 20.9) และ **npm** (โปรเจกต์ใช้ `package-lock.json` แล้ว ไม่ใช้ Bun เป็น package manager หลัก)
- **Wrangler** (ผ่าน `npx wrangler`) สำหรับ deploy Gateway
- **PostgreSQL client** (`pg_dump`, `pg_restore`, `psql`) สำหรับ backup/ตรวจ DB
- **Git** — โค้ดต้องถูก push ขึ้น remote สาขาที่จะ deploy (Vercel Git integration)

### 2.3 โควต้า Free ที่ต้องรู้ (อ้างอิง ณ 2026-12-13)

| แพลตฟอร์ม | Limit สำคัญ | ผลกระทบ |
| :--- | :--- | :--- |
| Vercel Hobby | Request/Response body **4.5 MB** ต่อ function; runtime logs เก็บ **1 ชั่วโมง**; 100 deploy/วัน | ไฟล์ใหญ่ต้องใช้ chunk/direct upload; incident ต้องดู log ทันทีหรือมี log ภายนอก |
| Supabase Free | DB 500 MB, egress 5 GB, **pause หลังไม่มี activity 7 วัน**, **ไม่มี automatic backup** | ต้องมี daily ping (Cron) และ **pg_dump เอง** |
| Cloudflare Workers Free | 100,000 requests/วัน | เพียงพอสำหรับทีม 10–20 คน |
| Cloudinary Free | 25 credits/เดือน | ติดตามการใช้งาน ไม่เปิด transformation ฟุ่มเฟือย |
| Google Drive | 15 GB (บัญชีฟรี) | เอกสารพนักงานสูงสุด 50 MB/ไฟล์ |
| LINE OA | โควต้า push รายเดือนตามแผน | นับ push ต่อผู้อนุมัติต่อใบลา ควรเช็กก่อนเปิดบอท |

### 2.4 ข้อจำกัด 4.5 MB ที่ระบบจัดการไว้แล้ว

- **เอกสารพนักงาน (≤ 50 MB):** แบ่ง chunk ละ 3 MiB ผ่าน `/api/employees/[id]/documents/upload/init` + `/chunk` ไป Google Drive โดยตรง
- **รูปภาพทั้งหมด:** browser ย่อรูปแล้วอัปโหลดตรงไป Cloudinary ด้วย signed upload (`/api/media/signature`)
- **สลิปเงินเดือน:** ฝั่ง UI แบ่ง batch ≤ 3.5 MB, ฝั่ง server จำกัด 4 MB ต่อครั้ง
- **นำเข้า Google Sheet:** จำกัด 4 MB ต่อไฟล์ (แยกไฟล์/บีบอัดถ้าเกิน)
- **รูป feedback:** บีบอัดฝั่ง client เหลือ ≤ 800 KB/ไฟล์
- **Direct upload ไป Supabase Storage (`hrm-uploads`):** ใช้กับไฟล์ที่ใหญ่กว่า 4 MB (สลิปเงินเดือน/import) ถ้าตั้ง `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` ไว้ ไม่งั้น fallback เป็น multipart ≤ 4 MB

---

## 3. ตั้งค่าบริการภายนอก

### 3.1 Supabase (PostgreSQL)

1. สร้างโปรเจกต์ใหม่ เลือก Region **Southeast Asia (Singapore) `ap-southeast-1`** ให้ตรงกับ Vercel `sin1`
2. รวบรวม Connection String 2 เส้นจาก **Connect → Connection String → Pooler** (ห้ามใช้ host `db.<ref>.supabase.co` เพราะเป็น IPv6 และ Vercel ใช้ IPv4):
   - **Transaction Pooler (port `6543`)** → `DATABASE_URL` สำหรับ runtime
     ```
     postgresql://postgres.<project-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
     ```
     - ไม่ต้องใส่ `?pgbouncer=true` (ถ้าใส่ โค้ดจะตัดออกให้อัตโนมัติใน `lib/db/connection.ts`)
     - `prepare: false`, `ssl: require`, pool `max: 2` บน Vercel ถูกตั้งให้อัตโนมัติ
   - **Session Pooler (port `5432`)** → `DIRECT_DATABASE_URL` สำหรับ migration เท่านั้น
     ```
     postgresql://postgres.<project-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres
     ```
   - รหัสผ่านที่มีอักขระพิเศษ (`@ # ? /`) ต้อง URL-encode
3. **สร้าง Storage bucket สำหรับ Direct Upload** (ถ้าต้องการอัปโหลดไฟล์ > 4 MB):
   - ชื่อ bucket: `hrm-uploads` (หรือกำหนดเองผ่าน `SUPABASE_UPLOAD_BUCKET`)
   - ตั้ง CORS ให้อนุญาต `PUT` จาก origin ของเว็บ (`https://<domain>`) พร้อม headers ที่จำเป็น
   - เก็บ `SUPABASE_URL` และ `SUPABASE_SERVICE_ROLE_KEY` ไว้ฝั่ง server เท่านั้น
4. **ตรวจ RLS:** migration จะเปิด RLS ให้ทุกตารางใน schema `public` อยู่แล้ว (รวมตาราง LINE Bot ใน 0029 และ Meeting/Feedback ใน 0036) หลัง migrate ให้ตรวจซ้ำ:
   ```sql
   SELECT c.relname, c.relrowsecurity
   FROM pg_class c
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r'
   ORDER BY c.relname;
   ```
   ทุกแถวต้องเป็น `true` (ไม่มี policy สำหรับ `anon`/`authenticated` — ระบบเข้าถึงผ่าน direct Postgres connection ฝั่ง server เท่านั้น)
5. **Backup:** Supabase Free ไม่มี automatic backup ให้ ตั้ง routine `pg_dump` ตามหัวข้อ 10.1
6. ถ้าใช้ร่วมกับ `line-work-tracking` ให้ตั้ง env ฝั่งนั้นแยก (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`, `CHECKER_EMAIL`/`CHECKER_PASS`) และ **`hrm-system` เป็นเจ้าของ schema/migration แต่เพียงผู้เดียว**

### 3.2 Google Drive OAuth (เอกสารพนักงาน)

ทำตาม [GOOGLE_DRIVE_STORAGE.md](./GOOGLE_DRIVE_STORAGE.md) โดยสรุป:

1. เปิด **Google Drive API** ใน Google Cloud Console
2. สร้าง OAuth Client (Web application) และขอ Refresh Token ด้วย scope `drive.file`
3. **Publish App** ใน OAuth Consent Screen ออกจากโหมด Testing (ไม่งั้น Refresh Token หมดอายุทุก 7 วัน)
4. ตั้งค่า `GOOGLE_DRIVE_OAUTH_CLIENT_ID`, `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` (ห้ามใช้ prefix `NEXT_PUBLIC_`)
5. ระบบจะสร้างโฟลเดอร์ `HRM Employee Documents` ใน Drive ของบัญชีเจ้าของ token เมื่ออัปโหลดครั้งแรก (ต้องมี quota Drive เพียงพอ)

### 3.3 Cloudinary (รูปภาพทั้งหมด)

1. คัดลอก **Cloud Name**, **API Key**, **API Secret** จาก Dashboard
2. ตั้งค่าแบบใดแบบหนึ่ง:
   - `CLOUDINARY_CLOUD_NAME` + `CLOUDINARY_API_KEY` + `CLOUDINARY_API_SECRET`
   - หรือ `CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>`
3. ห้ามเปิดเผย `API_SECRET` ฝั่ง browser — client ขอ signature จาก `/api/media/signature` แล้วอัปโหลดตรงไป Cloudinary
4. ข้อมูลเดิมที่มีลิงก์ `ibb.co` จะถูกย้ายอัตโนมัติเมื่อเปิด/บันทึก หรือย้ายทั้งฐานข้อมูลด้วย `npm run db:migrate-imgbb-cloudinary` (ต้อง backup ก่อน)

### 3.4 Security Secrets

สร้างค่าแบบสุ่มยาว (เก็บใน Vercel Environment Variables / Cloudflare Secret เท่านั้น):

```bash
# JWT_SECRET
openssl rand -base64 32
# INTERNAL_SERVICE_SECRET (ใช้ค่าเดียวกันทุก service + Gateway)
openssl rand -base64 32
# LINE_INTEGRATION_SECRET (ใช้ใน line-bot-service + Cloudflare Gateway)
openssl rand -base64 32
```

- **`JWT_SECRET`**: ใช้เซ็น Session Cookie และเข้ารหัส upload token (`lib/upload-token.ts`) ถ้าไม่ตั้ง ระบบ login ไม่ได้ (fail-closed)
- **`INTERNAL_SERVICE_SECRET`**: ใช้ป้องกัน endpoint ภายใน (`/internal/*`, `/v1/*`) ระหว่าง service ต้องเป็นค่าเดียวกันทุก service และตั้งใน Gateway ด้วย ถ้าไม่ตั้ง endpoint ภายในจะตอบ 503
- **`UPLOAD_TOKEN_SECRET`** (ไม่บังคับ): ถ้าตั้งจะแยกคีย์ upload token ของ media-storage-service ออกจาก `JWT_SECRET` (ไม่ตั้งจะ fallback ไป `JWT_SECRET`)
- **`ADMIN_PASSWORD`**: **จำเป็นและต้องแข็งแรง** — ถ้าไม่ตั้ง ระบบจะใช้ built-in admin รหัสผ่าน `admin` (fail-open สำหรับ setup เท่านั้น)
- **`ADMIN_USERNAME`** (ค่าเริ่มต้น `admin`), **`ADMIN_EMAIL`** (ค่าเริ่มต้น `admin@peopleos.co`)

### 3.5 LINE Bot และ Google Calendar (ถ้าเปิดใช้)

1. สร้าง LINE Messaging API Channel → เก็บ `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`
2. สร้าง Google Cloud **Service Account** แยกจาก Google Drive OAuth:
   - เปิด Google Calendar API
   - แชร์ปฏิทินเป้าหมาย (`GOOGLE_CALENDAR_ID`) ให้อีเมล Service Account (`GOOGLE_SERVICE_ACCOUNT_EMAIL`) สิทธิ์แก้ไขกิจกรรม
   - ใส่ private key (PKCS8) ใน `GOOGLE_PRIVATE_KEY` (รองรับ `\n` แบบ escaped)
3. ตั้ง `LINE_BOT_ENABLED=false` ไว้ก่อน จนกว่าจะ migrate + ตั้ง secret + ตั้ง scheduler + ทดสอบช่องทางทดสอบครบ
4. ตั้ง LINE Webhook URL เป็น `https://<domain>/api/line/webhook` (ผ่าน Gateway) — Gateway และ proxy เปิดทางให้ route นี้โดยไม่ต้องมี session cookie
5. Scheduler: Gateway Cron ทุก 5 นาทีเรียก `/api/internal/integrations/retry` ด้วย Bearer `LINE_INTEGRATION_SECRET` (หรือใช้ pg_cron/pg_net ภายนอกก็ได้)
6. **ห้ามใช้ LINE OA เดียวกับ `line-work-tracking`** ถ้ายังไม่ได้ทำ routing แยก — คำสั่งส่งงานเดิมจะเสีย ดู [line-cutover.md](./runbooks/line-cutover.md)

---

## 4. Environment Variables ทั้งหมด (Matrix ต่อโปรเจกต์)

### 4.1 Web project (root `/`) — โหมด Monolith หรือ Web หน้าเว็บ

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `DATABASE_URL` | ✅ | Supabase Transaction Pooler `:6543` |
| `DIRECT_DATABASE_URL` | แนะนำ | Session Pooler `:5432` (ใช้กับ `npm run db:migrate`; ไม่จำเป็นบน runtime Vercel) |
| `AUTO_MIGRATE_ON_BOOT` | — | ปล่อยว่าง/`false` บน Vercel (ค่าเริ่มต้นเป็น `false` เมื่อมี `VERCEL=1`) |
| `JWT_SECRET` | ✅ | Secret สำหรับ session/upload token |
| `SESSION_COOKIE_NAME` | — | ค่าเริ่มต้น `hrm_session` |
| `ADMIN_PASSWORD` | ✅ | รหัสผ่าน built-in admin (ห้ามใช้ค่า default) |
| `ADMIN_USERNAME`, `ADMIN_EMAIL` | — | ค่าเริ่มต้น `admin` / `admin@peopleos.co` |
| `INTERNAL_SERVICE_SECRET` | ✅ เมื่อใช้ services | Bearer สำหรับเรียก service ภายใน |
| `CORE_API_URL` หรือ `GATEWAY_INTERNAL_URL` | split mode | ให้ web เรียก hrm-core-api เพื่อตรวจ session/auth แทนการต่อ DB เอง (ไม่ตั้ง = monolith fallback) |
| `CHECKER_SERVICE_URL` | เมื่อแยก checker | URL ของ checker-service |
| `STORAGE_SERVICE_URL` | เมื่อแยก media | URL ของ media-storage-service |
| `EXPORT_SERVICE_URL` | เมื่อแยก export | URL ของ document-export-service |
| `LINE_BOT_SERVICE_URL` | เมื่อแยก line bot | URL ของ line-bot-service |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_UPLOAD_BUCKET` | ตามต้องการ | Direct upload ไฟล์ใหญ่ไป Supabase Storage (bucket เริ่มต้น `hrm-uploads`) |
| `CHECKER_API_EMAIL`, `CHECKER_API_PASSWORD` | ถ้าใช้ Work Tracking | ใช้เมื่อไม่ตั้ง `CHECKER_SERVICE_URL` |
| `GOOGLE_DRIVE_OAUTH_CLIENT_ID`, `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` | ✅ ถ้าใช้เอกสาร | Google Drive OAuth |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` หรือ `CLOUDINARY_URL` | ✅ ถ้าใช้อัปโหลดรูป | Cloudinary |
| `LINE_BOT_ENABLED`, `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_INTEGRATION_SECRET`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID` | ถ้าใช้ LINE Bot | ใช้เมื่อ line bot รันใน web project (monolith) หรือส่งต่อผ่าน services |
| `APP_BASE_URL` | แนะนำ | URL สาธารณะของเว็บ (ใช้สร้างลิงก์ใน LINE/meeting) |
| `TEST_DATABASE_URL` | เฉพาะ CI/local | **ห้ามตั้งบน production** |

### 4.2 hrm-core-api (`services/hrm-core-api`)

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `DATABASE_URL` | ✅ | Transaction Pooler `:6543` |
| `JWT_SECRET` | ✅ | ต้องเป็นค่าเดียวกับ web |
| `SESSION_COOKIE_NAME` | — | ค่าเริ่มต้น `hrm_session` |
| `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_EMAIL` | ✅ | built-in admin |
| `INTERNAL_SERVICE_SECRET` | ✅ | Bearer ภายใน (ต้องตรงกันทุก service + gateway) |
| `CHECKER_SERVICE_URL` | ✅ | URL checker-service |
| `STORAGE_SERVICE_URL` | ✅ | URL media-storage-service |
| `LINE_BOT_SERVICE_URL` | ถ้าใช้ LINE Bot | URL line-bot-service |
| `CHECKER_API_EMAIL`, `CHECKER_API_PASSWORD` | fallback | ใช้เมื่อไม่ตั้ง `CHECKER_SERVICE_URL` |
| `CLOUDINARY_*` / `CLOUDINARY_URL` | fallback | ใช้เมื่อไม่ตั้ง `STORAGE_SERVICE_URL` |
| `GOOGLE_DRIVE_OAUTH_*` | fallback | ใช้เมื่อไม่ตั้ง `STORAGE_SERVICE_URL` |

### 4.3 checker-service (`services/checker-service`)

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `CHECKER_API_EMAIL`, `CHECKER_API_PASSWORD` | ✅ | บัญชี API Checker |
| `INTERNAL_SERVICE_SECRET` | ✅ | Bearer ภายใน |
| `CHECKER_BASE_URL` | — | URL ฐาน API Checker (ถ้าต่างจากค่าเริ่มต้น) |
| `CHECKER_TIMEOUT_MS`, `CHECKER_MAX_PAGES`, `CHECKER_CACHE_TTL_MS` | — | ค่าปรับแต่งเวลา/cache |
| `CF_ACCOUNT_ID`, `CF_KV_API_TOKEN`, `CF_KV_NAMESPACE_ID` | แนะนำ | ใช้ Cloudflare KV cache แทน memory (ไม่ตั้ง = cache หายทุก cold start และ login checker ซ้ำบ่อย) |

### 4.4 media-storage-service (`services/media-storage-service`)

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` หรือ `CLOUDINARY_URL` | ✅ | Cloudinary server-side |
| `GOOGLE_DRIVE_OAUTH_CLIENT_ID`, `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` | ✅ | Google Drive server-side |
| `JWT_SECRET` | ✅ | ตรวจ session cookie |
| `UPLOAD_TOKEN_SECRET` | — | ถ้าไม่ตั้ง fallback ไป `JWT_SECRET` |
| `INTERNAL_SERVICE_SECRET` | ✅ | Bearer ภายใน |

### 4.5 document-export-service (`services/document-export-service`)

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `HRM_CORE_API_URL` | ✅ | URL hrm-core-api เพื่อตรวจสิทธิ์ผู้ใช้/ดึงข้อมูลสลิป |
| `INTERNAL_SERVICE_SECRET` | ✅ | Bearer ภายใน |
| `SESSION_COOKIE_NAME` | — | ค่าเริ่มต้น `hrm_session` |

> service นี้ stateless 100% ไม่ใช้ฐานข้อมูล/ที่เก็บไฟล์ถาวร

### 4.6 meeting-service (`services/meeting-service`)

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `MEETING_DATABASE_URL` หรือ `DATABASE_URL` | ✅ | ใช้ `MEETING_DATABASE_URL` ก่อน |
| `JWT_SECRET` | ✅ | ตรวจ session |
| `SESSION_COOKIE_NAME` | — | ค่าเริ่มต้น `hrm_session` |
| `HRM_CORE_API_URL` | ✅ (split mode) | ตรวจสิทธิ์/ดึงข้อมูลพนักงานจาก core-api |
| `MEDIA_STORAGE_SERVICE_URL` | ✅ | เก็บรูป feedback ผ่าน media-storage (สำคัญบน Vercel) |
| `EXPORT_SERVICE_URL` | ✅ | สร้าง PDF/XLSX (ถ้าไม่ตั้งจะ export PDF ไม่ได้บน serverless) |
| `INTERNAL_SERVICE_SECRET` | ✅ | Bearer ภายใน |
| `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_EMAIL` | — | fallback built-in admin |
| `APP_BASE_URL` | ✅ | URL หน้าเว็บสำหรับลิงก์ในรายงาน/แชร์ |
| `MEETING_UPLOAD_DIR` | — | **ไม่ใช้บน Vercel** (filesystem ไม่ถาวร) ใช้เฉพาะ legacy local fallback |

> **คำเตือน:** ถ้าไม่ตั้ง `MEDIA_STORAGE_SERVICE_URL` รูป feedback จะถูกเขียนลงดิสก์ของ Serverless Function ซึ่งหายหลัง cold start/deploy — ห้ามใช้บน production

### 4.7 line-bot-service (`services/line-bot-service`)

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `LINE_DATABASE_URL` หรือ `DATABASE_URL` | ✅ | Transaction Pooler `:6543` |
| `LINE_BOT_ENABLED` | ✅ | ตั้ง `true` เมื่อพร้อมเปิดใช้งานจริง |
| `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN` | ✅ | LINE Messaging API |
| `LINE_INTEGRATION_SECRET` | ✅ | Bearer สำหรับ `/api/internal/integrations/retry` (ตรงกับ Gateway) |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID` | ✅ ถ้าซิงก์ปฏิทิน | Service Account + ปฏิทินที่แชร์สิทธิ์ |
| `HRM_CORE_API_URL` | ✅ | เรียก core-api สำหรับคำขอลา/ตรวจสิทธิ์ |
| `INTERNAL_SERVICE_SECRET` | ✅ | Bearer ภายใน |
| `JWT_SECRET` | ✅ | ตรวจ session (สำหรับ admin routes) |
| `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_EMAIL` | — | fallback built-in admin |

### 4.8 Cloudflare Gateway (`infra/gateway`)

| ตัวแปร | จำเป็น | คำอธิบาย |
| :--- | :---: | :--- |
| `WEB_ORIGIN` | ✅ | `https://<web-domain>` |
| `CORE_API_ORIGIN` | ✅ (split mode) | `https://<hrm-core-api>.vercel.app` |
| `CHECKER_ORIGIN` | ถ้าแยก | `https://<checker-service>.vercel.app` |
| `STORAGE_ORIGIN` | ถ้าแยก | `https://<media-storage-service>.vercel.app` |
| `EXPORT_ORIGIN` | ถ้าแยก | `https://<document-export-service>.vercel.app` |
| `MEETING_ORIGIN` | ถ้าแยก | `https://<meeting-service>.vercel.app` |
| `LINE_BOT_ORIGIN` | ถ้าแยก | `https://<line-bot-service>.vercel.app` |
| `LINE_INTEGRATION_SECRET` | ✅ ถ้าใช้ LINE Bot | **เก็บเป็น Worker Secret** (`wrangler secret put`) |

> การปล่อย origin ว่าง = Gateway ส่ง path นั้นไปที่ `WEB_ORIGIN` (monolith fallback) ทันที ใช้เป็นกลไก rollback ได้โดยไม่ต้อง deploy ใหม่

---

## 5. ตรวจสอบโค้ดก่อน Deploy

รันบน branch ที่จะ deploy ด้วย Node 22+ และ **ห้ามตั้ง `DATABASE_URL` ชี้ production ระหว่างรัน test**:

```bash
npm ci
npm run typecheck              # ต้องผ่าน (0 error)
npm run typecheck:packages     # packages + services + gateway
npm run test:packages          # 80 tests ผ่าน (packages/services/gateway)
npm run build                  # next build ต้องผ่านแม้ไม่มี DATABASE_URL
```

ทดสอบ component ที่เกี่ยวข้อง (ไม่ต้องใช้ DB):

```bash
node_modules/.bin/vitest run components/hrm/leave components/hrm/ot
```

### 5.1 Full test suite (ต้องมี Test Database)

```bash
# ใช้ Supabase test project แยกต่างหาก (ห้ามใช้ production)
export TEST_DATABASE_URL="postgresql://postgres.<test-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"
npm test
```

- suite ที่แตะ DB จะใช้ `TEST_DATABASE_URL` (ดู `tests/setup/db.ts`) ถ้าไม่ตั้งจะ fail ด้วย `DATABASE_URL is not set`
- ต้องรัน migration ลง test DB ก่อน (`DATABASE_URL="$TEST_DATABASE_URL" npm run db:migrate` หรือตามวิธีใน `tests/setup`)
- **ก่อน go-live ต้องรัน full suite บนเครื่อง/CI ที่มี test DB จริงให้เขียวทั้งหมด**

### 5.2 Dependency audit

```bash
npm audit --omit=dev
```

ณ 2026-12-16: พบ **6 moderate** เป็น transitive dependency ของ `exceljs` (`glob`, `uuid`) — `npm audit fix --force` จะ downgrade `exceljs` เป็น 3.4.0 (breaking) จึงยังไม่ควรแก้แบบ force ให้ติดตาม/อัปเกรด `exceljs` ในอนาคต

### 5.3 Git workflow

- โค้ดต้อง commit และ **push** branch ที่จะ deploy ขึ้น remote (`origin`) ก่อน Vercel จะ build
- แนะนำ deploy ผ่าน **Preview Deployment** และ smoke test ก่อน Promote เป็น Production
- ตรวจว่า `.env`, key, ไฟล์อัปโหลดไม่ถูก commit (อยู่ใน `.gitignore` แล้ว)

---

## 6. Migration และข้อมูลตั้งต้นบนฐานข้อมูลจริง

> **หลักการ:** Migration เป็น **release step ที่ควบคุมครั้งเดียว** ห้ามพึ่ง `AUTO_MIGRATE_ON_BOOT` บน Vercel (ค่าเริ่มต้นปิดอยู่แล้ว) และ **ห้ามรัน `db:seed` บน production**

### 6.1 Backup ก่อน Migrate (บังคับ)

```bash
export DIRECT_DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"
pg_dump "$DIRECT_DATABASE_URL" --no-owner --no-privileges --format=custom \
  --file="hrm-backup-$(date +%F-%H%M).dump"
```

- เก็บไฟล์ไว้ในที่ปลอดภัย (เช่น Google Drive ส่วนตัว/object storage)
- ควรทดสอบ restore ลงฐานข้อมูลทดสอบอย่างน้อย 1 ครั้งก่อน go-live

### 6.2 รัน Migration

```bash
export DIRECT_DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"
npm run db:migrate
```

`scripts/db/migrate.ts` → `lib/db/auto-migrate.ts` จะทำ:

1. รันไฟล์ SQL ใน `drizzle/` ทั้งหมดตามลำดับ (ปัจจุบันมี **40 migrations: `0000`–`0039`**) โดยใช้ Drizzle migrator
2. เติมข้อมูลพื้นฐานแบบ idempotent (`employment_statuses`, `employment_types`, `request_statuses`, `leave_types`, `ot_rate_settings`, `role_permissions`)
3. สร้างบัญชี `users` ให้พนักงานที่ยังปฏิบัติงาน มีอีเมลถูกต้อง แต่ยังไม่มีบัญชี (รหัสผ่านเริ่มต้น = รหัสพนักงาน 4 หลัก, `must_change_password = true`)

> **ห้ามใช้ `DATABASE_URL` (port 6543) รัน migration** — ต้องใช้ `DIRECT_DATABASE_URL` (Session Pooler port 5432) เท่านั้น ถ้าไม่มี `DIRECT_DATABASE_URL` script จะ fallback ไป `DATABASE_URL` ซึ่งอาจล้มเหลวกับ transaction pooler

### 6.3 ตรวจหลัง Migration

```sql
-- ตรวจว่า migration ครบ
SELECT count(*) FROM drizzle.__drizzle_migrations;

-- ตรวจตารางสำคัญมีอยู่จริง
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('employees','users','leave_requests','overtime_requests',
    'salary_slips','payroll_runs','asset_inventory','assets','meetings',
    'customer_feedback','line_integration_jobs')
ORDER BY table_name;
```

- ตรวจ RLS ตาม SQL ในหัวข้อ 3.1
- ตรวจว่า `drizzle/0039_asset_inventory.sql` ทำงานผ่าน (asset categories/inventory)

### 6.4 ข้อมูลตั้งต้นหลังเปิดระบบครั้งแรก

1. เข้าสู่ระบบด้วย built-in admin (`ADMIN_USERNAME` / `ADMIN_PASSWORD` ที่ตั้งไว้)
2. นำเข้าข้อมูลพนักงาน/วันลา/OT/งาน/ทรัพย์สิน ผ่าน **`/settings/import`** (รองรับ selective import ต่อแท็บจากไฟล์ `.xlsx` ของ Google Sheet)
3. ตั้งค่าองค์กร: departments, positions, leave types, OT rates, social security, role permissions (`/settings`)
4. สร้าง/ตรวจสิทธิ์ผู้ใช้ที่ `/settings/permissions` — ผู้ใช้ที่ถูก provision จะถูกบังคับเปลี่ยนรหัสผ่านครั้งแรก
5. ถ้ามีข้อมูลรูปจาก ImgBB เดิม: backup แล้วรัน `npm run db:migrate-imgbb-cloudinary` (ตรวจ `CLOUDINARY_*` ให้พร้อมก่อน)

**ห้ามรัน:**

```bash
# ❌ ห้ามบน production (จะ TRUNCATE ข้อมูลทั้งหมด)
npm run db:seed
npm run db:seed-volume
```

(`scripts/db/guard.ts` บล็อกอยู่แล้วเมื่อ `NODE_ENV`/`VERCEL_ENV=production` หรือ URL ชี้ Neon/Vercel — แต่ควรระวังด้วยตัวเอง)

---

## 7. ลำดับการ Deploy (Web → Services → Gateway)

> **หลักการ:** deploy Web ก่อน (ใช้งานได้แบบ monolith), deploy Services ให้ผ่าน `/health`, แล้วค่อยตั้ง Gateway และ cutover ทีละ service

### 7.1 ขั้นที่ 0 — Push โค้ด

```bash
git status            # ต้องสะอาด
git push origin <branch>
```

### 7.2 ขั้นที่ 1 — Deploy Web Project (root)

1. Vercel → **Add New Project** → Import repo `hrm-system`
2. ตั้งค่า:
   - **Project Name:** `hrm-system` (หรือตามต้องการ)
   - **Root Directory:** `./`
   - **Framework Preset:** Next.js
   - **Build Command:** `npm run build`
   - **Install Command:** `npm ci` (หรือค่าเริ่มต้น `npm install`; ต้องใช้ lockfile เดียวกับ root)
   - **Node.js Version:** 22.x
   - Region: มาจาก `vercel.json` = `sin1` (Singapore)
3. ใส่ Environment Variables ตามหัวข้อ 4.1 (Production + Preview แยกกัน; ใช้ Encrypted)
   - ถ้าเริ่มแบบ monolith ล้วน ยังไม่ต้องตั้ง `*_SERVICE_URL` และ `CORE_API_URL`
   - **ต้องตั้ง** `DATABASE_URL`, `JWT_SECRET`, `ADMIN_PASSWORD`, integration secrets ที่ใช้งาน
4. กด Deploy → ตรวจว่า build ผ่าน
5. ตั้ง Domain (เช่น `hrm.yourdomain.com`) ให้ web project

> Build ของ Next.js ต้องผ่านได้โดยไม่มี `DATABASE_URL` (DB ถูก init แบบ lazy) — ถ้า build fail เพราะต่อ DB แสดงว่ามีโค้ดไปเรียก DB ตอน build-time ต้องแก้ก่อน deploy

### 7.3 ขั้นที่ 2 — Deploy 6 Services บน Vercel (Bun Runtime)

สร้าง Vercel project แยกจาก repo เดียวกัน 6 โปรเจกต์:

| Project | Root Directory | ไฟล์ entry | `vercel.json` |
| :--- | :--- | :--- | :--- |
| `hrm-core-api` | `services/hrm-core-api` | `src/index.ts` | `bunVersion: 1.x`, `sin1`, `maxDuration: 60` |
| `checker-service` | `services/checker-service` | `src/index.ts` | เหมือนกัน |
| `media-storage-service` | `services/media-storage-service` | `src/index.ts` | เหมือนกัน |
| `document-export-service` | `services/document-export-service` | `src/index.ts` | เหมือนกัน |
| `meeting-service` | `services/meeting-service` | `src/index.ts` | เหมือนกัน |
| `line-bot-service` | `services/line-bot-service` | `src/index.ts` | เหมือนกัน |

ขั้นตอนต่อโปรเจกต์:

1. Add New Project → Import repo เดียวกัน → ตั้ง **Root Directory** เป็น `services/<ชื่อ service>`
2. Framework Preset: **Other**; ไม่ต้องตั้ง Build Command (Vercel ใช้ Bun runtime รัน TypeScript ตาม `vercel.json` ที่มี `bunVersion: 1.x`)
3. **สำคัญสำหรับ monorepo:** ถ้า Vercel build ไม่พบ workspace packages `@hrm/*` ให้เปิด **Include source files outside of the Root Directory** (Project Settings → General → Root Directory) หรือตรวจว่า Vercel มองเห็น `packages/` จาก root workspace ได้
4. ใส่ Environment Variables ตามหัวข้อ 4.2–4.7 ของ service นั้น
5. Deploy แล้วทดสอบ `https://<service>.vercel.app/health` ต้องได้ `{ "status": "ok", ... }`
   - `checker-service` / `media-storage-service` อาจแสดง `configured: false` ถ้ายังไม่ใส่ credentials — ต้องแก้ก่อนใช้งานจริง
6. **หลีกเลี่ยงการตั้ง `LINE_BOT_ENABLED=true`** จนกว่าจะพร้อม cutover (หัวข้อ 3.5 + [line-cutover.md](./runbooks/line-cutover.md))

> **ข้อควรระวัง:** URL `*.vercel.app` ของแต่ละ service เข้าถึงได้จากอินเทอร์เน็ตถ้ารู้ URL — endpoint ภายใน (`/internal/*`, `/v1/*`) ป้องกันด้วย `INTERNAL_SERVICE_SECRET` และ endpoint ผู้ใช้ตรวจ session cookie อยู่แล้ว ห้ามเปิด endpoint ที่ไม่ต้อง auth เพิ่มเติม และไม่ควรแชร์ URL service ให้ผู้ใช้ทั่วไปใช้โดยตรง (ให้ใช้ผ่าน Gateway domain เดียว)

### 7.4 ขั้นที่ 3 — Deploy Cloudflare Gateway

1. ตั้งค่า origin ของทุก service ที่จะใช้ — แนะนำตั้งผ่าน Cloudflare Dashboard (Worker → Settings → Variables) หรือ `wrangler secret put`:
   ```bash
   cd infra/gateway
   npx wrangler login
   # secrets (ต้องเข้ารหัส)
   npx wrangler secret put LINE_INTEGRATION_SECRET
   # origins (ตั้งเป็น variable ใน Dashboard หรือ wrangler secret put ก็ได้)
   # WEB_ORIGIN=https://hrm.yourdomain.com
   # CORE_API_ORIGIN=https://hrm-core-api-xxx.vercel.app
   # CHECKER_ORIGIN=...
   # STORAGE_ORIGIN=...
   # EXPORT_ORIGIN=...
   # MEETING_ORIGIN=...
   # LINE_BOT_ORIGIN=...
   ```
   > ค่าใน `wrangler.toml` `[vars]` เป็นค่า local dev (`WEB_ORIGIN=http://127.0.0.1:3000`) — ต้อง override ให้เป็น production ก่อน deploy
2. Deploy:
   ```bash
   cd infra/gateway
   npx wrangler deploy
   ```
3. ตรวจว่า Cron triggers ถูกสร้างตาม `wrangler.toml` (ทุก 5 นาที + `0 1 * * *`)
4. ผูก Custom Domain / Route ของ Worker เช่น `api.hrm.yourdomain.com` หรือใช้ Worker เป็นหน้าบ้านทั้งหมด (`hrm.yourdomain.com`) — แนะนำให้ผู้ใช้เข้า **domain เดียว** ผ่าน Gateway เพื่อให้ทุก request same-origin (cookie ทำงานถูกต้อง)
5. ตั้ง **Cloudflare Rate Limiting Rule** กับ `POST /api/auth/login` (แนะนำ เพราะในโค้ดไม่มี rate limit)
6. ทดสอบ:
   - `GET https://<gateway-domain>/login` → หน้าเว็บ
   - `GET https://<gateway-domain>/internal/anything` → **404** `INTERNAL_ROUTE_BLOCKED`
   - `GET https://<gateway-domain>/v1/anything` → **404**

### 7.5 ทางเลือก: โหมด Monolith ล้วน (ไม่ deploy Gateway/Services)

ถ้าต้องการเปิดใช้งานเร็วที่สุด:

- Deploy เฉพาะ Web project ที่ root
- ตั้ง `DATABASE_URL`, `JWT_SECRET`, `ADMIN_PASSWORD`, Google Drive, Cloudinary, (LINE ถ้าใช้) ให้ครบใน web project
- ใช้งานผ่าน Vercel domain ของ web ได้ทันที (ทุก API route มี fallback ในตัว)
- ข้อแลกเปลี่ยน: ไม่มี Gateway blocking `/internal/*` (แต่ route ใน Next ยังตรวจ auth เอง), ไม่มี Cron retry LINE/keep-alive จาก Gateway — ต้องตั้ง scheduler ภายนอกเอง, cold start รวมทุกอย่างไว้ที่เดียว
- แนะนำให้ย้ายมาใช้ Gateway + services ภายในรอบถัดไป

---

## 8. Cutover ทีละ Service และ Rollback Plan

### 8.1 ลำดับที่แนะนำ

1. **Migration** (`npm run db:migrate`) + backup เสร็จก่อน
2. **Deploy Web** (monolith) + smoke test ผ่าน domain Vercel
3. **Deploy Services ทั้ง 6** + ตรวจ `/health` และ config ที่จำเป็น
4. **Deploy Gateway** โดยให้ทุก origin (ยกเว้น `WEB_ORIGIN`) ยังว่าง → ทราฟฟิกทั้งหมดไป web monolith (พิสูจน์ว่า Gateway ทำงาน)
5. **Cutover ทีละ service** โดยตั้ง origin ใน Gateway ทีละตัว ตามลำดับที่เสี่ยงน้อยไปมาก แนะนำ:
   1. `STORAGE_ORIGIN` (media-storage) → ทดสอบอัปโหลดรูป/เอกสาร
   2. `EXPORT_ORIGIN` (document-export) → ทดสอบ export PDF/XLSX/สลิป
   3. `CHECKER_ORIGIN` (checker) → ทดสอบ Work Tracking
   4. `MEETING_ORIGIN` (meeting) → ทดสอบ meeting/feedback (ต้องมี `MEDIA_STORAGE_SERVICE_URL`, `EXPORT_SERVICE_URL`, `HRM_CORE_API_URL`)
   5. `CORE_API_ORIGIN` (core-api) → ครอบ `/api/*` ทั้งหมด ตรวจ login/สิทธิ์/CRUD ทุกโมดูล
      - ถ้าต้องการให้ web เรียก core-api สำหรับ SSR session ด้วย ให้ตั้ง `CORE_API_URL` ใน web project (redeploy web)
   6. `LINE_BOT_ORIGIN` (line-bot) → ตั้ง `LINE_BOT_ENABLED=true` ตาม runbook และเปลี่ยน LINE Webhook URL ครั้งเดียว
6. ทุกขั้นต้อง smoke test ตามหัวข้อ 9 ก่อนไปขั้นถัดไป

### 8.2 Rollback Plan

| สถานการณ์ | การแก้ไข | เวลา |
| :--- | :--- | :--- |
| Service ใหม่มีปัญหา (ระบบยังใช้ web monolith ได้) | **ลบ origin ของ service นั้นใน Cloudflare Gateway** → ทราฟฟิกกลับไป web ทันที | ~1 นาที |
| Web deploy ใหม่มีปัญหา | Vercel → Deployments → เลือก deployment เดิม → **Promote to Production** (Instant Rollback) | < 1 นาที |
| Gateway ใหม่มีปัญหา | Cloudflare → Deployments → Rollback เป็น version ก่อนหน้า | < 1 นาที |
| ปัญหาจาก LINE Bot | ตั้ง `LINE_BOT_ENABLED=false` (web + services) — หน้าเว็บยังทำงานปกติ หยุดเฉพาะ bot | ~1 นาที |
| ข้อมูลเสียหาย/ต้องกู้ฐานข้อมูล | หยุดทราฟฟิกชั่วคราว → restore จาก `pg_dump` ล่าสุด → ตรวจข้อมูล → เปิดระบบ | ตามขนาดข้อมูล |

**ข้อควรระวังด้าน Database Rollback:**

- Migration ทั้งหมดเป็นแบบ **additive** (เพิ่มตาราง/คอลัมน์/constraint) — **ห้าม drop ตารางใหม่หรือ revert migration อัตโนมัติ** เพราะข้อมูลที่เกิดหลัง deploy อาจอยู่ในตารางใหม่
- Rollback โค้ดได้ แต่ให้เก็บ schema ใหม่ไว้ และกู้จาก backup เฉพาะกรณีข้อมูลเสียหายรุนแรง
- ก่อน restore ฐานข้อมูล ให้ backup สถานะปัจจุบันก่อนเสมอ

---

## 9. Post-Deploy Verification Checklist

รันบน Production/Preview domain หลัง deploy ทุกครั้ง (ห้ามใช้ seed/reset บน production):

### 9.1 Authentication & สิทธิ์

- [ ] เปิด `/` ต้อง redirect ไป `/login` เมื่อยังไม่ล็อกอิน
- [ ] Login ด้วย built-in admin (`ADMIN_USERNAME`/`ADMIN_PASSWORD`) สำเร็จ
- [ ] Login ด้วยบัญชีพนักงาน (ถ้ามี) — ครั้งแรกถูกบังคับไป `/change-password`
- [ ] Logout แล้วเข้า `/api/*` ที่ต้อง auth ได้ `401`
- [ ] ตรวจ Cookie: `HttpOnly`, `SameSite=Lax`, `Secure` บน HTTPS
- [ ] ตรวจสิทธิ์ 3 บทบาท (`employee`, `hr`, `executive`) + admin: เมนูและ API ตรงตาม role, ไม่เห็นข้อมูลคนอื่น (self-only), เรียกข้ามสิทธิ์ได้ `403`
- [ ] ตรวจหน้า `/internal-errors` (admin) และ `/api/system/ready` (core-api) ว่า DB พร้อม

### 9.2 หน้าที่และฟีเจอร์หลัก (UI redesign ล่าสุด)

- [ ] Overview, Employees, Leave, OT, Approvals, Payroll, Assets, Documents, Profile, Work Tracking, Settings, Reports, Meeting/Feedback เปิดได้ทั้ง desktop และ mobile (≥ 375px)
- [ ] **วันลา:** มีมุมมอง Daily / Weekly / Monthly, Monthly แสดงปฏิทินเต็มเดือน, กดรายการในปฏิทิน/agenda แล้วเปิด dialog รายละเอียดได้, ปุ่มอนุมัติ/ไม่อนุมัติ/แก้ไขทำงานตามสิทธิ์
- [ ] **OT:** มีมุมมอง Daily / Weekly / Monthly, กดรายการแล้วเปิด dialog รายละเอียด, อนุมัติ/ไม่อนุมัติ/แก้ไข/ยกเลิกทำงานตามสิทธิ์
- [ ] ** payroll:** KPI strip แสดงครบ, ตาราง/การ์ดบน mobile เลื่อนได้, ฟังก์ชันเดิม (upload สลิป, workflow, export) ไม่เปลี่ยน
- [ ] ธีม light/dark และสี primary ตรง design tokens (`styles/theme.css`)

### 9.3 Database & Integrations

- [ ] เปิดรายการพนักงาน/วันลา/OT/เงินเดือน → query ผ่าน `DATABASE_URL` ได้
- [ ] เอกสารพนักงาน: อัปโหลดไฟล์เล็ก (< 1 MB) และไฟล์ใหญ่ (> 5 MB) ผ่าน chunked upload สำเร็จ + ดาวน์โหลดได้ + ตรวจสิทธิ์การเข้าถึง
- [ ] รูปภาพ: อัปโหลดรูปโปรไฟล์/ลายเซ็น/รูปทรัพย์สิน → Network ต้องยิงตรงไป `api.cloudinary.com` และบันทึก URL `res.cloudinary.com`
- [ ] Export PDF ภาษาไทย (สระ/วรรณยุกต์/เลขหน้า) และ XLSX จาก Reports + Salary Slips เปิดได้ถูกต้อง
- [ ] Salary slip: parse/upload (≤ 4 MB ต่อ batch) และ workflow ทำงาน
- [ ] Google Sheet import (`/settings/import`) ไฟล์ ≤ 4 MB ทำงาน (ทดสอบกับไฟล์ตัวอย่าง)
- [ ] Work Tracking: sync กับ API Checker สำเร็จ
- [ ] LINE Bot (ถ้าเปิด): webhook signature ผิดต้องตอบ 401, ทดสอบลงทะเบียน/ยื่นลา/อนุมัติ, Scheduler เรียก retry สำเร็จ, Cron keep-alive ทำงาน

### 9.4 Security & Platform

- [ ] ไม่มี secret ใน build logs / client bundle / source map
- [ ] Gateway: `/internal/*` และ `/v1/*` ตอบ 404
- [ ] Service ตรง `/health` ตอบ 200 (และ config flags ถูกต้อง)
- [ ] ตรวจ RLS ใน Supabase ครบทุกตาราง
- [ ] ตรวจว่า `LINE_BOT_ENABLED=false` ถ้ายังไม่พร้อมเปิดLINE จริง
- [ ] ตั้ง Cloudflare rate limit ที่ `/api/auth/login`
- [ ] บันทึก deployment record: commit SHA, วันที่, ผู้ deploy, ผล smoke, migration version

---

## 10. Operations: Backup, Monitoring, Quota, Cron

### 10.1 Backup (Supabase Free ไม่มี automatic backup)

- **ความถี่แนะนำ:** `pg_dump` ทุกวัน (หรืออย่างน้อย 3 ครั้ง/สัปดาห์) เก็บไว้ 4–8 สัปดาห์ + เก็บสำเนารายเดือน
- ใช้ Session Pooler `:5432` และ `--format=custom`:
  ```bash
  pg_dump "$DIRECT_DATABASE_URL" --no-owner --no-privileges --format=custom \
    --file="hrm-backup-$(date +%F).dump"
  ```
- อัปโหลดไฟล์ไปเก็บนอก Supabase (Google Drive ส่วนตัว / object storage ฟรี)
- **ทดสอบ restore อย่างน้อย 1 ครั้งก่อน go-live และทุกครั้งที่เปลี่ยน schema ใหญ่**:
  ```bash
  createdb hrm_restore_test
  pg_restore --no-owner --no-privileges --dbname="postgresql://.../hrm_restore_test" hrm-backup-YYYY-MM-DD.dump
  ```
- หลีกเลี่ยงการเก็บ backup ที่มีข้อมูลส่วนบุคคลแบบเปิดสาธารณะ — ใช้สิทธิ์จำกัด

### 10.2 Monitoring & Logs

- **Vercel Hobby เก็บ runtime logs เพียง 1 ชั่วโมง** — เวลาเกิด incident ให้ดู logs ทันที หรือเก็บ structured JSON log จาก service (มี `x-request-id` ในทุก response ผ่าน Gateway)
- Health endpoints:
  - Web: `https://<domain>/login`
  - แต่ละ service: `https://<service>.vercel.app/health`
  - Core: `https://<gateway-domain>/api/system/ready` (ต้องมี session/admin? ตรวจตาม implementation) — ใช้กับ Cron keep-alive
- ตรวจ Vercel Deployments และ Cloudflare Worker Analytics สัปดาห์แรกหลัง go-live
- ตรวจ quota: Vercel bandwidth/function GB-hours, Supabase DB size/egress, Cloudinary credits, LINE push quota

### 10.3 Cron/Scheduler

- Gateway Worker มี Cron ในตัว (`infra/gateway/wrangler.toml`):
  - ทุก 5 นาที: retry LINE/Calendar outbox (`/api/internal/integrations/retry`) — ต้องมี `LINE_INTEGRATION_SECRET` และปลายทาง (`LINE_BOT_ORIGIN` หรือ `WEB_ORIGIN`) ที่เปิดใช้
  - ทุกวัน 01:00 UTC (08:00 ICT): keep-alive `/api/system/ready` — ตั้ง `CORE_API_ORIGIN` ให้ชี้ hrm-core-api เพื่อไม่ให้ได้ 404
- ถ้าไม่ใช้ Gateway ให้ตั้ง external cron (เช่น GitHub Actions, cron-job.org, Supabase pg_cron) เรียก endpoint เดียวกันพร้อม Bearer secret

### 10.4 การหมุนเวียน Secret (Secret Rotation)

- `JWT_SECRET`: เปลี่ยนแล้วผู้ใช้ทุกคนต้อง login ใหม่ (แจ้งล่วงหน้า) — ควรทำนอกเวลาทำงาน
- `INTERNAL_SERVICE_SECRET`: ต้องอัปเดตทุก service + Gateway พร้อมกัน (อาจมีช่วงสั้น ๆ ที่ service คุยกันไม่ได้ — ทำนอกเวลาทำงาน)
- `ADMIN_PASSWORD`: เปลี่ยนใน Vercel env แล้ว redeploy; ตรวจว่าไม่มีใครใช้ค่า default
- Google Refresh Token / Cloudinary / LINE token: สร้างใหม่ในคอนโซลต้นทาง อัปเดต env แล้ว redeploy service ที่เกี่ยวข้อง

---

## 11. Troubleshooting ที่พบบ่อย

| อาการ | สาเหตุที่พบบ่อย | วิธีแก้ |
| :--- | :--- | :--- |
| เปิดเว็บแล้วขึ้นแบนเนอร์ / `DATABASE_URL is not set` | ยังไม่ตั้ง `DATABASE_URL` หรือตั้งผิด environment (Preview vs Production) | ตั้งค่าใน Vercel → Redeploy |
| `ENETUNREACH` / ต่อ DB ไม่ได้บน Vercel | ใช้ host `db.<ref>.supabase.co` (IPv6) | เปลี่ยนเป็น Pooler host `aws-0-<region>.pooler.supabase.com` port 6543 (runtime) / 5432 (migration) |
| `unrecognized configuration parameter` / error `42704` | มี `?pgbouncer=true` หรือ query param ที่ไม่รองรับ | ลบออก (โค้ด sanitize ให้แล้ว แต่ควรลบออกจาก URL ด้วย) |
| `MaxClientsInSessionMode` / `too many clients` / `53300` | ใช้ Session Pooler เป็น `DATABASE_URL` หรือ auto-migrate เปิดบน Vercel | Runtime ต้องใช้ port 6543; ตั้ง `AUTO_MIGRATE_ON_BOOT=false` |
| `password authentication failed` / `tenant or user not found` | รหัสผ่านผิด / ไม่ได้ URL-encode อักขระพิเศษ / username ไม่ใช่ `postgres.<project-ref>` | แก้ connection string และ URL-encode รหัสผ่าน |
| Migration fail | รันด้วย Transaction Pooler `:6543` | ใช้ `DIRECT_DATABASE_URL` (Session Pooler `:5432`) |
| Deploy service fail: Cannot find module `@hrm/*` | Vercel ไม่เห็น workspace packages นอก root directory | เปิด "Include source files outside of the Root Directory" หรือตรวจ root directory เป็น `services/<name>` |
| เรียก service แล้วได้ 401/503 | `INTERNAL_SERVICE_SECRET` ไม่ตรงกัน หรือไม่ได้ตั้ง | ตั้งค่าเดียวกันทุก project + Gateway secret |
| เรียก `/api/system/ready` ผ่าน Gateway ได้ 404 | ยังไม่ได้ตั้ง `CORE_API_ORIGIN` (web monolith ไม่มี route นี้) | ตั้ง `CORE_API_ORIGIN` ชี้ hrm-core-api |
| อัปโหลดไฟล์ใหญ่ได้ `413 Payload Too Large` | ไฟล์เกิน 4.5 MB ของ Vercel | ใช้ chunk upload/direct storage ตามหัวข้อ 2.4; แบ่งไฟล์สลิป/Sheet |
| รูป feedback หายหลัง deploy/cold start | ไม่ได้ตั้ง `MEDIA_STORAGE_SERVICE_URL` (เขียนลง local disk) | ตั้ง `MEDIA_STORAGE_SERVICE_URL` ชี้ media-storage-service |
| Export PDF จาก meeting ไม่ได้ | ไม่ได้ตั้ง `EXPORT_SERVICE_URL` | ตั้ง `EXPORT_SERVICE_URL` ชี้ document-export-service |
| Google Drive upload fail `invalid_grant` | OAuth Consent ยังอยู่โหมด Testing (refresh token หมดอายุ 7 วัน) | Publish App แล้วขอ refresh token ใหม่ |
| Cloudinary upload fail / signature ผิด | `CLOUDINARY_*` ไม่ครบ หรือ secret หลุดไป client | ตรวจ env ฝั่ง server เท่านั้น |
| LINE webhook 401 | `LINE_CHANNEL_SECRET` ไม่ตรง / request body ถูกแก้ | ตรวจ secret และแน่ใจว่า Gateway ส่ง raw body ตรง (โค้ดทำอยู่แล้ว) |
| LINE ไม่ส่งข้อความ / retry ไม่ทำงาน | `LINE_BOT_ENABLED=false`, `LINE_INTEGRATION_SECRET` ไม่ตรง, Cron ยังไม่ทำงาน, หรือ `LINE_BOT_ORIGIN` ว่าง | ตรวจ env + Worker Cron logs + ทดสอบเรียก retry ด้วยมือ |
| Gateway ตอบ 404 `INTERNAL_ROUTE_BLOCKED` | เข้า `/internal/*` หรือ `/v1/*` โดยตรงผ่าน public domain | ถูกต้อง (เป็นการป้องกัน) — service ภายในต้องเรียกกันด้วย secret ผ่าน internal path เท่านั้น |
| Cron keep-alive ไม่ทำงาน / Supabase ถูก pause | Gateway ยังไม่ deploy หรือ origin ชี้ผิด | Deploy Gateway, ตรวจ `CORE_API_ORIGIN`, ตรวจ Cron ใน Cloudflare Dashboard |
| Full test suite fail `DATABASE_URL is not set` | ไม่ได้ตั้ง `TEST_DATABASE_URL` | ใช้ Supabase test project แยก แล้วตั้ง `TEST_DATABASE_URL` |

---

## 12. Checklist สรุปก่อน Go-Live

### ด้านโค้ด/บิลด์
- [ ] `npm ci` สำเร็จ
- [ ] `npm run typecheck` ผ่าน
- [ ] `npm run typecheck:packages` ผ่าน
- [ ] `npm run test:packages` ผ่าน (80 tests)
- [ ] `npm run build` ผ่านโดยไม่มี `DATABASE_URL`
- [ ] Component tests ที่เปลี่ยน (leave/OT/payroll ฯลฯ) ผ่าน
- [ ] Full test suite บน test DB จริง (`TEST_DATABASE_URL`) ผ่านทั้งหมด
- [ ] Code ถูก commit + push ขึ้น remote แล้ว

### ด้านฐานข้อมูล/ความปลอดภัย
- [ ] Backup ล่าสุดก่อน migrate และทดสอบ restore แล้ว
- [ ] `npm run db:migrate` ด้วย `DIRECT_DATABASE_URL` สำเร็จ (ครบ 0000–0039)
- [ ] RLS เปิดทุกตารางใน schema `public`
- [ ] `ADMIN_PASSWORD` ตั้งค่าแข็งแรง (ไม่ใช่ `admin`)
- [ ] `JWT_SECRET` สุ่มยาว
- [ ] `INTERNAL_SERVICE_SECRET` สุ่มยาวและตรงกันทุก service + Gateway
- [ ] `LINE_INTEGRATION_SECRET` สุ่มยาวและตรงกัน (ถ้าใช้ LINE)
- [ ] `LINE_BOT_ENABLED=false` จนกว่าจะพร้อม cutover
- [ ] Cloudflare rate limit ที่ `/api/auth/login`
- [ ] ไม่มี secret หลุดใน repo / client bundle / log

### ด้านบริการภายนอก
- [ ] Supabase pooler ทั้ง 2 เส้นถูกต้อง + bucket `hrm-uploads` + CORS (ถ้าใช้ direct upload)
- [ ] Google Drive OAuth Publish App แล้ว + ทดสอบ upload/download
- [ ] Cloudinary ตั้งค่าครบ + ทดสอบ direct upload
- [ ] API Checker credentials พร้อม (ถ้าใช้ Work Tracking)
- [ ] Google Calendar Service Account แชร์สิทธิ์ปฏิทิน (ถ้าใช้ LINE Calendar)
- [ ] LINE OA แยกจาก `line-work-tracking` (ถ้าใช้ LINE Bot)

### ด้าน Deploy/Operations
- [ ] Web project deploy ผ่าน + ตั้ง domain
- [ ] Services ทั้ง 6 deploy ผ่าน + `/health` ok
- [ ] Gateway deploy ผ่าน + ตั้ง origin/secrets + Custom Domain + Cron
- [ ] Smoke test ครบ 3 บทบาท + admin + ทุกฟีเจอร์หลักผ่าน
- [ ] ตั้ง backup routine `pg_dump` + เก็บนอก Supabase
- [ ] บันทึก deployment record (commit, วันที่, ผู้ deploy, migration version, ผล smoke)
- [ ] แจ้งผู้ใช้เรื่องบัญชีเริ่มต้น/การเปลี่ยนรหัสผ่านครั้งแรก

---

## 13. ผลตรวจความพร้อมล่าสุด (2026-12-16)

การตรวจใน repo นี้ (ไม่มี `.env`/production DB ในเครื่อง จึงไม่สามารถทดสอบกับ DB จริงได้):

| รายการ | ผล |
| :--- | :--- |
| `npm run typecheck` | ✅ ผ่าน (แก้ type ของ optional props ใน `OtCalendarView`/`LeaveCalendarView` แล้ว) |
| `npm run typecheck:packages` | ✅ ผ่าน |
| `npm run test:packages` | ✅ **80/80 ผ่าน** (15 ไฟล์) |
| `npm run build` (ไม่มี `DATABASE_URL`) | ✅ ผ่าน — Next.js 16.5.1 compile + typecheck + สร้าง route ครบ |
| Component tests (leave + OT) | ✅ **52/52 ผ่าน** (9 ไฟล์) |
| Full web test suite `npm test` | ⚠️ **ยังรันไม่จบในเครื่องนี้** — ไม่มี `TEST_DATABASE_URL` (41 ไฟล์ / 267 tests fail เพราะ `DATABASE_URL is not set`; 66 ไฟล์ / 332 tests ผ่าน) ต้องรันบนเครื่อง/CI ที่มี test DB |
| `drizzle-kit check` | ⚠️ ต้องมี `DATABASE_URL`/`DIRECT_DATABASE_URL` จึงรันได้ — ยังไม่ได้ execute |
| `npm audit --omit=dev` | ⚠️ 6 moderate (transitive ของ `exceljs`: `glob`, `uuid`) — ยังไม่ควร `fix --force` |
| Branch `feat/ux-flow-polish` | ⚠️ ยังไม่ push/merge ขึ้น `origin/main` (มี commit ใน local branch ที่ยังไม่ขึ้น remote) |

### ข้อสรุปความพร้อม

**พร้อม deploy ในระดับโค้ด/บิลด์ ✅** (หลังแก้ typecheck blocker ข้างต้น) แต่ **ยังไม่ควรกด go-live ทันที** จนกว่าจะทำรายการเหล่านี้:

1. **รัน full test suite บน test DB จริง** (`TEST_DATABASE_URL`) ให้เขียวทั้งหมด — เป็นช่องว่างเดียวที่ยังพิสูจน์ไม่ได้ในเครื่องนี้
2. **ตั้ง `ADMIN_PASSWORD`, `JWT_SECRET`, `INTERNAL_SERVICE_SECRET`, `LINE_INTEGRATION_SECRET`** (ค่า default `admin`/`admin` เป็นความเสี่ยง critical)
3. **Backup + รัน migration 0000–0039 บน Supabase จริง** และตรวจ RLS
4. **ตั้ง env ของทุก project ให้ครบ** (โดยเฉพาะ `MEDIA_STORAGE_SERVICE_URL`, `EXPORT_SERVICE_URL`, `HRM_CORE_API_URL` ของ meeting)
5. **Push branch + deploy Preview → smoke test → Production** และตั้ง backup routine
6. ติดตาม `npm audit` 6 moderate ของ `exceljs` (ยอมรับชั่วคราวได้ในทีมภายใน แต่ควรวางแผนอัปเกรด)

---

## เอกสารที่เกี่ยวข้อง

- [Design System](./DESIGN_SYSTEM.md)
- [Google Drive Storage Setup](./GOOGLE_DRIVE_STORAGE.md)
- [LINE Bot Cutover Runbook](./runbooks/line-cutover.md)
- [Vercel & Supabase Architecture Spec](./specs/vercel-deployment.md)
- [External Service Integrations Spec](./specs/external-service-integrations.md)
- [Production Verification Spec](./specs/production-verification.md)
- [Production Audit 2026-12-13](./audits/PRODUCTION-AUDIT-2026-12-13.md)
- [Database DBML](./database.dbml)
- [Scripts README](../scripts/README.md)
