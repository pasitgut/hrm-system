# Production Audit — HRM System (2026-12-13)

> **ขอบเขต:** ฟังก์ชันการใช้งานจริง, คุณภาพโค้ด, คุณภาพโครงสร้าง, ความปลอดภัย, และการ deploy จริง
> **เงื่อนไขบังคับ:** quota ฟรีแบบไม่ผูกบัตรเครดิต 100% (Vercel Hobby + Supabase Free + Cloudflare Workers Free + Cloudinary Free + Google Workspace ฟรีเดิม)
> **วิธีตรวจ:** รันจริงทุกข้อ (typecheck, unit/integration tests, `next build` ไม่ตั้ง `DATABASE_URL`, smoke test services แบบ listen mode, `bun audit`, scan env/secret/SQL) + เทียบ limit ปัจจุบันจากเอกสารทางการของแต่ละแพลตฟอร์ม ณ วันที่ตรวจ

---

## 0. คำตัดสิน (Verdict)

**GO แบบมีเงื่อนไข (Conditional GO)** — โค้ดพร้อมขึ้น production บน quota ฟรี **หลังผ่าน Must-Fix ในข้อ 7 ทุกข้อ** โดยเฉพาะ 3 ข้อแรกที่เป็น blocker จริง:

1. ตั้ง `ADMIN_PASSWORD` ให้แข็งแรง (ค่า default ในโค้ดคือ `"admin"`)
2. รัน DB integration test suite บนเครื่องที่มี test DB จริง 1 รอบ (audit นี้รันให้ไม่ได้เพราะ environment ไม่มี Docker/Postgres)
3. ตั้ง backup routine เอง (Supabase Free ไม่มี automatic backup)

ข้อดีสำคัญที่พิสูจน์แล้ววันนี้: ระบบ **build ผ่านโดยไม่มี `DATABASE_URL`**, ไมโครเซอร์วิสทั้ง 6 ตัว + gateway รันแบบ listen-mode ได้จริง, โหมด monolith เดิมยังใช้ได้ครบเป็น rollback เส้นทางเดียวที่ปลอดภัย และระหว่าง audit ได้ปิดช่องโหว่ critical ของ Next.js (RCE) ไปแล้ว (ดูข้อ 3.1)

---

## 1. ฟังก์ชันการใช้งานจริง (Functional Audit)

| รายการตรวจ | ผล |
| :--- | :--- |
| `bun run test:packages` (packages + gateway + 6 services) | ✅ **64 tests ผ่าน** |
| Vitest ฝั่งเว็บ (virtual subset: proxy, session, password, page-access, integrations, meeting report/domain/feedback-*, line messages/calendar) | ✅ **44 tests ผ่าน** |
| Vitest แบบแตะ DB จริง (`lib/auth/dal.test.ts`, `lib/line/notifications.test.ts`, route tests ฯลฯ) | ⚠️ **รันไม่ได้ใน environment นี้** — ไม่มี Docker และไม่มี `TEST_DATABASE_URL` (`DATABASE_URL is not set` ใน `resetDb`) ไม่ใช่ regression แต่ต้องรันบนเครื่องทีมก่อน cutover |
| `next build` โดย unset `DATABASE_URL` | ✅ ผ่าน (lazy DB init ทำงานตามออกแบบ) |
| Smoke test ทุก service (listen mode จริง) | ✅ `/health` ผ่าน, auth guard ตอบถูก (401/404/503 ตามกรณี), logger ไม่ crash |
| หน้าเว็บ/UI | 25 หน้าเดิมคง URL ครบ, ไม่มีการเปลี่ยน UI ในงานแยกส่วนนี้ |
| API surface | monolith 68 route handlers + `/api/auth/*` ใหม่ + core-api native (auth/system/internal incl. LINE/Leave) + meeting/line handlers ใน service ของตัวเอง |

