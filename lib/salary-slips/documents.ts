// Host wrapper: monolith binds its bundled assets + lib/pdfmake/server
// into the shared @hrm/salary-domain document renderers.
import path from "node:path";
import { createPdfMakeBuffer } from "@/lib/pdfmake/server";
import {
  createExcel as createExcelCore,
  createPdf as createPdfCore,
  type ExportSlip,
} from "@hrm/salary-domain";

const assetsDir = path.join(process.cwd(), "lib", "salary-slips", "assets");

export async function createExcel(items: ExportSlip[]): Promise<Buffer> {
  return createExcelCore(items, assetsDir);
}

export async function createPdf(items: ExportSlip[]): Promise<Buffer> {
  return createPdfCore(items, { assetsDir, createPdfMakeBuffer });
}

export { createSalarySlipPdfDefinition } from "@hrm/salary-domain";
