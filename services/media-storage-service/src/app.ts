import { Elysia } from "elysia";
import { createInternalAuthPlugin, createUserAuthPlugin, type IntrospectFn } from "@hrm/auth/elysia";
import { CloudinaryScopeSchema, DriveUploadInitRequestSchema } from "@hrm/contracts";
import { createRequestLoggerPlugin } from "@hrm/logger/elysia";
import { z } from "zod";
import { canUploadMediaScope } from "./media-auth";
import {
  CloudinaryError,
  createCloudinaryDirectUploadParams,
  isCloudinaryConfigured,
  isCloudinaryScope,
  migrateHtmlImgbbUrlsToCloudinary,
  migrateImgbbUrlToCloudinary,
  uploadImageToCloudinary,
} from "./providers/cloudinary";
import {
  cancelEmployeeDocumentResumableUpload,
  deleteEmployeeDocumentFromDrive,
  downloadEmployeeDocumentFromDrive,
  DRIVE_UPLOAD_CHUNK_BYTES,
  GoogleDriveError,
  isGoogleDriveConfigured,
  startEmployeeDocumentResumableUpload,
  uploadEmployeeDocumentChunkToDrive,
} from "./providers/google-drive";
import { createDriveUploadToken, verifyDriveUploadToken } from "./providers/upload-token";

export type CreateMediaStorageAppOptions = {
  internalSecret?: () => string | undefined;
  jwtSecret?: () => string | undefined;
  introspect?: IntrospectFn;
  disableRequestLogs?: boolean;
};

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

const InternalCloudinaryUploadSchema = z.object({
  source: z.string().min(1),
  scope: CloudinaryScopeSchema,
  fileName: z.string().optional(),
  publicId: z.string().optional(),
  overwrite: z.boolean().optional(),
});

const MigrateUrlSchema = z.object({
  url: z.string().min(1),
  scope: CloudinaryScopeSchema,
  strict: z.boolean().optional(),
});

const MigrateHtmlSchema = z.object({
  html: z.string(),
  scope: CloudinaryScopeSchema.optional().default("agreement"),
  strict: z.boolean().optional(),
});

const DriveInitExtendedSchema = DriveUploadInitRequestSchema.extend({
  employeeId: z.string().min(1),
  userId: z.string().min(1),
});

