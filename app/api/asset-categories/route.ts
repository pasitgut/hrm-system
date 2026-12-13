import { asc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api/response";
import { requireApiUser, withApiAuth } from "@/lib/auth/dal";
import { postgresErrorCode } from "@/lib/db/errors";
import { db } from "@/lib/db/client";
import { assetCategories } from "@/lib/db/schema";
import { canManageAssets, canViewCompanyAssetRequests, canViewOwnAssetRequests } from "@/lib/auth/permissions";

const categoryBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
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

export const GET = withApiAuth(async (request: NextRequest) => {
  const user = await requireApiUser(request);
  if (!canViewOwnAssetRequests(user.permissions) && !canViewCompanyAssetRequests(user.permissions) && !canManageAssets(user.permissions)) {
    return jsonError(403, "Asset view permission required");
  }
  const manager = canManageAssets(user.permissions);
  const rows = manager
    ? await db.select().from(assetCategories).orderBy(asc(assetCategories.name))
    : await db.select().from(assetCategories).where(eq(assetCategories.isActive, true)).orderBy(asc(assetCategories.name));
  return NextResponse.json({ items: rows.map(categoryDto) });
});

export const POST = withApiAuth(async (request: NextRequest) => {
  const user = await requireApiUser(request);
  if (!canManageAssets(user.permissions)) return jsonError(403, "Asset management permission required");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "Invalid JSON body");
  }
  const parsed = categoryBodySchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "กรุณาระบุชื่อหมวดหมู่ทรัพย์สิน");

  try {
    const [created] = await db
      .insert(assetCategories)
      .values({ name: parsed.data.name })
      .returning();
    return NextResponse.json({ item: categoryDto(created) }, { status: 201 });
  } catch (error) {
    if (postgresErrorCode(error) === "23505") return jsonError(409, "ชื่อหมวดหมู่ซ้ำกับที่มีอยู่แล้ว");
    throw error;
  }
});
