import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api/response";
import { requireApiUser, withApiAuth } from "@/lib/auth/dal";
import { postgresErrorCode } from "@/lib/db/errors";
import { db } from "@/lib/db/client";
import { assetCategories, assets } from "@/lib/db/schema";
import { canManageAssets, canViewCompanyAssetRequests, canViewOwnAssetRequests } from "@/lib/auth/permissions";
import { requestId } from "@/app/api/asset-requests/_shared";

const STATUSES = ["available", "borrowed", "maintenance", "retired"] as const;
type AssetStatus = (typeof STATUSES)[number];

const createBodySchema = z.object({
  name: z.string().trim().min(1).max(255),
  categoryId: z.string().uuid().nullable().optional(),
  serialNumber: z.string().trim().max(120).nullable().optional(),
  notes: z.string().max(2000).optional(),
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

function canView(user: { permissions?: string[] }): boolean {
  return canViewOwnAssetRequests(user.permissions)
    || canViewCompanyAssetRequests(user.permissions)
    || canManageAssets(user.permissions);
}

export const GET = withApiAuth(async (request: NextRequest) => {
  const user = await requireApiUser(request);
  if (!canView(user)) return jsonError(403, "Asset view permission required");

  const searchParams = request.nextUrl.searchParams;
  const statusParam = searchParams.get("status");
  const categoryId = searchParams.get("categoryId");
  const search = (searchParams.get("search") ?? "").trim();

  const conditions = [];
  if (statusParam && (STATUSES as readonly string[]).includes(statusParam)) {
    conditions.push(eq(assets.status, statusParam as AssetStatus));
  } else if (!canManageAssets(user.permissions) && statusParam !== "all") {
    // Non-managers browsing for borrowable units default to available only,
    // unless they explicitly asked for another filter the UI offers.
    if (!statusParam) conditions.push(eq(assets.status, "available"));
  }
  if (categoryId && requestId(categoryId)) conditions.push(eq(assets.categoryId, categoryId));
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(or(ilike(assets.name, pattern), ilike(assets.serialNumber, pattern)));
  }

  const rows = await db
    .select({ asset: assets, categoryName: assetCategories.name })
    .from(assets)
    .leftJoin(assetCategories, eq(assets.categoryId, assetCategories.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(assets.name), desc(assets.createdAt));
  return NextResponse.json({ items: rows.map(({ asset, categoryName }) => assetDto(asset, categoryName)) });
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
  const parsed = createBodySchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "กรุณาระบุชื่อทรัพย์สินและข้อมูลให้ถูกต้อง");

  try {
    const [created] = await db
      .insert(assets)
      .values({
        name: parsed.data.name,
        categoryId: parsed.data.categoryId ?? null,
        serialNumber: parsed.data.serialNumber?.trim() ? parsed.data.serialNumber.trim() : null,
        notes: parsed.data.notes ?? "",
      })
      .returning();
    return NextResponse.json({ item: assetDto(created, null) }, { status: 201 });
  } catch (error) {
    if (postgresErrorCode(error) === "23505") return jsonError(409, "หมายเลขครุภัณฑ์ (Serial) ซ้ำกับที่มีอยู่แล้ว");
    throw error;
  }
});