**ช่องว่างฟังก์ชันที่เหลือ (ไม่ใช่บั๊ก แต่ต้องรู้ก่อน cutover):**
- หน้าเว็บยังเป็น monolith ที่ root (`apps/web` ยังไม่ถูกย้ายกายภาพ — P3-07) โหมด production ปัจจุบันจึงขับเคลื่อนด้วย **Vercel project เดียวที่ root + Gateway นำหน้า** ได้เลยโดยไม่ต้องรอย้าย
- ฟีเจอร์ที่พึ่งไฟล์ใหญ่เกินขีดจำกัดแพลตฟอร์ม (ดูข้อ 5.2): อัปโหลดสลิปเงินเดือนไฟล์เดี่ยว > 4.5 MB, รูป feedback หลายไฟล์รวม > 4.5 MB, นำเข้า Google Sheets > 4.5 MB จะโดน Vercel กันที่ platform ก่อนถึงโค้ดเรา

## 2. คุณภาพโค้ด (Code Quality)

**จุดแข็ง**
- TypeScript เข้มงวด (`strict`) ทุกโปรเจกต์ ยกเว้น `line-bot-service` ที่ปิดเฉพาะ `noImplicitAny` เพราะโมดูล `messages.ts` เดิมเป็น JS-style ไม่ typed (หนี้เทคนิคที่รู้ตัวและจำกัดวง)
- `bun run typecheck` + `typecheck:packages` ผ่าน 100% ในวัน audit — รวมถึงโค้ดที่คัดลอกจาก Phase 1–5
- ไม่มี `TODO/FIXME/HACK` ค้างในซอร์ส, ไม่มี hardcoded secret, ไม่มี `NEXT_PUBLIC_` ที่พ่วง secret, ไม่มี `dangerouslySetInnerHTML`
- Raw SQL ทุกจุดใช้ parameter binding (meeting executor, admin endpoints ใช้ allowlist ของตาราง/คอลัมน์เท่านั้น)
- โครงสร้าง monorepo เป็นระเบียบ: `packages/` (contracts/auth/logger/service-clients แชร์ทุก service), `services/` แยกขาด, `infra/gateway` ไม่มี dependency หนัก

**หนี้เทคนิค (ต้องบริหาร ไม่ใช่ blocker)**
- **โค้ดซ้ำโดยออกแบบ (strangler):** schema มี 3 ชุดสำเนา (วันนี้ diff เป็นศูนย์ — ตรงกันเป๊ะ), meeting handlers มี 2 ชุด (monolith + meeting-service), leave commands มี 3 ชุด (monolith/core-api/line-bot), LINE outbox logic มี 2 ชุด — หลัง cutover สำเร็จต้องลบฝั่ง fallback ทิ้งตามแผน ไม่งั้น drift แน่นอน และควรเพิ่ม **schema-sync test** กันลืม (ปัจจุบันไม่มีกลไกตรวจ)
- ไฟล์ใหญ่สุดเสี่ยงบำรุง: `lib/admin-data/service.ts` (2,040), `lib/migration/appsheet.ts` (1,921), meeting app-route (1,193/1,200 ทั้งสองสำเนา)
- **ไม่มี lint และไม่มี CI** (ไม่มี `.github/`) — คุณภาพพึ่งวินัยผู้พัฒนาเท่านั้น แนะนำ GitHub Actions รัน `typecheck:packages` + `test:packages` ทุก push (ฟรีสำหรับ repo ส่วนตัวมีโควตา minutes)
- ระหว่าง audit ลบ dead dependencies ออกแล้ว: `jspdf`, `html2canvas` (0 การใช้งานในซอร์ส)

## 3. ความปลอดภัย (Security Audit)

