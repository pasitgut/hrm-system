// Direct-to-storage upload URL for salary-slip workbooks (serverless
// body-limit bypass): the browser PUTs the .xlsx straight to Supabase
// Storage, then POSTs {files:[{path,name}]} to /api/salary-slips/parse.
// Returns 503 STORAGE_DIRECT_UNCONFIGURED when Supabase env is unset so the
// UI falls back to the legacy multipart batch flow (<=4 MB).
import { NextResponse } from "next/server";
import { requireApiPermission } from "@/lib/auth/dal";
import { SlipError } from "@/lib/salary-slips/stateless";
import { createSignedUpload, isStorageDirectConfigured, storageObjectPath } from "@hrm/storage-direct";
import { salaryRoute } from "../_shared";

export const runtime = "nodejs";

export const POST = salaryRoute(async (request) => {
  const user = await requireApiPermission(request, "salary_slips.view");
  await requireApiPermission(request, "salary_slips.export");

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
    throw new SlipError("รูปแบบข้อมูล JSON ไม่ถูกต้อง", 400);
  }
  const fileName = typeof body.fileName === "string" ? body.fileName : "";
  if (!/\.xlsx$/i.test(fileName)) {
    throw new SlipError("รองรับเฉพาะไฟล์ .xlsx เท่านั้น", 400);
  }

  const safeSub = user.sub.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "user";
  const path = storageObjectPath(`salary-slips/${safeSub}`, fileName);
  const signed = await createSignedUpload(path);
  return NextResponse.json({ path: signed.path, signedUrl: signed.signedUrl });
});
