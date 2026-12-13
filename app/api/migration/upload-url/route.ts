// Direct-to-storage upload URL for sheet-migration workbooks. Mirrors the
// auth of POST /api/migration/sheets (users.permissions.manage + import
// page access). Returns 503 STORAGE_DIRECT_UNCONFIGURED when Supabase env
// is unset so the UI falls back to multipart (<=4 MB).
import { NextResponse, type NextRequest } from "next/server";
import { requireApiPermission, withApiAuth } from "@/lib/auth/dal";
import { canAccessPage } from "@/lib/auth/page-access";
import { createSignedUpload, isStorageDirectConfigured, storageObjectPath } from "@hrm/storage-direct";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiAuth(async (request: NextRequest) => {
  const user = await requireApiPermission(request, "users.permissions.manage");
  if (!canAccessPage(user.permissions, "import")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isStorageDirectConfigured()) {
    return NextResponse.json(
      { error: "ยังไม่ได้ตั้งค่า Direct Upload Storage บนเซิร์ฟเวอร์", code: "STORAGE_DIRECT_UNCONFIGURED" },
      { status: 503 },
    );
  }
  let body: { fileName?: unknown };
  try {
    body = (await request.json()) as { fileName?: unknown };
  } catch {
    return NextResponse.json({ error: "รูปแบบข้อมูล JSON ไม่ถูกต้อง" }, { status: 400 });
  }
  const fileName = typeof body.fileName === "string" ? body.fileName : "";
  if (!fileName.toLowerCase().endsWith(".xlsx")) {
    return NextResponse.json({ error: "รองรับเฉพาะไฟล์ .xlsx เท่านั้น" }, { status: 400 });
  }
  const safeSub = user.sub.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "user";
  const path = storageObjectPath(`migration/${safeSub}`, fileName);
  const signed = await createSignedUpload(path);
  return NextResponse.json({ path: signed.path, signedUrl: signed.signedUrl });
});
