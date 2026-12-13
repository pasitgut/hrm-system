import { eq, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api/response";
import { requireApiUser, withApiAuth } from "@/lib/auth/dal";
import { postgresErrorCode } from "@/lib/db/errors";
import { db } from "@/lib/db/client";
import { assetCategories, assets } from "@/lib/db/schema";
import { canManageAssets } from "@/lib/auth/permissions";
import { requestId } from "@/app/api/asset-requests/_shared";

type RouteContext = { params: Promise<{ id: string }> };

const STATUSES = ["available", "borrowed", "maintenance", "retired"] as const;

const patchBodySchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  serialNumber: z.string().trim().max(120).nullable().optional(),
  notes: z.string().max(2000).optional(),
  status: z.enum(STATUSES).optional(),
});

function assetDto(row: typeof assets.$inferSelect, categoryName: string | null) {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.categoryId,
    categoryName,
    serialNumber: row.serialNumber,
    status: row.status,
    currentRequestId: row.currentRequestId,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function loadWithCategory(id: string) {
  const [row] = await db
    .select({ asset: assets, categoryName: assetCategories.name })
    .from(assets)
    .leftJoin(assetCategories, eq(assets.categoryId, assetCategories.id))
    .where(eq(assets.id, id))
    .limit(1);
  return row;
}

export const PATCH = withApiAuth(async (request: NextRequest, context: RouteContext) => {
  const user = await requireApiUser(request);
  if (!canManageAssets(user.permissions)) return jsonError(403, "Asset management permission required");
  const { id } = await context.params;
  if (!requestId(id)) return jsonError(400, "Invalid asset id");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "Invalid JSON body");
  }
  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "ข้อมูลทรัพย์สินไม่ถูกต้อง");

  const current = await loadWithCategory(id);
  if (!current) return jsonError(404, "ไม่พบทรัพย์สิน");
  if (
    parsed.data.status
    && parsed.data.status !== current.asset.status
    && (current.asset.status === "borrowed" || parsed.data.status === "borrowed")
  ) {
    return jsonError(409, "ทรัพย์สินกำลังถูกยืมอยู่ ไม่สามารถเปลี่ยนสถานะด้วยตนเองได้ (รอคืนหรือยกเลิกคำขอก่อน)");
  }

  try {
    const [updated] = await db
      .update(assets)
      .set({
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.categoryId !== undefined ? { categoryId: parsed.data.categoryId } : {}),
        ...(parsed.data.serialNumber !== undefined
          ? { serialNumber: parsed.data.serialNumber?.trim() ? parsed.data.serialNumber.trim() : null }
          : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        version: sql`${assets.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(assets.id, id))
      .returning();
    if (!updated) return jsonError(404, "ไม่พบทรัพย์สิน");
    const refreshed = await loadWithCategory(id);
    return NextResponse.json({ item: assetDto(updated, refreshed?.categoryName ?? null) });
  } catch (error) {
    if (postgresErrorCode(error) === "23505") return jsonError(409, "หมายเลขครุภัณฑ์ (Serial) ซ้ำกับที่มีอยู่แล้ว");
    throw error;
  }
});


export const DELETE = withApiAuth(async (request: NextRequest, context: RouteContext) => {
  const user = await requireApiUser(request);
  if (!canManageAssets(user.permissions)) return jsonError(403, "Asset management permission required");
  const { id } = await context.params;
  if (!requestId(id)) return jsonError(400, "Invalid asset id");

  const current = await loadWithCategory(id);
  if (!current) return jsonError(404, "ไม่พบทรัพย์สิน");
  if (current.asset.status === "borrowed") {
    return jsonError(409, "ทรัพย์สินกำลังถูกยืมอยู่ ไม่สามารถปลดประจำการได้จนกว่าจะคืน");
  }
  const [updated] = await db
    .update(assets)
    .set({ status: "retired", version: sql`${assets.version} + 1`, updatedAt: new Date() })
    .where(eq(assets.id, id))
    .returning();
  if (!updated) return jsonError(404, "ไม่พบทรัพย์สิน");
  const refreshed = await loadWithCategory(id);
  return NextResponse.json({ item: assetDto(updated, refreshed?.categoryName ?? null) });
});