### 3.1 ช่องโหว่ที่ปิดไปแล้วระหว่าง audit (สำคัญ)
- `next@16.3.5` มี advisory ระดับ **critical RCE** (image optimization + `use cache`) → อัปเกรดเป็น **16.5.1** (พร้อม react 19.3.1) แล้ว build/test ผ่าน
- `bun audit` ลดจาก **46 vulnerabilities (3 critical)** เหลือ **11 (1 high, 9 moderate, 1 low)** — ที่เหลือเป็น dev-tooling (`vite`/`launch-editor` บน Windows, `vitest`, `glob`, `source-map-js`) เป็นหลัก
- อัปเดต `zod` → 4.6.7 (อุด memory exhaustion), `undici` → 8.14.1 (RCE-adjacent network issues), และ pin `unzipper ^0.12.5` ผ่าน `overrides` ใน root/document-export/meeting-service (อุด Zip Slip ในตัวแตกไฟล์ของ exceljs ที่ parse ไฟล์ผู้ใช้อัปโหลด) + ยืนยัน salary-slip parser tests ยังผ่าน

### 3.2 Checklist ความปลอดภัยก่อน prod
- [ ] **BLOCKER: ตั้ง `ADMIN_PASSWORD` ให้แข็งแรงทุก environment** — ถ้าไม่ตั้ง ระบบใช้ built-in admin `admin`/`admin` ตามค่า default ใน `lib/auth/admin.ts` (พฤติกรรม fail-open โดยออกแบบสำหรับ setup วันแรกเท่านั้น)
- [ ] ตั้ง `JWT_SECRET` แบบสุ่มยาว (`openssl rand -base64 32`) — ไม่ตั้งจะ login ไม่ได้ (fail-closed ถูกต้องแล้ว) และ `JWT_SECRET` ยังใช้ร่วมเป็น fallback ของ upload token
- [ ] ตั้ง `INTERNAL_SERVICE_SECRET` เดียวกันทุก service + Gateway เก็บใน Worker secrets — `/internal/*` และ `/v1/*` ถูกบล็อกที่ Gateway แล้ว (มี tests ยืนยัน) แต่ URL `*.vercel.app` ของแต่ละ service เข้าตรงได้ ใครรู้ URL ก็ยิงได้ จึงพึ่ง bearer นี้เป็นหลัก
- [ ] RLS บน Supabase: `docs/DEPLOYMENT.md` ระบุว่าเปิดครบทุกตาราง `public` — **ตรวจซ้ำใน Dashboard จริง** (audit จากโค้ดอย่างเดียวพิสูจน์ไม่ได้)
- [ ] เพิ่ม rate-limit ที่ Cloudflare Worker (ruleset ฟรี) คุม `POST /api/auth/login` — ปัจจุบันไม่มี rate limit ในโค้ด เหมาะสมกับ internal 10–20 คน แต่ domain ที่ public จะโดน brute-force ได้ถ้าไม่มีด่านหน้า
- จุดที่ทำถูกแล้ว: cookie `HttpOnly; SameSite=Lax; Secure(prod)`, session อ่าน role/permissions จาก DB ทุก request (revoke มีผลทันที), LINE webhook ตรวจ HMAC แบบ timing-safe, retry endpoint ตรวจ bearer แบบ timing-safe, admin proxy ผ่าน `requireAdminDataApiUser` ก่อนเสมอ

## 4. โครงสร้างระบบ (Architecture Audit)

```
Browser ──► Cloudflare Gateway (Worker + Cron) ──┬─► Web (root Next.js project) ── env-gated ──► services (เมื่อตั้ง URL)
                                                 ├─► hrm-core-api (4000)   auth/system/internal/LINE/Leave + legacy adapter
                                                 ├─► checker-service (4001) / media-storage (4002) / document-export (4003)
                                                 ├─► meeting-service (4004) / line-bot-service (4005)
Supabase (1 โปรเจกต์ฟรี, logical separation) ◄── ทุก service (pooler เดียวกันตอนนี้)
```

