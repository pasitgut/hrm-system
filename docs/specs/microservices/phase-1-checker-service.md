# Phase 1 Spec & Plan: แยก `checker-service` (Pilot Microservice)

> **Parent Spec:** [microservices-and-fe-be-separation.md](../microservices-and-fe-be-separation.md)  
> **Stack:** ElysiaJS + Bun Runtime (`bunVersion: "1.x"`)  
> **ระยะเวลาประมาณ:** 2–3 วัน  
> **Deploy Target:** **Vercel Serverless Functions (Region `sin1`, `maxDuration = 60`)** + **Cloudflare Workers KV** *(หรือ Supabase TTL Cache)* — ฟรี 100% ไม่ผูกบัตร และ **ไม่ติด Limit 50 subrequests/req**

---

## 1. เป้าหมาย & ขอบเขต (Scope)

- **เป้าหมาย:** แยกการเชื่อมต่อ `https://checker.thomeinspector.com` ออกจาก HRM Monolith มาเป็น `services/checker-service` เพื่อ:
  1. แก้ไขและ Deploy แยกได้ทันทีเมื่อระบบ Checker ภายนอกเปลี่ยน Login/Endpoint/JSON
  2. แก้ปัญหา `ci_session` และ Cache หายตอน Cold Start
  3. รองรับการดึงข้อมูลช่วงวันที่กว้าง (>50 หน้า) โดยไม่ชน Limit 50 subrequests ของ Cloudflare Workers
- **ไฟล์ต้นทางที่จะย้าย/ปรับ:**
  - ต้นทาง: `lib/work-tracking/checker.ts`, ฟังก์ชัน `groupCheckerWorkTrackingRecords` / `toCheckerWorkTrackingApiRecord` / `calculateDeliveredDate` ใน `app/api/work/_shared.ts`
  - ผู้เรียกใช้ใน HRM: `app/api/work/route.ts`, `app/api/work/sub-status/route.ts`, `lib/integrations/status.ts`

---

## 2. สเปคทางเทคนิค (Technical Specification)

### 2.1 โครงสร้าง `services/checker-service`
```text
services/checker-service/
├── package.json
├── vercel.json                  # { "bunVersion": "1.x", "regions": ["sin1"] }
├── src/
│   ├── index.ts                 # export default app (ElysiaJS — ห้ามเรียก .listen())
│   ├── dev.ts                   # app.listen(4001) สำหรับ Local Dev
│   ├── app.ts                   # createCheckerApp(deps) สำหรับ Test & Runtime
│   ├── checker-client.ts        # createSession, login, fetchPage, toBuddhist, toChristian, Single-flight lock
│   ├── grouping.ts              # groupCheckerByKey, groupCheckerWorkTrackingRecords, calculateDeliveredDate
│   ├── cache.ts                 # CacheStore interface (CloudflareKvStore | MemoryCacheStore) + 7-day window key
│   └── circuit-breaker.ts       # Lightweight breaker (open 30s หลัง fail ต่อเนื่อง 3 ครั้ง)
└── tests/
    └── checker-service.test.ts
```

### 2.2 API Contract (`services/checker-service`)

| Method & Path | Auth | Request | Response |
| :--- | :--- | :--- | :--- |
| `GET /health` | Public / Internal | — | `200`: `{ status: "ok", configured: boolean, sessionActive: boolean, circuitState: "closed"|"open", upstream: "checker.thomeinspector.com" }` |
| `GET /v1/inspections` | `Bearer <INTERNAL_SERVICE_SECRET>` | Query: `start=DD/MM/YYYY`, `end=DD/MM/YYYY`, `grouped=true\|false`, `startPage=0`, `maxPages=50`, `bypassCache=false` | `200`: `{ success: true, cached: boolean, fetchedAt: string, rows: CheckerRow[], grouped?: WorkTrackingApiRecord[], nextPage: number \| null, hasMore: boolean }` |
| `POST /v1/cache/invalidate` | `Bearer <INTERNAL_SERVICE_SECRET>` | Body: `{ start?: string, end?: string, resetSession?: boolean }` | `200`: `{ success: true, cleared: number }` |

### 2.3 Error Codes มาตรฐาน
- `503` `CHECKER_NOT_CONFIGURED`: ยังไม่ได้ตั้ง `CHECKER_API_EMAIL` / `CHECKER_API_PASSWORD`
- `502` `CHECKER_AUTH_FAILED`: Login ไม่ผ่าน (ไม่ได้ HTTP 302/303 หรือไม่ได้ redirect ไป `/home`)
- `502` `CHECKER_UPSTREAM_HTML`: ได้ HTML กลับมาเกิน retry limit (3 ครั้ง)
- `504` `CHECKER_TIMEOUT`: Upstream เกิน `CHECKER_TIMEOUT_MS` (15s)
- `503` `CHECKER_CIRCUIT_OPEN`: Circuit Breaker เปิดชั่วคราว (30s) → ให้ผู้เรียก Fallback แสดงข้อมูล Local DB

### 2.4 กลไกป้องกัน 50 Subrequests (Dual Protection)
1. **ระดับ Runtime:** Deploy บน **Vercel Serverless (`sin1`, Bun Runtime, `maxDuration = 60`)** ซึ่งไม่มี Limit 50 subrequests → ดึง `maxPages=50` (หรือมากกว่า) ได้ในครั้งเดียว
2. **ระดับสถาปัตยกรรม:**
   - **Date-Window Chunking (7 วัน):** หากช่วง `start..end` กว้างเกิน 7 วัน ให้แตกเป็น Window ละ 7 วันแล้วแคชแยกแต่ละ Window ใน KV (TTL 120s) ทำให้ Query ซ้ำหรือขยับวันแทบไม่ต้องยิง Checker ใหม่
   - **Chunked Pagination:** รองรับ `startPage` + `maxPages` และคืน `nextPage` / `hasMore` เพื่อรองรับการย้ายไป Cloudflare Workers (`maxPages=25`) ได้ทันทีในอนาคต

