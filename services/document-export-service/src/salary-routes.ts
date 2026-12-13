// Public salary-slip routes (Phase 2 gap closed in the direct-upload step):
// POST /api/salary-slips/upload-url, /parse, /export — same contracts as the
// monolith routes (app/api/salary-slips/*), implemented on @hrm/salary-domain.
// Auth: JWT cookie + fresh permissions via hrm-core-api introspect (the
// monolith enforces the same rules through requireApiPermission against DB).
// Parse accepts EITHER multipart files (<=4 MB platform-safe, legacy/UI
// fallback) OR JSON {files:[{path,name}]} referencing objects the browser
// uploaded directly to storage via a signed URL — the latter has no
// serverless body-size ceiling.
import { Elysia } from "elysia";
import { z } from "zod";
import { extractCookieValue, hasPermission } from "@hrm/auth";
import { createCoreApiClient, ServiceClientError } from "@hrm/service-clients";
import {
  createSignedUpload,
  deleteStorageObject,
  downloadStorageObject,
  isStorageDirectConfigured,
  storageObjectPath,
  type StorageDirectConfig,
} from "@hrm/storage-direct";
import {
  buildStatelessExportSlips,
  createExcel,
  createPdf,
  MAX_TOTAL_BYTES,
  MAX_UPLOAD_FILES,
  parseSalaryWorkbookBatch,
  parseUploadedSalaryWorkbooks,
  SlipError,
  validateCombinedSalaryRows,
  type ImportRow,
} from "@hrm/salary-domain";
import { ASSETS_DIR, configurePdfMake, createPdfMakeBuffer } from "./pdfmake";

export type SalaryRoutesOptions = {
  coreApiUrl?: () => string | undefined;
  internalSecret?: () => string | undefined;
  jwtSecret?: () => string | undefined;
  storageDirect?: StorageDirectConfig;
  cookieName?: string;
};

class SalaryHttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

const optionalInt = (min: number, max: number) =>
  z.preprocess(
    (value) => (value === null || value === undefined || value === "" ? undefined : Number(value)),
    z.number().int().min(min).max(max).optional(),
  );

const slipDataSchema = z.object({
  code: z.string(), name: z.string(), department: z.string(),
  year: z.number().int().min(1900).max(2200), month: z.number().int().min(1).max(12),
  bank: z.string(), bankAccount: z.string(),
  incomes: z.record(z.string(), z.number()), deductions: z.record(z.string(), z.number()),
  incomeTotal: z.number(), deductionTotal: z.number(), netPay: z.number(),
});

const importRowSchema = z.object({
  key: z.string(), file: z.string(), sheet: z.string(), row: z.number().int(),
  data: slipDataSchema.nullable(), errors: z.array(z.string()), warnings: z.array(z.string()),
});

const exportJsonSchema = z.object({
  format: z.enum(["pdf", "xlsx"]),
  year: z.number().int().min(1900).max(2200).optional(),
  month: z.number().int().min(1).max(12).optional(),
  acknowledgeMissing: z.boolean().default(false),
  rows: z.array(importRowSchema).min(1).max(10_000),
});

const storedFileSchema = z.object({
  path: z.string().min(1).max(500),
  name: z.string().min(1).max(255),
});

const exportFormSchema = z.object({
  format: z.enum(["pdf", "xlsx"]),
  year: optionalInt(1900, 2200),
  month: optionalInt(1, 12),
  acknowledgeMissing: z.preprocess(
    (value) => value === true || value === "true" || value === "1",
    z.boolean(),
  ),
});

type SalaryUser = { sub: string; permissions: string[] };

