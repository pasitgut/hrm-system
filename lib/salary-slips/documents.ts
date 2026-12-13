// Host wrapper: monolith binds its bundled assets + lib/pdfmake/server
// into the shared @hrm/salary-domain document renderers.
import path from "node:path";
import { existsSync } from "node:fs";
import { createPdfMakeBuffer } from "@/lib/pdfmake/server";
import {
  createExcel as createExcelCore,
  createPdf as createPdfCore,
  type ExportSlip,
} from "@hrm/salary-domain";

const assetsCandidates = [
  path.join(process.cwd(), "lib", "salary-slips", "assets"),
  path.join(process.cwd(), "services", "document-export-service", "assets"),
  // When monolith handlers run inside hrm-core-api (legacy adapter), cwd is
  // services/hrm-core-api — the export service assets sit one level up.
  path.join(process.cwd(), "..", "document-export-service", "assets"),
];
const assetsDir =
  assetsCandidates.find((candidate) => existsSync(path.join(candidate, "template.xlsx")))
  ?? assetsCandidates[0];

export async function createExcel(items: ExportSlip[]): Promise<Buffer> {
  return createExcelCore(items, assetsDir);
}

export async function createPdf(items: ExportSlip[]): Promise<Buffer> {
  return createPdfCore(items, { assetsDir, createPdfMakeBuffer });
}

export { createSalarySlipPdfDefinition } from "@hrm/salary-domain";