### 2.5 Environment Variables
```env
CHECKER_BASE_URL=https://checker.thomeinspector.com
CHECKER_API_EMAIL=
CHECKER_API_PASSWORD=
CHECKER_CACHE_TTL_MS=120000
CHECKER_TIMEOUT_MS=15000
CHECKER_MAX_PAGES=50
INTERNAL_SERVICE_SECRET=
# Optional: Cloudflare KV REST API (ฟรี ไม่ผูกบัตร) สำหรับ persist ci_session & cache ข้าม cold start
CF_ACCOUNT_ID=
CF_KV_NAMESPACE_ID=
CF_KV_API_TOKEN=
```

---

## 3. รายการ Task ย่อย (Task Breakdown)

- [ ] **`P1-01` Scaffold `services/checker-service`**
  - สร้าง `package.json` (`elysia`, `@hrm/auth`, `@hrm/contracts`, `@hrm/logger`), `tsconfig.json`, `vercel.json` (`bunVersion: "1.x"`, `regions: ["sin1"]`)
  - แยก `src/app.ts`, `src/index.ts` (`export default app`), `src/dev.ts` (`app.listen(4001)`)
- [ ] **`P1-02` ย้าย Core Checker Logic & Grouping**
  - ย้าย `createSession`, `login`, `fetchPage`, `toBuddhist`, `toChristian`, `getAllData` จาก `lib/work-tracking/checker.ts`
  - ย้าย `groupCheckerByKey`, `toCheckerWorkTrackingApiRecord`, `groupCheckerWorkTrackingRecords`, `calculateDeliveredDate` มาไว้ใน `src/grouping.ts`
- [ ] **`P1-03` เพิ่ม Single-Flight Lock, CacheStore และ Circuit Breaker**
  - Single-flight promise lock ป้องกันการยิง `/adminlogin` ซ้ำพร้อมกันเมื่อมีหลาย request เข้ามาตอน session หมดอายุ
  - Implement `MemoryCacheStore` (local dev) + `CloudflareKvStore` (REST API สำหรับ Vercel → CF KV) เก็บทั้ง `ci_session` (TTL 20 นาที) และผล inspections (TTL 2 นาที)
  - Implement Circuit Breaker (fail 3 ครั้งติด → open 30s)
- [ ] **`P1-04` เพิ่ม Date-Window Chunking & Chunked Pagination**
  - รองรับ `startPage`, `maxPages`, คืน `nextPage` / `hasMore`
  - แตกช่วงวันที่ > 7 วันเป็นหน้าต่างย่อย 7 วันเพื่อเพิ่ม Cache Hit Rate
- [ ] **`P1-05` สร้าง Elysia Routes & Validation**
  - `GET /health`
  - `GET /v1/inspections` (ตรวจ query params ด้วย Zod/TypeBox + `elysiaInternalAuthPlugin`)
  - `POST /v1/cache/invalidate`
- [ ] **`P1-06` เชื่อมต่อ HRM เข้ากับ `checker-service`**
  - เพิ่ม `checkerClient` ใน `packages/service-clients/src/checker.ts`
  - ปรับ `app/api/work/route.ts` และ `app/api/work/sub-status/route.ts` ให้เรียก `checkerClient.getInspections(...)` เมื่อตั้งค่า `CHECKER_SERVICE_URL` (และ Degrade Gracefully คืน Local DB + `warning` เมื่อ `checker-service` ตอบ 502/503/504)
  - ปรับ `lib/integrations/status.ts` ให้เช็ค `checkerClient.getHealth()` (cache 15s)
- [ ] **`P1-07` เขียน Tests ครบทุก Scenario**
  - Unit/Integration tests (Mock `fetch`): login success, HTML retry & re-login, Buddhist date conversion, >50 pages pagination, single-flight concurrency, cache hit/invalidate, circuit breaker open/half-open, 503 unconfigured, 401 invalid internal secret
- [ ] **`P1-08` Deploy & Production Smoke Test**
  - สร้าง Vercel Project ใหม่ชี้ Root Directory = `services/checker-service` (Region `sin1`, Bun Runtime)
  - สร้าง Cloudflare KV Namespace (ฟรี) และใส่ env vars
  - ตั้ง `CHECKER_SERVICE_URL` + `INTERNAL_SERVICE_SECRET` ใน HRM App แล้วทดสอบหน้า `/work-tracking` (โหลดรายการ + อัปเดตสถานะย่อย)

---

## 4. Verification & Definition of Done (DoD)

- [ ] `bun test` ใน `services/checker-service` ผ่าน 100% รวมถึงเคส >50 หน้า
- [ ] หน้า `/work-tracking` แสดงข้อมูลและอัปเดตสถานะย่อยได้เหมือนเดิม 100%
- [ ] เมื่อปิด `checker-service` หรือจำลอง Upstream ล่ม หน้า `/work-tracking` ยังเปิดได้และแสดงข้อมูล Local DB พร้อมข้อความแจ้งเตือน
- [ ] แก้โค้ดใน `services/checker-service` แล้ว Deploy เฉพาะโปรเจกต์นี้ได้โดยไม่ Trigger build ของ HRM App

---

## 5. Rollback Plan

- ลบหรือเว้นว่าง `CHECKER_SERVICE_URL` ใน HRM App เพื่อ Fallback กลับไปใช้ `lib/work-tracking/checker.ts` เดิมได้ทันที (คงไฟล์เดิมไว้จนกว่าจะใช้งาน `checker-service` บน Production ครบ 1 สัปดาห์แล้วค่อยลบ)
