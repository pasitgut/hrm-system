import { z } from "zod";

export const CheckerDateSchema = z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/, "Date must use DD/MM/YYYY format");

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
  grouped: z.coerce.boolean().optional().default(true),
  startPage: z.coerce.number().int().min(0).optional().default(0),
  maxPages: z.coerce.number().int().min(1).max(200).optional().default(50),
  bypassCache: z.coerce.boolean().optional().default(false),
});

export type CheckerInspectionQuery = z.infer<typeof CheckerInspectionQuerySchema>;

export const CheckerInvalidateRequestSchema = z.object({
  start: CheckerDateSchema.optional(),
  end: CheckerDateSchema.optional(),
  resetSession: z.boolean().optional().default(false),
});

export type CheckerInvalidateRequest = z.infer<typeof CheckerInvalidateRequestSchema>;