- **Strangler สมบูรณ์แบบ rollback ได้:** ไม่ตั้ง env URL = monolith ทำงานเดี่ยวครบทุกฟีเจอร์ (พิสูจน์โดย fallback tests/build) ตั้ง URL ทีละ service = สลับทีละส่วนได้โดยไม่ rebuild ส่วนอื่น
- **ความเสี่ยงโครงสร้างหลัก:** (1) สอง implementation ของโดเมนเดียวกันอยู่ร่วมกัน — ต้องมีวันลบฝั่งเก่าหลัง cutover เสถียร ไม่งั้นบั๊กแก้ฝั่งเดียวแล้วอีกฝั่งยังพังตอน rollback; (2) `apps/web` ยังไม่แยกกายภาพ — production ใช้ root project เป็นทั้ง web และ fallback API ซึ่งทำงานได้แต่ยังไม่บรรลุเป้าหมาย "แก้ UI ไม่ต้อง build backend" เต็มรูปแบบ; (3) `docker-compose.yml` มีแค่ postgres + monolith — local dev แบบ split ต้องรัน 6 services มือเอง (ไม่มีสคริปต์รวม)
- Branch ทั้ง 7 commits ของ Phase 0–5 อยู่บน stack `feat/microservices-phase-*` **ยังไม่ merge/push ขึ้น remote** (`main` ตามหลัง 7 commits, ไม่มี commit ค้างฝั่ง main) — merge แบบ fast-forward ได้ทันที

## 5. การ Deploy จริง + Quota ฟรีแบบไม่ผูกบัตร

### 5.1 Quota รายแพลตฟอร์ม (ข้อมูล ณ วันที่ตรวจ จากเอกสารทางการ)

| แพลตฟอร์ม | แผนฟรีที่ต้องใช้ | Limit สำคัญ | สถานะระบบนี้ |
| :--- | :--- | :--- | :--- |
| **Vercel Hobby** | $0 ไม่ผูกบัตร | 200 projects; Function duration สูงสุด 300s (Fluid), RAM 2GB; deploy 100 ครั้ง/วัน; cron ต่อโปรเจกต์ 100 (เราใช้ Cloudflare Cron แทน); **runtime logs เก็บเพียง 1 ชั่วโมง**; request body ต่อ function **4.5 MB** | ต้องสร้าง **7 projects** (web + 6 services) — ต่ำกว่าลิมิต 200 มาก; งานยาวสุดคือ LINE retry (deadline ในโค้ด 45s) และ checker fetch อยู่ใต้ 300s สบาย |
| **Supabase Free** | $0 ไม่ผูกบัตร | DB **500 MB**/โปรเจกต์; egress **5 GB** (+ cached 5 GB); **pause หลังว่าง 1 สัปดาห์**; สูงสุด **2 active projects**; **ไม่มี automatic backup**; log retention 1 วัน | ใช้ 1 โปรเจกต์ร่วมแบบ logical separation = พอดี; 7 services แชร์ pooler (200 direct conns บน micro, แต่ละตัว max 2) สบาย; daily ping ผ่าน Cron กัน pause แล้ว; **ต้องทำ pg_dump เอง** |
| **Cloudflare Workers Free** | $0 ไม่ผูกบัตร | **100,000 requests/วัน**, Cron triggers รวมอยู่, KV 100k reads/วัน (ถ้าใช้) | Gateway รับทุก request ของ 10–20 คน ≈ ไม่กี่พัน/วัน **ผ่านสบาย**; Cron 5 นาที = 288 ยิง/วัน |
| **Cloudinary Free** | $0 ไม่ผูกบัตร | **25 credits/เดือน** (1 credit ≈ 1 GB storage หรือ 1 GB bandwidth หรือ 1,000 transformations) | รูปบุคลากร/ทรัพย์สิน/ลายเซ็น/feedback ระดับ internal **พอ แต่ต้องจับตา** — credits แชร์ทุกการใช้งาน ห้ามเปิด transformed bandwidth ฟุ่มเฟือย |
| **Google Drive** | บัญชีฟรีเดิม 15 GB | เอกสารพนักงานสูงสุด 50 MB/ไฟล์ตามโค้ด | พอสำหรับทีมนี้; refresh token ต้อง Publish app ออกจาก Testing (อยู่ใน DEPLOYMENT.md แล้ว) |
| **LINE OA** | แผนฟรีของ LINE | โควต้า push messages ต่อเดือนจำกัดตามแผน | ⚠️ **ต้องเช็กโควต้าปัจจุบันใน LINE Console** — push ไป approvers ทุกใบลาสะสมเร็ว; reply messages ไม่นับแบบเดียวกัน |
| **GitHub** | ฟรี | Actions minutes สำหรับ private repo | ถ้าเพิ่ม CI ให้ใช้แบบประหยัด (เฉพาะ typecheck + package tests) |

