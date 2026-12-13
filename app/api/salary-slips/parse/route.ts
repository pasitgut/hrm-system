import { NextResponse } from "next/server";
import { requireApiPermission } from "@/lib/auth/dal";
import {
  MAX_TOTAL_BYTES,
  parseSalaryWorkbookBatch,
  SlipError,
} from "@/lib/salary-slips/stateless";
import { salaryRoute } from "../_shared";
import { deleteStorageObject, downloadStorageObject, isStorageDirectConfigured } from "@hrm/storage-direct";
import { z } from "zod";

export const runtime = "nodejs";

export const POST = salaryRoute(async (request) => {
  await requireApiPermission(request, "salary_slips.view");
  await requireApiPermission(request, "salary_slips.export");

  // Direct-to-storage mode: browser uploaded workbooks via signed URLs,
  // server downloads them here (no request-body size ceiling).
  if ((request.headers.get("content-type") ?? "").includes("application/json")) {
    if (!isStorageDirectConfigured()) {
      throw new SlipError("ยังไม่ได้ตั้งค่า Direct Upload Storage บนเซิร์ฟเวอร์", 503);
    }
    const payload = z
      .object({
        files: z
          .array(z.object({ path: z.string().min(1).max(500), name: z.string().min(1).max(255) }))
          .min(1),
      })
      .parse(await request.json().catch(() => { throw new SlipError("รูปแบบข้อมูล JSON ไม่ถูกต้อง", 400); }));
    const uploaded = [];
    try {
      for (const file of payload.files) {
        if (!/\.xlsx$/i.test(file.name)) throw new SlipError("รองรับเฉพาะไฟล์ .xlsx เท่านั้น", 400);
        uploaded.push({ name: file.name, buffer: await downloadStorageObject(file.path) });
      }
      const rows = await parseSalaryWorkbookBatch(uploaded);
      return NextResponse.json({ rows }, { headers: { "Cache-Control": "no-store" } });
    } finally {
      await Promise.all(payload.files.map((file) => deleteStorageObject(file.path).catch(() => undefined)));
    }
  }

  if (Number(request.headers.get("content-length") ?? 0) > MAX_TOTAL_BYTES) {
    throw new SlipError("ไฟล์รวมต้องไม่เกิน 4 MB ต่อครั้ง กรุณาแบ่งไฟล์รายเดือน (ข้อจำกัดแพลตฟอร์มเซิร์ฟเวอร์)", 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new SlipError("กรุณาส่งข้อมูลแบบ multipart/form-data พร้อมไฟล์ .xlsx", 400);
  }

  const rawFiles = form.getAll("files");
  if (!rawFiles.length || rawFiles.some((entry) => !(entry instanceof File))) {
    throw new SlipError("กรุณาเลือกไฟล์ Excel (.xlsx) อย่างน้อย 1 ไฟล์", 400);
  }

  const uploaded = await Promise.all(
    (rawFiles as File[]).map(async (file) => ({
      name: file.name,
      buffer: Buffer.from(await file.arrayBuffer()),
    })),
  );

  const rows = await parseSalaryWorkbookBatch(uploaded);
  return NextResponse.json({ rows }, { headers: { "Cache-Control": "no-store" } });
});
