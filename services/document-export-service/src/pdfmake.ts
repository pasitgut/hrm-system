import path from "node:path";
import pdfMake from "pdfmake";

type PdfMakeServer = {
  addFonts(fonts: Record<string, unknown>): void;
  addTableLayouts(layouts: Record<string, unknown>): void;
  setLocalAccessPolicy(callback: (target: string) => boolean): void;
  setUrlAccessPolicy(callback: () => boolean): void;
  createPdf(definition: unknown): { getBuffer(): Promise<Uint8Array> };
};

const engine = pdfMake as unknown as PdfMakeServer;
let configured = false;

export const ASSETS_DIR = path.resolve(import.meta.dirname, "../assets");

const OT_PDF_TABLE_LAYOUT = {
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  hLineColor: () => "#bdbdbd",
  vLineColor: () => "#bdbdbd",
  paddingLeft: () => 2.5,
  paddingRight: () => 2.5,
  paddingTop: () => 2,
  paddingBottom: () => 2,
};

const LEAVE_PDF_TABLE_LAYOUT = { ...OT_PDF_TABLE_LAYOUT };

const SALARY_SLIP_PDF_TABLE_LAYOUT = {
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  hLineColor: () => "#cfd5dc",
  vLineColor: () => "#cfd5dc",
  paddingLeft: () => 5,
  paddingRight: () => 5,
  paddingTop: () => 2,
  paddingBottom: () => 2,
};

const SALARY_SLIP_PDF_BOX_LAYOUT = {
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  hLineColor: () => "#cfd5dc",
  vLineColor: () => "#cfd5dc",
  paddingLeft: () => 8,
  paddingRight: () => 8,
  paddingTop: () => 4,
  paddingBottom: () => 4,
};

const PAYROLL_SHEET_PDF_TABLE_LAYOUT = {
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  hLineColor: () => "#404040",
  vLineColor: () => "#404040",
  paddingLeft: () => 2,
  paddingRight: () => 2,
  paddingTop: () => 2,
  paddingBottom: () => 2,
};

const MEETING_PDF_TABLE_LAYOUT = {
  hLineWidth: (i: number) => (i === 0 ? 0.5 : 0.5),
  vLineWidth: () => 0,
  hLineColor: () => "#d9e4e7",
  paddingLeft: () => 6,
  paddingRight: () => 6,
  paddingTop: () => 5,
  paddingBottom: () => 5,
};

export function configurePdfMake() {
  if (configured) return;

  const assetsPrefix = `${ASSETS_DIR}${path.sep}`;
  engine.setLocalAccessPolicy((target) => {
    const resolved = path.resolve(target);
    return resolved === ASSETS_DIR || resolved.startsWith(assetsPrefix);
  });
  engine.setUrlAccessPolicy(() => false);

  engine.addFonts({
    THSarabunNew: {
      normal: path.join(ASSETS_DIR, "THSarabunNew.ttf"),
      bold: path.join(ASSETS_DIR, "THSarabunNew-Bold.ttf"),
      italics: path.join(ASSETS_DIR, "THSarabunNew-Italic.ttf"),
      bolditalics: path.join(ASSETS_DIR, "THSarabunNew-BoldItalic.ttf"),
    },
    NotoSansThai: {
      normal: path.join(ASSETS_DIR, "NotoSansThai-Regular.ttf"),
      bold: path.join(ASSETS_DIR, "NotoSansThai-Bold.ttf"),
      italics: path.join(ASSETS_DIR, "NotoSansThai-Regular.ttf"),
      bolditalics: path.join(ASSETS_DIR, "NotoSansThai-Bold.ttf"),
    },
    Prompt: {
      normal: path.join(ASSETS_DIR, "Prompt-Regular.ttf"),
      bold: path.join(ASSETS_DIR, "Prompt-SemiBold.ttf"),
      italics: path.join(ASSETS_DIR, "Prompt-Regular.ttf"),
      bolditalics: path.join(ASSETS_DIR, "Prompt-SemiBold.ttf"),
    },
  });

  engine.addTableLayouts({
    otGrid: OT_PDF_TABLE_LAYOUT,
    leaveGrid: LEAVE_PDF_TABLE_LAYOUT,
    salarySlipGrid: SALARY_SLIP_PDF_TABLE_LAYOUT,
    salarySlipBox: SALARY_SLIP_PDF_BOX_LAYOUT,
    payrollSheetGrid: PAYROLL_SHEET_PDF_TABLE_LAYOUT,
    meetingGrid: MEETING_PDF_TABLE_LAYOUT,
  });

  configured = true;
}

export async function createPdfMakeBuffer(definition: unknown): Promise<Buffer> {
  configurePdfMake();
  const bytes = await engine.createPdf(definition).getBuffer();
  return Buffer.from(bytes);
}