export function registerSalaryRoutes(app: Elysia, options: SalaryRoutesOptions = {}) {
  const getCoreApiUrl = options.coreApiUrl ?? (() => process.env.HRM_CORE_API_URL?.trim() || undefined);
  const getInternalSecret = options.internalSecret ?? (() => process.env.INTERNAL_SERVICE_SECRET?.trim() || undefined);
  const cookieName = options.cookieName ?? process.env.SESSION_COOKIE_NAME?.trim() ?? "hrm_session";
  const storageConfig = options.storageDirect ?? {};

  async function requireSalaryUser(request: Request): Promise<SalaryUser> {
    const coreApiUrl = getCoreApiUrl();
    if (!coreApiUrl) {
      throw new SalaryHttpError(503, "ยังไม่ได้ตั้งค่า HRM_CORE_API_URL สำหรับตรวจสิทธิ์สลิปเงินเดือน", "CORE_API_UNCONFIGURED");
    }
    const token = extractCookieValue(request.headers.get("cookie"), cookieName);
    if (!token) throw new SalaryHttpError(401, "Unauthorized");
    const client = createCoreApiClient({ baseUrl: coreApiUrl, internalSecret: getInternalSecret() });
    let result: Awaited<ReturnType<typeof client.introspectAuth>>;
    try {
      result = await client.introspectAuth(token);
    } catch (error) {
      if (error instanceof ServiceClientError && error.status === 503) {
        throw new SalaryHttpError(503, "บริการตรวจสิทธิ์ยังไม่พร้อมใช้งาน", "CORE_API_UNCONFIGURED");
      }
      throw new SalaryHttpError(401, "Unauthorized");
    }
    if (!result.active || !result.user) throw new SalaryHttpError(401, "Unauthorized");
    if (result.user.mustChangePassword) throw new SalaryHttpError(403, "Password change required");
    const user = { sub: result.user.sub, permissions: result.user.permissions ?? [] };
    if (!hasPermission(user.permissions, "salary_slips.view") || !hasPermission(user.permissions, "salary_slips.export")) {
      throw new SalaryHttpError(403, "Forbidden");
    }
    return user;
  }

  function fail(error: unknown, set: { status?: unknown }): { error: string } {
    if (error instanceof SalaryHttpError) {
      (set as { status: number }).status = error.status;
      return { error: error.message };
    }
    if (error instanceof SlipError) {
      (set as { status: number }).status = error.status;
      return { error: error.message };
    }
    if (error instanceof z.ZodError) {
      set.status = 400;
      return { error: error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
    }
    console.error("[document-export-service] salary route failed:", error instanceof Error ? error.message : String(error));
    (set as { status: number }).status = 500;
    return { error: "Internal Server Error" };
  }

  async function downloadStoredFiles(
    files: { path: string; name: string }[],
  ): Promise<{ name: string; buffer: Buffer }[]> {
    if (!isStorageDirectConfigured(storageConfig)) {
      throw new SalaryHttpError(503, "ยังไม่ได้ตั้งค่า Direct Upload Storage", "STORAGE_DIRECT_UNCONFIGURED");
    }
    if (!files.length || files.length > MAX_UPLOAD_FILES) {
      throw new SlipError(`เลือกไฟล์ Excel 1–${MAX_UPLOAD_FILES} ไฟล์`);
    }
    const downloaded: { name: string; buffer: Buffer }[] = [];
    for (const file of files) {
      if (!/\.xlsx$/i.test(file.name)) throw new SlipError("รองรับเฉพาะไฟล์ .xlsx เท่านั้น", 400);
      downloaded.push({ name: file.name, buffer: await downloadStorageObject(file.path, storageConfig) });
    }
    return downloaded;
  }

  async function cleanupStoredFiles(files: { path: string }[]): Promise<void> {
    await Promise.all(files.map((file) => deleteStorageObject(file.path, storageConfig).catch(() => undefined)));
  }

  const salaryDeps = { assetsDir: ASSETS_DIR, createPdfMakeBuffer };

  app.group("/api/salary-slips", (group) =>
    group
      .post("/upload-url", async ({ request, body, set }) => {
        try {
          const user = await requireSalaryUser(request);
          if (!isStorageDirectConfigured(storageConfig)) {
            set.status = 503;
            return { error: "ยังไม่ได้ตั้งค่า Direct Upload Storage บนเซิร์ฟเวอร์", code: "STORAGE_DIRECT_UNCONFIGURED" };
          }
          const fileName = typeof (body as { fileName?: unknown })?.fileName === "string"
            ? (body as { fileName: string }).fileName
            : "";
          if (!/\.xlsx$/i.test(fileName)) {
            set.status = 400;
            return { error: "รองรับเฉพาะไฟล์ .xlsx เท่านั้น" };
          }
          const safeSub = user.sub.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "user";
          const path = storageObjectPath(`salary-slips/${safeSub}`, fileName);
          const signed = await createSignedUpload(path, storageConfig);
          return { path: signed.path, signedUrl: signed.signedUrl };
        } catch (error) {
          return fail(error, set);
        }
      })
      .post("/parse", async ({ request, body, set }) => {
        try {
          await requireSalaryUser(request);
          const contentType = request.headers.get("content-type") ?? "";
          if (contentType.includes("application/json")) {
            const parsed = z.object({ files: z.array(storedFileSchema).min(1) }).parse(body);
            const uploaded = await downloadStoredFiles(parsed.files);
            try {
              const rows = await parseSalaryWorkbookBatch(uploaded);
              return { rows };
            } finally {
              await cleanupStoredFiles(parsed.files);
            }
          }
          if (Number(request.headers.get("content-length") ?? 0) > MAX_TOTAL_BYTES) {
            throw new SlipError("ไฟล์รวมต้องไม่เกิน 4 MB ต่อครั้ง กรุณาแบ่งไฟล์รายเดือน (ข้อจำกัดแพลตฟอร์มเซิร์ฟเวอร์)", 413);
          }
          const form = await request.formData();
          const rawFiles = form.getAll("files").filter((entry): entry is File => entry instanceof File);
          if (!rawFiles.length) throw new SlipError("กรุณาเลือกไฟล์ Excel (.xlsx) อย่างน้อย 1 ไฟล์", 400);
          const uploaded = await Promise.all(rawFiles.map(async (file) => ({
            name: file.name,
            buffer: Buffer.from(await file.arrayBuffer()),
          })));
          const rows = await parseSalaryWorkbookBatch(uploaded);
          return { rows };
        } catch (error) {
          return fail(error, set);
        }
      })
      .post("/export", async ({ request, body, set }) => {
        try {
          await requireSalaryUser(request);
          configurePdfMake();
          const contentType = request.headers.get("content-type") ?? "";
          let parsed: { format: "pdf" | "xlsx"; year?: number; month?: number; acknowledgeMissing: boolean };
          let rows: ImportRow[];

          if (contentType.includes("application/json")) {
            const jsonPayload = exportJsonSchema.parse(body);
            parsed = {
              format: jsonPayload.format,
              year: jsonPayload.year,
              month: jsonPayload.month,
              acknowledgeMissing: Boolean(jsonPayload.acknowledgeMissing),
            };
            rows = validateCombinedSalaryRows(jsonPayload.rows as ImportRow[]);
          } else {
            if (Number(request.headers.get("content-length") ?? 0) > MAX_TOTAL_BYTES) {
              throw new SlipError("ไฟล์รวมต้องไม่เกิน 4 MB ต่อครั้ง กรุณาแบ่งไฟล์รายเดือน (ข้อจำกัดแพลตฟอร์มเซิร์ฟเวอร์)", 413);
            }
            const form = await request.formData();
            const formParsed = exportFormSchema.parse({
              format: form.get("format"),
              year: form.get("year"),
              month: form.get("month"),
              acknowledgeMissing: form.get("acknowledgeMissing"),
            });
            parsed = {
              format: formParsed.format,
              year: formParsed.year,
              month: formParsed.month,
              acknowledgeMissing: Boolean(formParsed.acknowledgeMissing),
            };
            const rawFiles = form.getAll("files").filter((entry): entry is File => entry instanceof File);
            if (!rawFiles.length) throw new SlipError("กรุณาเลือกไฟล์ Excel (.xlsx) อย่างน้อย 1 ไฟล์", 400);
            const uploaded = await Promise.all(rawFiles.map(async (file) => ({
              name: file.name,
              buffer: Buffer.from(await file.arrayBuffer()),
            })));
            rows = await parseUploadedSalaryWorkbooks(uploaded);
          }

          const { year, month, items } = buildStatelessExportSlips(rows, {
            year: parsed.year,
            month: parsed.month,
          });

          if (items.some((item) => item.missingMonths.length) && !parsed.acknowledgeMissing) {
            set.status = 409;
            return {
              error: "ไฟล์ที่อัปโหลดยังขาดบางเดือนตั้งแต่ต้นปี ยอดสะสมจะรวมเฉพาะเดือนที่มีในไฟล์",
              missing: items
                .filter((item) => item.missingMonths.length)
                .map((item) => ({
                  code: item.data.code,
                  name: item.data.name,
                  month: item.data.month,
                  missingMonths: item.missingMonths,
                })),
            } as unknown as { error: string };
          }

          const buffer: Buffer = parsed.format === "pdf"
            ? await createPdf(items, salaryDeps)
            : await createExcel(items, ASSETS_DIR);
          const monthSuffix = month !== null ? `-${String(month).padStart(2, "0")}` : "";
          return new Response(new Uint8Array(buffer), {
            headers: {
              "Content-Type": parsed.format === "pdf"
                ? "application/pdf"
                : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              "Content-Disposition": `attachment; filename="salary-slips-${year}${monthSuffix}.${parsed.format}"`,
              "Content-Length": String(buffer.byteLength),
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch (error) {
          return fail(error, set);
        }
      }),
  );

  return app;
}
