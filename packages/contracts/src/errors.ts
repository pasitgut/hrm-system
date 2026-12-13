import { z } from "zod";

export const ApiErrorSchema = z.object({
  success: z.literal(false).optional(),
  error: z.string(),
  code: z.string().optional(),
  fieldErrors: z.record(z.string(), z.string()).optional(),
});

export type ApiErrorResponse = z.infer<typeof ApiErrorSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  service: z.string(),
  configured: z.boolean().optional(),
  timestamp: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadyResponseSchema = z.object({
  ok: z.boolean(),
  reason: z.string().optional(),
  message: z.string().optional(),
  hint: z.string().optional(),
});

export type ReadyResponse = z.infer<typeof ReadyResponseSchema>;
