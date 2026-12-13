import { z } from "zod";

export const UserRoleSchema = z.enum(["employee", "hr", "executive"]);

export const AuthUserSchema = z.object({
  sub: z.string(),
  employeeId: z.string(),
  email: z.string(),
  role: UserRoleSchema,
  permissions: z.array(z.string()),
  mustChangePassword: z.boolean().optional(),
  isSystemAdmin: z.boolean().optional(),
});

export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthMeResponseSchema = z.object({
  user: AuthUserSchema,
  employeeName: z.string().nullable(),
  employeeCode: z.string().nullable(),
});

export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export const IntrospectRequestSchema = z.object({
  token: z.string().min(1),
});

export const IntrospectResponseSchema = z.discriminatedUnion("active", [
  z.object({
    active: z.literal(true),
    user: AuthUserSchema,
  }),
  z.object({
    active: z.literal(false),
    reason: z.string().optional(),
  }),
]);

export type IntrospectResponse = z.infer<typeof IntrospectResponseSchema>;
