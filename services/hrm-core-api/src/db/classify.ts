// Copied from lib/db/auto-migrate.ts (Phase 3 P3-01): DB error classification for /api/system/ready.
export type DatabaseFailureReason =
  | "missing_url"
  | "invalid_url"
  | "ipv6_direct_host"
  | "auth_failed"
  | "missing_tables"
  | "unreachable"
  | "migration_failed";

export type DatabaseHealthStatus = {
  ready: boolean;
  migrated: boolean;
  reason?: DatabaseFailureReason;
  message?: string;
  hint?: string;
};

const NETWORK_ERROR_CODES = new Set([
  "ENETUNREACH",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNRESET",
  "CONNECT_TIMEOUT",
]);

export function maskDatabaseUrl(url: string): string {
  return url.replace(/:\/\/([^:@/]+):[^@/]+@/, "://$1:***@");
}

function parseUrlSafely(connectionString: string): URL | null {
  try {
    const parsed = new URL(connectionString);
    if (!parsed.hostname || (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:")) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function collectErrorDetails(
  error: unknown,
  depth = 0,
  codes = new Set<string>(),
  messages: string[] = [],
): { codes: Set<string>; message: string } {
  if (!error || depth > 4) {
    return { codes, message: messages.join(" | ") };
  }
  if (typeof error === "string") {
    messages.push(error);
    return { codes, message: messages.join(" | ") };
  }
  if (typeof error === "object") {
    const record = error as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
      errors?: unknown[];
    };
    if (typeof record.code === "string" && record.code) {
      codes.add(record.code);
    }
    if (typeof record.message === "string" && record.message) {
      messages.push(record.message);
    }
    if (record.cause) {
      collectErrorDetails(record.cause, depth + 1, codes, messages);
    }
    if (Array.isArray(record.errors)) {
      for (const nested of record.errors) {
        collectErrorDetails(nested, depth + 1, codes, messages);
      }
    }
  }
  return { codes, message: messages.join(" | ") };
}

function isSupabaseDirectHost(hostname: string): boolean {
  const lower = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return lower.endsWith(".supabase.co") && !lower.includes(".pooler.");
}

export function classifyDatabaseError(error: unknown, connectionString?: string): DatabaseHealthStatus {
  const trimmedUrl = connectionString?.trim() ?? "";
  const { codes, message } = collectErrorDetails(error);

  if (!trimmedUrl && (message.includes("DATABASE_URL") || codes.size === 0)) {
    return {
      ready: false,
      migrated: false,
      reason: "missing_url",
      message: "ยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูล (DATABASE_URL)",
      hint: "ตั้งค่า DATABASE_URL (Supabase Transaction Pooler พอร์ต 6543) ใน Environment Variables",
    };
  }

  const parsed = trimmedUrl ? parseUrlSafely(trimmedUrl) : null;
  if ((trimmedUrl && !parsed) || codes.has("ERR_INVALID_URL") || /invalid url/i.test(message)) {
    return {
      ready: false,
      migrated: false,
      reason: "invalid_url",
      message: "รูปแบบ Connection String ของฐานข้อมูลไม่ถูกต้อง",
      hint: "ตรวจสอบ URL และเข้ารหัสอักขระพิเศษในรหัสผ่าน (เช่น @, #, ?, /) ด้วย Percent-Encoding",
    };
  }

  const hasNetworkError = [...codes].some((code) => NETWORK_ERROR_CODES.has(code))
    || /ENETUNREACH|EAI_AGAIN|ENOTFOUND|ETIMEDOUT|ECONNREFUSED|CONNECT_TIMEOUT/i.test(message);

  if (parsed && isSupabaseDirectHost(parsed.hostname) && hasNetworkError) {
    return {
      ready: false,
      migrated: false,
      reason: "ipv6_direct_host",
      message: "ไม่สามารถเชื่อมต่อโฮสต์ db.*.supabase.co จากสภาพแวดล้อม IPv4 (เช่น Vercel) ได้",
      hint: "ให้ใช้ Supabase Pooler (aws-0-<region>.pooler.supabase.com) พอร์ต 6543 (?pgbouncer=true) สำหรับ DATABASE_URL และ Session Pooler พอร์ต 5432 สำหรับ DIRECT_DATABASE_URL",
    };
  }

  if (
    codes.has("42704")
    || /unrecognized configuration parameter/i.test(message)
  ) {
    return {
      ready: false,
      migrated: false,
      reason: "invalid_url",
      message: "Connection String มีพารามิเตอร์ที่ไม่รองรับ (เช่น ?pgbouncer=true)",
      hint: "ลบ query parameter เช่น ?pgbouncer=true ออกจาก DATABASE_URL (ระบบปิด prepared statements ให้แล้วอัตโนมัติ)",
    };
  }

  if (
    codes.has("53300")
    || /MaxClientsInSessionMode|too many clients/i.test(message)
  ) {
    return {
      ready: false,
      migrated: false,
      reason: "unreachable",
      message: "จำนวนการเชื่อมต่อฐานข้อมูลเต็ม (Pool / Session Mode Limit)",
      hint: "ให้ใช้ Supabase Transaction Pooler พอร์ต 6543 สำหรับ DATABASE_URL และหลีกเลี่ยงการรัน Auto-Migration ตอน Cold Start บน Serverless",
    };
  }

  if (
    codes.has("28P01")
    || codes.has("28000")
    || /password authentication failed|tenant or user not found|no pg_hba\.conf entry/i.test(message)
  ) {
    return {
      ready: false,
      migrated: false,
      reason: "auth_failed",
      message: "ยืนยันตัวตนกับฐานข้อมูล PostgreSQL / Supabase ไม่สำเร็จ",
      hint: "ตรวจสอบรหัสผ่านฐานข้อมูล และใช้รูปแบบชื่อผู้ใช้ postgres.<project-ref> สำหรับ Supabase Pooler",
    };
  }

  if (codes.has("42P01") || /relation .* does not exist/i.test(message)) {
    return {
      ready: false,
      migrated: false,
      reason: "missing_tables",
      message: "ยังไม่พบตารางในฐานข้อมูล Supabase / PostgreSQL",
      hint: "ระบบจะสร้างตารางอัตโนมัติเมื่อเชื่อมต่อได้ หรือรัน npm run db:migrate ด้วย DIRECT_DATABASE_URL (Session Pooler พอร์ต 5432)",
    };
  }

  if (hasNetworkError) {
    return {
      ready: false,
      migrated: false,
      reason: "unreachable",
      message: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ฐานข้อมูลได้",
      hint: "ตรวจสอบ Host, Port (6543 สำหรับ Runtime / 5432 สำหรับ Migration), SSL และสถานะโปรเจกต์ Supabase",
    };
  }

  return {
    ready: false,
    migrated: false,
    reason: "migration_failed",
    message: "เชื่อมต่อฐานข้อมูลหรือรัน Migration สร้างตารางไม่สำเร็จ",
    hint: "ตรวจสอบ Server Log และยืนยันค่า DATABASE_URL / DIRECT_DATABASE_URL ใน Environment Variables",
  };
}
