# Spec: Deploy แบบ Serverless บน Vercel (ไม่มี Docker)

> **อัปเดต 2026-12-13:** เปลี่ยนจาก Container (`Dockerfile.vercel`) มาเป็น **serverless 100%** ตามนโยบายใหม่ — frontend เป็น Next.js native บน Vercel, backend แยกเป็นโปรเจกต์ต่อ service, ไม่มี Docker ใน production อีกต่อไป (ต้นเหตุเดิม: container หลับแล้วปลุกช้า/cold start เปิดหน้าเว็บช้า)

## เป้าหมาย

Deploy HRM ทั้ง frontend และ backend เป็น Vercel Serverless Functions (Fluid compute):

| Vercel Project | Root Directory | Runtime |
| :--- | :--- | :--- |
| `hrm-system` (web + fallback APIs) | `/` (repo root) | Next.js (Node) `sin1` |
| `hrm-core-api` | `services/hrm-core-api` | Bun + Elysia `sin1`, maxDuration 60 |
| `checker-service` | `services/checker-service` | Bun + Elysia `sin1`, maxDuration 60 |
| `media-storage-service` | `services/media-storage-service` | Bun + Elysia `sin1`, maxDuration 60 |
| `document-export-service` | `services/document-export-service` | Bun + Elysia `sin1`, maxDuration 60 |
| `meeting-service` | `services/meeting-service` | Bun + Elysia `sin1`, maxDuration 60 |
| `line-bot-service` | `services/line-bot-service` | Bun + Elysia `sin1`, maxDuration 60 |

เชื่อมทุกโปรเจกต์ผ่าน Cloudflare Workers Gateway (`infra/gateway`, same-origin + Cron) — ดูรายละเอียดใน `../DEPLOYMENT.md` หัวข้อ 5 และ matrix env variables ใน `docs/audits/PRODUCTION-AUDIT-2026-12-13.md` หัวข้อ 5.3

## ข้อกำหนด

- **ห้ามใช้ Docker/container ใน production** — ไม่มี `Dockerfile*`/`docker-compose.yml` ใน repo แล้ว; local dev รันตรงด้วย `bun run dev` ต่อ service + Supabase (test project แยก) หรือ Postgres ที่ผู้พัฒนาจัดการเอง
- ห้ามฝัง `DATABASE_URL`, `JWT_SECRET`, OAuth/API keys หรือข้อมูล environment ลงในโค้ดหรือ client bundle
- ตั้งค่าอย่างน้อย `DATABASE_URL`, `JWT_SECRET`, `SESSION_COOKIE_NAME`; เพิ่ม integration secrets เฉพาะ service ที่เปิดใช้ (ดู env matrix ใน audit)
- ใช้ PostgreSQL ภายนอก (Supabase) ผ่าน Pooler; filesystem ของ function ไม่ใช่ durable storage — รูป/ไฟล์ทั้งหมดอยู่ Cloudinary/Google Drive เท่านั้น
- Migration เป็น release step ที่ควบคุมครั้งเดียว (`npm run db:migrate` ด้วย Session Pooler) ไม่รัน auto-migrate บน Vercel (ค่าเริ่มต้น `AUTO_MIGRATE_ON_BOOT=false` บน Vercel อยู่แล้ว)
- ทุก request body ต้องไม่เกินข้อจำกัดแพลตฟอร์ม **4.5 MB** — ระบบจัดการไว้แล้ว: อัปโหลดเอกสารพนักงานแบบ chunk 3 MiB, สลิปเงินเดือนแบ่ง batch ≤3.5 MB (ฝั่ง UI) และจำกัดฝั่งเซิร์ฟเวอร์ 4 MB, รูป feedback บีบอัดฝั่ง client เหลือไฟล์ละ ≤800 KB, อัปโหลดรูปทั่วไปตรงไป Cloudinary
- Cold start: Vercel Fluid instances อบอุ่นเร็วและไม่ "หลับ" แบบ container ฟรี — งานพื้นหลังที่ต้องรันเป็นรอบใช้ Cloudflare Cron ยิงเข้า service โดยตรง ไม่ต้องมี process ค้าง

## วิธีตรวจรับ

1. Deploy Preview ทุกโปรเจกต์ (root + อย่างน้อย service ที่เกี่ยวข้องกับงานรอบนั้น) แล้วตรวจ login, permission, report PDF, salary export, upload/download ที่เปิดใช้งาน
2. ยืนยันว่าไม่มี secret หลุดใน build logs/artifacts และ `next build` ผ่านโดยไม่ตั้ง `DATABASE_URL`
3. หลัง Preview ผ่าน ให้บันทึก migration version, backup, rollback (สลับ Gateway origin กลับ) และผล smoke ก่อน Production deploy

## เกณฑ์ตรวจรับ

- Build ผ่านด้วย package lock ปัจจุบันทุกโปรเจกต์
- Vercel Preview ผ่าน functional smoke โดยไม่มี secret ใน logs/artifacts
- Database migration ทำครั้งเดียวและ application version ที่ deploy ใช้งาน schema ได้
- มีบันทึกผล deployment, environment ที่ตรวจ (ไม่บันทึกค่าลับ), rollback plan และผู้อนุมัติ production

## Shared Supabase Database กับ `line-work-tracking`

- ทั้ง `hrm-system` (โปรเจกต์หลักบน Vercel) และ `line-work-tracking` (LINE Bot webhook บน Vercel แยกโปรเจกต์) ใช้ **Supabase PostgreSQL ฐานเดียวกัน**
- **`hrm-system` เป็นเจ้าของ schema และ migrations เพียงผู้เดียว** (`lib/db/schema.ts` + `drizzle/`): รัน `npm run db:migrate` จาก `hrm-system` โดยตั้ง `DIRECT_DATABASE_URL` ชี้ไปยัง Supabase Direct/Session Pooler (`:5432`)
- Runtime ของ `hrm-system` บน Vercel ตั้ง `DATABASE_URL` ชี้ไปยัง Supabase Transaction Pooler (`:6543`) ซึ่ง `lib/db/connection.ts` ปิด prepared statements (`prepare: false`) และบังคับ TLS (`ssl: "require"`) ให้อัตโนมัติ (ไม่ต้องใช้ `?pgbouncer=true`)
- ทุกตารางใน schema `public` เปิด `ROW LEVEL SECURITY` โดยไม่มี policy สำหรับ `anon`/`authenticated`; `hrm-system` ใช้ direct Postgres connection ส่วน `line-work-tracking` ใช้ `SUPABASE_SECRET_KEY` (`service_role`) ผ่าน `@supabase/server` และเรียก RPC `public.save_line_work_batch` ที่จำกัดสิทธิ์เฉพาะ `service_role`
- Environment Variables แยกตาม Vercel project:
  - **`hrm-system`**: `DATABASE_URL`, `DIRECT_DATABASE_URL` (เฉพาะ release/migrate), `JWT_SECRET`, `SESSION_COOKIE_NAME`, `CHECKER_API_EMAIL`, `CHECKER_API_PASSWORD`, Google Drive / Cloudinary secrets
  - **`line-work-tracking`**: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (จาก Supabase project เดียวกัน), `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`, `CHECKER_EMAIL` (หรือ `CHECKER_EMAIl`), `CHECKER_PASS`