export function createMediaStorageApp(options: CreateMediaStorageAppOptions = {}) {
  const app = new Elysia({ name: "media-storage-service" });

  if (!options.disableRequestLogs) {
    app.use(createRequestLoggerPlugin("media-storage-service"));
  }

  app.get("/health", () => ({
    status: "ok",
    service: "media-storage-service",
    cloudinaryConfigured: isCloudinaryConfigured(),
    googleDriveConfigured: isGoogleDriveConfigured(),
    timestamp: new Date().toISOString(),
  }));

  // Public routes (called by browser via API Gateway)
  app.group("/api/media", (group) =>
    group
      .use(createUserAuthPlugin({ jwtSecret: options.jwtSecret, introspect: options.introspect }))
      .post("/signature", ({ authUser, body, set }) => {
        if (!authUser) {
          set.status = 401;
          return { error: "Unauthorized" };
        }
        const record = body && typeof body === "object" && !Array.isArray(body)
          ? (body as Record<string, unknown>)
          : {};
        const rawScope = record.scope ?? "asset";
        if (!isCloudinaryScope(rawScope)) {
          set.status = 400;
          return { error: "หมวดหมู่รูปภาพไม่ถูกต้อง" };
        }
        if (!canUploadMediaScope(authUser.permissions, rawScope)) {
          set.status = 403;
          return { error: "ไม่มีสิทธิ์อัปโหลดรูปภาพในหมวดนี้" };
        }
        if (!isCloudinaryConfigured()) {
          set.status = 503;
          return { error: "ยังไม่ได้ตั้งค่าการเชื่อมต่อ Cloudinary" };
        }
        try {
          set.headers["cache-control"] = "private, no-store";
          return createCloudinaryDirectUploadParams(rawScope);
        } catch (error) {
          set.status = error instanceof CloudinaryError ? error.status : 500;
          return {
            error: error instanceof CloudinaryError ? error.message : "สร้างข้อมูลอัปโหลด Cloudinary ไม่สำเร็จ",
          };
        }
      })
      .post("/upload", async ({ authUser, request, set }) => {
        if (!authUser) {
          set.status = 401;
          return { error: "Unauthorized" };
        }
        let formData: FormData;
        try {
          formData = await request.formData();
        } catch {
          set.status = 400;
          return { error: "ไฟล์รูปไม่ถูกต้อง" };
        }
        const rawScope = formData.get("scope") ?? "asset";
        if (!isCloudinaryScope(rawScope)) {
          set.status = 400;
          return { error: "หมวดหมู่รูปภาพไม่ถูกต้อง" };
        }
        if (!canUploadMediaScope(authUser.permissions, rawScope)) {
          set.status = 403;
          return { error: "ไม่มีสิทธิ์อัปโหลดรูปภาพในหมวดนี้" };
        }
        if (!isCloudinaryConfigured()) {
          set.status = 503;
          return { error: "ยังไม่ได้ตั้งค่าการเชื่อมต่อ Cloudinary" };
        }
        const file = formData.get("file");
        if (!(file instanceof File)) {
          set.status = 400;
          return { error: "กรุณาเลือกไฟล์รูปภาพ" };
        }
        if (!file.type.startsWith("image/")) {
          set.status = 400;
          return { error: "รองรับเฉพาะไฟล์รูปภาพ" };
        }
        if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
          set.status = 400;
          return { error: "ไฟล์รูปภาพต้องมีขนาดไม่เกิน 32 MB" };
        }
        try {
          const uploaded = await uploadImageToCloudinary(file, {
            scope: rawScope,
            fileName: file.name || "image",
          });
          set.headers["cache-control"] = "private, no-store";
          return { url: uploaded.url };
        } catch (error) {
          set.status = error instanceof CloudinaryError ? error.status : 502;
          return {
            error: error instanceof CloudinaryError ? error.message : "อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่",
          };
        }
      }),
  );

  // Internal service-to-service routes
  app.group("/v1", (group) =>
    group
      .use(createInternalAuthPlugin({ secret: options.internalSecret }))
      .post("/cloudinary/upload", async ({ body, set }) => {
        const parsed = InternalCloudinaryUploadSchema.safeParse(body);
        if (!parsed.success) {
          set.status = 400;
          return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid body" };
        }
        try {
          const uploaded = await uploadImageToCloudinary(parsed.data.source, {
            scope: parsed.data.scope,
            fileName: parsed.data.fileName,
            publicId: parsed.data.publicId,
            overwrite: parsed.data.overwrite,
          });
          return { success: true, ...uploaded };
        } catch (error) {
          set.status = error instanceof CloudinaryError ? error.status : 502;
          return { success: false, error: error instanceof Error ? error.message : "Upload failed" };
        }
      })
      .post("/cloudinary/migrate-url", async ({ body, set }) => {
        const parsed = MigrateUrlSchema.safeParse(body);
        if (!parsed.success) {
          set.status = 400;
          return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid body" };
        }
        try {
          const url = await migrateImgbbUrlToCloudinary(parsed.data.url, parsed.data.scope, {
            strict: parsed.data.strict,
          });
          return { success: true, url, migrated: url !== parsed.data.url };
        } catch (error) {
          set.status = error instanceof CloudinaryError ? error.status : 502;
          return { success: false, error: error instanceof Error ? error.message : "Migration failed" };
        }
      })
      .post("/cloudinary/migrate-html", async ({ body, set }) => {
        const parsed = MigrateHtmlSchema.safeParse(body);
        if (!parsed.success) {
          set.status = 400;
          return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid body" };
        }
        try {
          const result = await migrateHtmlImgbbUrlsToCloudinary(parsed.data.html, parsed.data.scope, {
            strict: parsed.data.strict,
          });
          return { success: true, ...result };
        } catch (error) {
          set.status = error instanceof CloudinaryError ? error.status : 502;
          return { success: false, error: error instanceof Error ? error.message : "HTML migration failed" };
        }
      })
      .post("/drive/uploads/init", async ({ body, set }) => {
        const parsed = DriveInitExtendedSchema.safeParse(body);
        if (!parsed.success) {
          set.status = 400;
          return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid init payload" };
        }
        try {
          const uploadUrl = await startEmployeeDocumentResumableUpload({
            fileName: parsed.data.fileName,
            mimeType: parsed.data.mimeType,
            fileSize: parsed.data.fileSize,
            employeeDocumentId: parsed.data.employeeDocumentId,
          });
          const uploadToken = await createDriveUploadToken({
            uploadUrl,
            documentId: parsed.data.employeeDocumentId,
            employeeId: parsed.data.employeeId,
            userId: parsed.data.userId,
            fileName: parsed.data.fileName,
            mimeType: parsed.data.mimeType,
            fileSize: parsed.data.fileSize,
          });
          return { success: true, uploadToken, chunkSize: DRIVE_UPLOAD_CHUNK_BYTES };
        } catch (error) {
          set.status = error instanceof GoogleDriveError ? error.status : 502;
          return { success: false, error: error instanceof Error ? error.message : "Drive init failed" };
        }
      })
      .put("/drive/uploads/chunk", async ({ request, set }) => {
        const token = request.headers.get("x-upload-token");
        const start = Number(request.headers.get("x-chunk-start"));
        const end = Number(request.headers.get("x-chunk-end"));
        if (!token) {
          set.status = 400;
          return { success: false, error: "Missing x-upload-token header" };
        }
        const session = await verifyDriveUploadToken(token);
        if (!session) {
          set.status = 410;
          return { success: false, error: "Upload token expired or invalid" };
        }
        const chunk = new Uint8Array(await request.arrayBuffer());
        try {
          const result = await uploadEmployeeDocumentChunkToDrive({
            uploadUrl: session.uploadUrl,
            mimeType: session.mimeType,
            chunk,
            start,
            end,
            totalSize: session.fileSize,
          });
          return { success: true, ...result };
        } catch (error) {
          set.status = error instanceof GoogleDriveError ? error.status : 502;
          return { success: false, error: error instanceof Error ? error.message : "Drive chunk upload failed" };
        }
      })
      .delete("/drive/uploads/cancel", async ({ body, set }) => {
        const token = body && typeof body === "object" ? (body as Record<string, unknown>).uploadToken : undefined;
        if (typeof token !== "string" || !token) {
          set.status = 400;
          return { success: false, error: "Missing uploadToken" };
        }
        const session = await verifyDriveUploadToken(token);
        if (session) {
          await cancelEmployeeDocumentResumableUpload(session.uploadUrl);
        }
        return { success: true };
      })
      .get("/drive/files/:fileId/stream", async ({ params, set }) => {
        try {
          const driveRes = await downloadEmployeeDocumentFromDrive(params.fileId);
          return new Response(driveRes.body, {
            status: 200,
            headers: {
              "Content-Type": driveRes.headers.get("content-type") ?? "application/octet-stream",
              "Cache-Control": "private, no-store",
            },
          });
        } catch (error) {
          set.status = error instanceof GoogleDriveError ? error.status : 502;
          return { success: false, error: error instanceof Error ? error.message : "Drive download failed" };
        }
      })
      .delete("/drive/files/:fileId", async ({ params, set }) => {
        try {
          await deleteEmployeeDocumentFromDrive(params.fileId);
          return { success: true };
        } catch (error) {
          set.status = error instanceof GoogleDriveError ? error.status : 502;
          return { success: false, error: error instanceof Error ? error.message : "Drive delete failed" };
        }
      }),
  );

  return app;
}
