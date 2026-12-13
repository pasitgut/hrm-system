import { z } from "zod";

export const CloudinaryScopeSchema = z.enum([
  "asset",
  "signature",
  "avatar",
  "agreement",
  "leave",
  "feedback",
]);

export type CloudinaryScope = z.infer<typeof CloudinaryScopeSchema>;

export const DriveUploadInitRequestSchema = z.object({
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
  fileSize: z.number().int().positive().max(52_428_800),
  employeeDocumentId: z.string().uuid(),
});

export type DriveUploadInitRequest = z.infer<typeof DriveUploadInitRequestSchema>;

export const DriveUploadChunkResultSchema = z.discriminatedUnion("done", [
  z.object({ done: z.literal(false), nextByte: z.number().int().nonnegative() }),
  z.object({ done: z.literal(true), driveFileId: z.string().min(1) }),
]);

export type DriveUploadChunkResult = z.infer<typeof DriveUploadChunkResultSchema>;

export const ExportFormatSchema = z.enum(["pdf", "xlsx"]);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const MeetingExportRequestSchema = z.object({
  format: ExportFormatSchema,
  scores: z.boolean().default(false),
  data: z.record(z.string(), z.unknown()),
});

export type MeetingExportRequest = z.infer<typeof MeetingExportRequestSchema>;