**สรุป quota:**  architecture นี้อยู่ใต้ quota ฟรีทุกชั้นแบบมีระยะห่างพอสมควร ยกเว้น 3 จุดเปราะบาง — (1) Supabase 500 MB + egress 5 GB ถ้าข้อมูลโต (มี cleanup jobs ลบ row เก่า 7 วันแล้ว), (2) Cloudinary 25 credits, (3) Vercel fair-use/GB-hours ของ Hobby (แต่ละโปรเจกต์มี allotment รายเดือน ดู dashboard หลัง deploy จริงสักสัปดาห์แรกแล้วเทียบ)

### 5.2 ขีดจำกัดที่ต้องยอมรับหรือเลี่ยงก่อน cutover
- **Request body 4.5 MB ของ Vercel:** ค่าคงที่ `VERCEL_SAFE_UPLOAD_BYTES`/`MAX_SINGLE_WORKBOOK_BYTES` ใน `lib/salary-slips/stateless.ts` มีอยู่แต่**ไม่ถูกใช้จริง** — parse สลิปยอมรับไฟล์ 10 MB/รวม 25 MB, รูป feedback สูงสุด 5 ไฟล์×5 MB, นำเข้า Sheets 25 MB บนเส้นทางที่วิ่งผ่าน Vercel จะโดน 413 ที่ platform ก่อนถึงโค้ด ทางออก: ยอมรับข้อจำกัดนี้เป็นเอกสาร (ไฟล์เกินต้องบีบอัด/แยกไฟล์) หรือย้าย endpoint หนักเหล่านั้นไปรันบน Docker host เดิม — **ห้ามปล่อยเป็น surprise หลัง go-live**
- **Runtime logs Hobby เก็บ 1 ชั่วโมง:** incident กลางคืนจะไล่ย้อนไม่ได้ — เก็บ structured JSON logs ไว้ใน DB/ไฟล์สำรอง หรือใช้ error tracker ฟรีถ้าจำเป็น
- **Supabase pause:** Cron daily ping มีแล้ว แต่ถ้า Gateway ยังไม่ deploy, โปรเจกต์จะ pause ใน 7 วันที่ไม่มี activity — ใครล็อกอินครั้งแรกหลัง pause จะเจอ cold-start ฟื้นโปรเจกต์ (ปกติหลักนาที)

