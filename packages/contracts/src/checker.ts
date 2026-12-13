import { z } from "zod";

export const CheckerDateSchema = z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/, "Date must use DD/MM/YYYY format");

export const WorkTrackingRecordStatusSchema = z.enum(["in_progress", "completed", "delivered"]);
export type WorkTrackingRecordStatus = z.infer<typeof WorkTrackingRecordStatusSchema>;

export const WorkTrackingSubStatusSchema = z.object({
  detail: z.string(),
  status: WorkTrackingRecordStatusSchema,
  reportStatuses: z.record(z.string(), z.string()).optional(),
});
export type WorkTrackingSubStatus = z.infer<typeof WorkTrackingSubStatusSchema>;

export const WorkTrackingApiRecordSchema = z.object({
  houseNo: z.string(),
  round: z.string(),
  date: z.string(),
  projectText: z.string(),
  detail: z.string(),
  status: WorkTrackingRecordStatusSchema,
  deliveredDate: z.string(),
  reportStatuses: z.record(z.string(), z.string()),
  subStatuses: z.array(WorkTrackingSubStatusSchema),
  workers: z.string(),
  requestStatus: z.string().optional(),
  itemCount: z.number().int().positive().optional(),
});
export type WorkTrackingApiRecord = z.infer<typeof WorkTrackingApiRecordSchema>;

export const CheckerRowSchema = z.object({
  request_status: z.string(),
  inspect_no: z.string(),
  confirm_date: z.string(),
  house_developer_note: z.string(),
  address_no: z.string(),
  project_text: z.string(),
}).passthrough();

export type CheckerRow = z.infer<typeof CheckerRowSchema>;

export const CheckerInspectionQuerySchema = z.object({
  start: CheckerDateSchema,
  end: CheckerDateSchema,
  grouped: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => (v === undefined ? true : v === true || v === "true" || v === "1")),
  startPage: z.coerce.number().int().min(0).optional().default(0),
  maxPages: z.coerce.number().int().min(1).max(200).optional().default(50),
  bypassCache: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "true" || v === "1"),
});

export type CheckerInspectionQuery = z.infer<typeof CheckerInspectionQuerySchema>;

export const CheckerInspectionResponseSchema = z.object({
  success: z.literal(true),
  cached: z.boolean(),
  fetchedAt: z.string(),
  rows: z.array(CheckerRowSchema),
  grouped: z.array(WorkTrackingApiRecordSchema).optional(),
  nextPage: z.number().int().nullable(),
  hasMore: z.boolean(),
});

export type CheckerInspectionResponse = z.infer<typeof CheckerInspectionResponseSchema>;

export const CheckerInvalidateRequestSchema = z.object({
  start: CheckerDateSchema.optional(),
  end: CheckerDateSchema.optional(),
  resetSession: z.boolean().optional().default(false),
});

export type CheckerInvalidateRequest = z.infer<typeof CheckerInvalidateRequestSchema>;

export const CheckerHealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.literal("checker-service"),
  configured: z.boolean(),
  sessionActive: z.boolean(),
  circuitState: z.enum(["closed", "open", "half_open"]),
  upstream: z.string(),
  timestamp: z.string(),
});

export type CheckerHealthResponse = z.infer<typeof CheckerHealthResponseSchema>;
