import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api/response";
import { requireApiUser, withApiAuth } from "@/lib/auth/dal";
import { postgresErrorCode } from "@/lib/db/errors";
import { db } from "@/lib/db/client";
import { assetCategories } from "@/lib/db/schema";
import { canManageAssets } from "@/lib/auth/permissions";
import { requestId } from "@/app/api/asset-requests/_shared";

type RouteContext = { params: Promise<{ id: string }> };

const patchBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  isActive: z.boolean().optional(),
});

function categoryDto(row: typeof assetCategories.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const PATCH = withApiAuth(async (request: NextRequest, context: RouteContext) => {
  const user = await requireApiUser(request);
  if (!canManageAssets(user.permissions)) return jsonError(403, "Asset management permission required");
  const { id } = await context.params;
  if (!requestId(id)) return jsonError(400, "Invalid category id");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "Invalid JSON body");
  }
  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "ข้อมูลหมวดหมู่ไม่ถูกต้อง");

  try {
    const [updated] = await db
      .update(assetCategories)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(assetCategories.id, id))
      .returning();
    if (!updated) return jsonError(404, "ไม่พบหมวดหมู่ทรัพย์สิน");
    return NextResponse.json({ item: categoryDto(updated) });
  } catch (error) {
    if (postgresErrorCode(error) === "23505") return jsonError(409, "ชื่อหมวดหมู่ซ้ำกับที่มีอยู่แล้ว");
    throw error;
  }
});

export const DELETE = withApiAuth(async (request: NextRequest, context: RouteContext) => {
  const user = await requireApiUser(request);
  if (!canManageAssets(user.permissions)) return jsonError(403, "Asset management permission required");
  const { id } = await context.params;
  if (!requestId(id)) return jsonError(400, "Invalid category id");

  const [updated] = await db
    .update(assetCategories)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(assetCategories.id, id))
    .returning();
  if (!updated) return jsonError(404, "ไม่พบหมวดหมู่ทรัพย์สิน");
  return NextResponse.json({ item: categoryDto(updated) });
});