### 5.3 Env matrix ที่ต้องตั้งต่อโปรเจกต์ (สกัดจากโค้ดจริง)
- **web (root):** `DATABASE_URL`, `DIRECT_DATABASE_URL`, `JWT_SECRET`, `ADMIN_*`, `CHECKER_SERVICE_URL`, `STORAGE_SERVICE_URL`, `EXPORT_SERVICE_URL`, `CORE_API_URL`/`GATEWAY_INTERNAL_URL`, `LINE_BOT_SERVICE_URL`, `INTERNAL_SERVICE_SECRET`, LINE/Google/Cloudinary creds (เฉพาะเมื่อไม่แยก service นั้น)
- **hrm-core-api:** `DATABASE_URL`, `JWT_SECRET`, `SESSION_COOKIE_NAME`, `ADMIN_*`, `INTERNAL_SERVICE_SECRET`, `CHECKER_SERVICE_URL`, `STORAGE_SERVICE_URL`, `LINE_BOT_SERVICE_URL`
- **checker-service:** `CHECKER_API_EMAIL/PASSWORD`, `INTERNAL_SERVICE_SECRET`, ทางเลือก `CF_ACCOUNT_ID`/`CF_KV_API_TOKEN`/`CF_KV_NAMESPACE_ID` (ไม่ตั้ง = cache ใน memory — หมายความว่า session checker หายทุก cold start และ login ซ้ำบ่อย ควรตั้ง KV)
- **media-storage:** Cloudinary + Google Drive creds, `JWT_SECRET`/`UPLOAD_TOKEN_SECRET`, `INTERNAL_SERVICE_SECRET`
- **document-export:** แทบไม่มี env (stateless 100%) — ง่ายสุด
- **meeting-service:** `MEETING_DATABASE_URL` (หรือ `DATABASE_URL`), `HRM_CORE_API_URL`, `MEDIA_STORAGE_SERVICE_URL`, `EXPORT_SERVICE_URL`, `APP_BASE_URL`, `JWT_SECRET`, `INTERNAL_SERVICE_SECRET`
- **line-bot-service:** `LINE_DATABASE_URL` (หรือ `DATABASE_URL`), `LINE_BOT_ENABLED=true`, `LINE_CHANNEL_SECRET/ACCESS_TOKEN`, `LINE_INTEGRATION_SECRET`, Google service account + Calendar, `HRM_CORE_API_URL`, `INTERNAL_SERVICE_SECRET`
- **Cloudflare Gateway (secrets):** `WEB_ORIGIN`, `CORE_API_ORIGIN`, `CHECKER_ORIGIN`, `STORAGE_ORIGIN`, `EXPORT_ORIGIN`, `MEETING_ORIGIN`, `LINE_BOT_ORIGIN`, `LINE_INTEGRATION_SECRET`

## 6. สิ่งที่ทำระหว่าง audit นี้ (นอกเหนือจากรายงาน)

- อัปเกรด `next 16.3.5 → 16.5.1`, `react/react-dom 19.3.0 → 19.3.1` (ปิด critical RCE advisories), `zod → 4.6.7`, `undici → 8.14.1`, `source-map-js` patch
- Pin `unzipper ^0.12.5` ผ่าน `overrides` 3 โปรเจกต์ (root/document-export/meeting) — salary-slip parser + export render tests ยังผ่าน
- ลบ dead dependencies `jspdf`, `html2canvas`
- ผลรวม: `bun audit` **46 vulns (3 critical) → 11 vulns (สูงเหลือ 1 รายการที่เป็น dev-tool บน Windows เท่านั้น)**, build + typecheck + 64 package tests ผ่านหลังอัปเกรดทุกอย่าง

## 7. Must-Fix ก่อน Go-Live (เรียงตามลำดับ)

1. [ ] ตั้ง `ADMIN_PASSWORD` + `JWT_SECRET` + `INTERNAL_SERVICE_SECRET` ให้แข็งแรงทุกโปรเจกต์ (และเปลี่ยนทันทีถ้าเคยใช้ค่า default)
2. [ ] รัน migration `0038_line_bot_command_keys.sql` ขึ้น Supabase จริง (ผ่าน `db:migrate` ด้วย Session Pooler) แล้วตรวจว่า auto-migrate บน monolith ไม่ชนกับ migration ของ service
3. [ ] รัน DB integration test suite บนเครื่องที่มี Postgres (docker-compose มี `postgres` ให้ — `docker compose up -d postgres` แล้วตั้ง `TEST_DATABASE_URL`) ให้เขียว 100% โดยเฉพาะ `dal`, `notifications`, meeting routes, admin-data
4. [ ] ตั้ง backup routine: รัน `pg_dump` ไปเก็บบน object storage ฟรี/Drive ตามรอบที่กำหนด (Supabase Free ไม่มี backup ให้) และทดสอบ restore 1 ครั้ง
5. [ ] สร้าง Vercel projects ทั้ง 7 + Gateway (Wrangler) พร้อม secrets ตาม env matrix ข้อ 5.3, ตั้ง `LINE_BOT_ENABLED=false` ไว้ก่อนเปิด LINE จริง
6. [ ] ตัดสินเรื่อง body-size 4.5 MB (ข้อ 5.2) เป็นลายลักษณ์อักษรในทีม: ยอมรับข้อจำกัด / บีบอัดฝั่ง client / ย้าย endpoint หนักไป Docker — อย่าปล่อยค้าง
7. [ ] เช็กโควต้า LINE push ปัจจุบันใน Console แล้วประเมินจำนวน push/เดือนจากจำนวนใบลา จริง (approvers ต่อใบ) ก่อนเปิด `LINE_BOT_ENABLED=true`
8. [ ] ทดสอบ E2E ตาม `docs/runbooks/line-cutover.md` และ smoke ครบ 3 บทบาท (`employee`, `hr`, `executive`) + built-in admin หลังสลับ Gateway ทีละ service
9. [ ] Merge/push branch stack ขึ้น remote และตั้ง CI ขั้นต่ำ (typecheck + test:packages)

## 8. Accepted Risks (ยอมรับได้ภายใต้เงื่อนไขทีม 10–20 คน + ฟรี)

- Logs บน Vercel Hobby อยู่ได้ 1 ชั่วโมง — ชดเชยด้วย structured JSON log + การแจ้งเตือนจาก Cron/ready endpoint
- Cold start ทุก service แยกกัน — ผู้ใช้ internal รับได้, checker มี single-flight login กันยิงซ้ำ
- โค้ดซ้ำช่วง strangler — มีวันลบ fallback หลัง cutover เสถียร (จดเป็นงานต่อเนื่อง ไม่ใช่ blocker)
- ไม่มี rate-limit ในโค้ด — ชดเชยด้วย Cloudflare rate-limit rule (ข้อ 3.2) ภายใน 5 นาทีที่ตั้งค่า Gateway

---

## Addendum (2026-12-13, หลัง audit): เปลี่ยนเป็น Serverless-Only ตามคำสั่งทีม

- ลบ Docker ออกจาก production ทั้งหมด: `Dockerfile.vercel`, `.dockerignore`, `docker-compose.yml`, `docker/init-multiple-dbs.sh` (frontend กลับไปเป็น Next.js native บน Vercel ตามเดิม) — สาเหตุที่แก้: container เดิมปลุกช้า/cold start เปิดหน้าเว็บช้า
- ทุก service ตั้ง `functions.maxDuration: 60` ใน `vercel.json` ของตัวเอง (Hobby ปัจจุบันรองรับสูงสุด 300s อยู่แล้ว)
- ปิดช่อง body-size 4.5 MB ที่ audit ข้อ 5.2 ชี้ไว้: สลิปเงินเดือนจำกัดเซิร์ฟเวอร์ 4 MB/ครั้ง (UI แบ่ง batch 3.5 MB อยู่แล้ว), นำเข้า Sheets จำกัด 4 MB พร้อมข้อความชี้แจง, รูป feedback บีบอัดฝั่ง client เหลือไฟล์ละ ≤800 KB ก่อนอัปโหลด
- ตัด `playwright-core` ที่ค้างใน `serverExternalPackages`
- Local dev/test DB: ใช้ Supabase test project แยกต่างหาก (project ที่ 2 ของฟรีโควตา) ตั้ง `TEST_DATABASE_URL` — ไม่ใช้ Docker ในเครื่องแล้ว; DB integration tests ยังต้องรันบนเครื่องที่มี test DB จริงก่อน cutover (ข้อ 7.3 เดิมยังอยู่)
- ข้อแก้เพิ่มเติมหลัง role-play audit: `proxy.ts` ต้องยกเว้น `/api/auth/login|logout` สำหรับผู้ใช้ที่ยังไม่ล็อกอิน (เดิม redirect 307 ทุกคำขอที่ไม่มีเซสชัน ทำให้ล็อกอินในโหมด standalone monolith ไม่สำเร็จเลย — โหมดแยก service ข้าม proxy นี้จึงไม่เจอ) แก้แล้ว + มีเทสต์กัน regression และคืน `jspdf`/`html2canvas` ที่ถอดผิดออกไปในรอบก่อน (ใช้แบบ dynamic import ใน `agreementPrint.js` — ตรวจพบตอน production build)
