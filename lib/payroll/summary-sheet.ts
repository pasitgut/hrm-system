import ExcelJS from "exceljs";
import { createPdfMakeBuffer } from "@/lib/pdfmake/server";
import {
  buildPayrollSummarySheetModel,
  formatSummaryNumber,
  shouldShowDailyZero,
  type PayrollSummarySheetModel,
  type SummarySheetBuildOptions,
  type SummarySheetDepartmentGroup,
  type SummarySheetEmployeeEntry,
  type SummarySheetTotals,
} from "./summary-sheet-model";
import type { Payroll } from "./types";

export {
  buildPayrollSummarySheetModel,
  formatSummaryNumber,
  shouldShowDailyZero,
  type PayrollSummarySheetModel,
  type SummarySheetBuildOptions,
  type SummarySheetDepartmentGroup,
  type SummarySheetEmployeeEntry,
  type SummarySheetTotals,
};

const MONEY_FORMAT = "#,##0.00";

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF222222" } },
  left: { style: "thin", color: { argb: "FF222222" } },
  bottom: { style: "thin", color: { argb: "FF222222" } },
  right: { style: "thin", color: { argb: "FF222222" } },
};

const NAME_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9EAD3" } };
const SUBTOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFCFE2F3" } };
const YELLOW_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC000" } };
const OT2_MUTED_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB7B7B7" } };

/** Creates the 18-column grouped TJARUSCH_PAYROLL Excel workbook (.xlsx). */
export function createPayrollSummarySheetWorkbook(
  payroll: Payroll,
  options: SummarySheetBuildOptions = {},
): ExcelJS.Workbook {
  const model = buildPayrollSummarySheetModel(payroll, options);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HRM";
  const sheet = workbook.addWorksheet(model.sheetName);

  const colWidths = [7, 9, 26, 13, 10, 12, 11, 10, 11, 11, 11, 11, 11, 13, 12, 13, 13, 11];
  colWidths.forEach((width, idx) => {
    sheet.getColumn(idx + 1).width = width;
  });

  // Row 1: Title
  sheet.mergeCells("A1:R1");
  const titleCell = sheet.getCell("A1");
  titleCell.value = model.title;
  titleCell.font = { name: "Tahoma", size: 12, bold: true };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 24;

  // Rows 2-4: 3-tier merged headers (N2 stays empty bordered above N3:N4 "รวมรายได้")
  const headerMerges = [
    "A2:A4", "B2:B4", "C2:C4",
    "D2:M2", "D3:D4", "E3:G3", "H3:J3", "K3:K4", "L3:L4", "M3:M4",
    "N3:N4", "O2:P2", "O3:O4", "P3:P4", "Q2:Q4", "R2:R4",
  ];
  for (const range of headerMerges) sheet.mergeCells(range);

  const headerValues: Array<[string, string]> = [
    ["A2", "ลำดับ"],
    ["B2", "รหัส"],
    ["C2", "ชื่อ - นามสกุล"],
    ["D2", "รายการเงินได้"],
    ["D3", "เงินเดือน"],
    ["E3", "ค่าแรงรายวัน"],
    ["E4", "วันละ"],
    ["F4", "จน.วันที่\nทำงาน"],
    ["G4", "จำนวน"],
    ["H3", "ค่าล่วงเวลา OT"],
    ["H4", "OT x1"],
    ["I4", "OT x1.5"],
    ["J4", "OT x2"],
    ["K3", "ค่าที่พัก"],
    ["L3", "ค่า\nโทรศัพท์"],
    ["M3", "ค่าใบกว"],
    ["N3", "รวมรายได้"],
    ["O2", "รายการหัก"],
    ["O3", "ประกัน\nสังคม"],
    ["P3", "กองทุนกู้\nยืม"],
    ["Q2", "จ่ายเงินสุทธิ"],
    ["R2", "หมายเหตุ"],
  ];
  for (const [address, label] of headerValues) {
    sheet.getCell(address).value = label;
  }

  for (let r = 2; r <= 4; r += 1) {
    const row = sheet.getRow(r);
    row.height = r === 4 ? 26 : 18;
    for (let c = 1; c <= 18; c += 1) {
      const cell = row.getCell(c);
      cell.font = { name: "Tahoma", size: 9, bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = THIN_BORDER;
    }
  }

  let currentRow = 5;
  for (const group of model.groups) {
    const groupHasOt2 = group.rows.some((r) => r.ot2x > 0);

    for (const entry of group.rows) {
      const row = sheet.getRow(currentRow);
      row.height = 19;
      row.values = [
        entry.seq,
        entry.displayCode || null,
        entry.fullName,
        entry.baseSalary || null,
        entry.dailyRate || null,
        entry.workingDays || null,
        entry.dailyWageTotal > 0 ? entry.dailyWageTotal : (shouldShowDailyZero(entry) ? 0 : null),
        entry.ot1x || null,
        entry.ot15x || null,
        entry.ot2x || null,
        entry.housing || null,
        entry.phone || null,
        entry.license || null,
        entry.incomeTotal,
        entry.sso || null,
        entry.loan || null,
        entry.netPay,
        entry.remark || null,
      ];

      for (let c = 1; c <= 18; c += 1) {
        const cell = row.getCell(c);
        cell.font = { name: "Tahoma", size: 9 };
        cell.border = THIN_BORDER;
        cell.alignment = {
          horizontal: c === 2 || c === 3 ? "left" : c === 15 ? "center" : "right",
          vertical: "middle",
        };
        if (c === 3) {
          cell.fill = NAME_FILL;
        }
        if (c === 10 && !groupHasOt2 && !entry.ot2x) {
          cell.fill = OT2_MUTED_FILL;
        }
        if (c >= 4 && c <= 17 && c !== 6) {
          cell.numFmt = MONEY_FORMAT;
        }
        if (entry.isCash && (c === 17 || c === 18)) {
          cell.font = { name: "Tahoma", size: 9, color: { argb: "FFCC0000" } };
        }
      }
      currentRow += 1;
    }

    // Department subtotal row (Cols 1-3 merged, Cols 1-17 filled blue, Col 18 left white)
    const subRow = sheet.getRow(currentRow);
    subRow.height = 20;
    subRow.values = [
      group.subtotalLabel,
      null,
      null,
      group.subtotal.baseSalary,
      null,
      null,
      group.subtotal.dailyWageTotal,
      group.subtotal.ot1x,
      group.subtotal.ot15x,
      group.subtotal.ot2x,
      group.subtotal.housing,
      group.subtotal.phone,
      group.subtotal.license,
      group.subtotal.incomeTotal,
      group.subtotal.sso,
      group.subtotal.loan,
      group.subtotal.netPay,
      null,
    ];
    sheet.mergeCells(`A${currentRow}:C${currentRow}`);
    for (let c = 1; c <= 18; c += 1) {
      const cell = subRow.getCell(c);
      cell.font = { name: "Tahoma", size: 9, bold: true };
      cell.border = THIN_BORDER;
      cell.alignment = { horizontal: "right", vertical: "middle" };
      if (c <= 17) {
        cell.fill = SUBTOTAL_FILL;
      }
      if (c >= 4 && c <= 17 && c !== 5 && c !== 6) {
        cell.numFmt = MONEY_FORMAT;
      }
    }
    currentRow += 1;
  }

  // Grand summary 3 lines at bottom right (Cols O..P labels, Col Q amounts)
  const totalNetRowIdx = currentRow;
  sheet.mergeCells(`O${totalNetRowIdx}:P${totalNetRowIdx}`);
  sheet.getCell(`O${totalNetRowIdx}`).value = "รวมจ่ายเงินสุทธิ";
  sheet.getCell(`O${totalNetRowIdx}`).font = { name: "Tahoma", size: 10, bold: true };
  sheet.getCell(`O${totalNetRowIdx}`).alignment = { horizontal: "left", vertical: "middle" };
  sheet.getCell(`Q${totalNetRowIdx}`).value = model.grandTotalNetPay;
  sheet.getCell(`Q${totalNetRowIdx}`).font = { name: "Tahoma", size: 10, bold: true };
  sheet.getCell(`Q${totalNetRowIdx}`).alignment = { horizontal: "right", vertical: "middle" };
  sheet.getCell(`Q${totalNetRowIdx}`).numFmt = MONEY_FORMAT;
  sheet.getRow(totalNetRowIdx).height = 20;

  const cashRowIdx = currentRow + 1;
  sheet.mergeCells(`O${cashRowIdx}:P${cashRowIdx}`);
  sheet.getCell(`O${cashRowIdx}`).value = "หักยอดเงินสด,จ่ายแล้ว =";
  sheet.getCell(`O${cashRowIdx}`).font = { name: "Tahoma", size: 10, bold: true, color: { argb: "FFCC0000" } };
  sheet.getCell(`O${cashRowIdx}`).alignment = { horizontal: "left", vertical: "middle" };
  sheet.getCell(`Q${cashRowIdx}`).value = model.cashDeductedTotal;
  sheet.getCell(`Q${cashRowIdx}`).font = { name: "Tahoma", size: 10, bold: true, color: { argb: "FFCC0000" } };
  sheet.getCell(`Q${cashRowIdx}`).alignment = { horizontal: "right", vertical: "middle" };
  sheet.getCell(`Q${cashRowIdx}`).numFmt = MONEY_FORMAT;
  sheet.getRow(cashRowIdx).height = 20;

  const directRowIdx = currentRow + 2;
  sheet.mergeCells(`O${directRowIdx}:P${directRowIdx}`);
  sheet.getCell(`O${directRowIdx}`).value = "ยอดจ่ายตรงPayroll";
  sheet.getCell(`Q${directRowIdx}`).value = model.directPayrollTotal;
  sheet.getCell(`Q${directRowIdx}`).numFmt = MONEY_FORMAT;
  for (let c = 15; c <= 17; c += 1) {
    const cell = sheet.getRow(directRowIdx).getCell(c);
    cell.font = { name: "Tahoma", size: 10, bold: true };
    cell.fill = YELLOW_FILL;
    cell.border = {
      top: { style: "thin", color: { argb: "FF000000" } },
      bottom: { style: "double", color: { argb: "FF000000" } },
    };
    cell.alignment = { horizontal: c === 17 ? "right" : "left", vertical: "middle" };
  }
  sheet.getRow(directRowIdx).height = 22;

  sheet.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 },
  };
  sheet.views = [{ state: "frozen", ySplit: 4 }];
  return workbook;
}

function pdfHeaderCell(text: string, options: Record<string, unknown> = {}) {
  return {
    text,
    bold: true,
    alignment: "center",
    fontSize: 7.2,
    ...options,
  };
}

function pdfCell(text: string, options: Record<string, unknown> = {}) {
  return {
    text,
    fontSize: 7.5,
    ...options,
  };
}

/** Builds the PDFMake definition for the 18-column grouped TJARUSCH_PAYROLL landscape A4 report. */
export function createPayrollSummarySheetPdfDefinition(
  payroll: Payroll,
  options: SummarySheetBuildOptions = {},
) {
  const model = buildPayrollSummarySheetModel(payroll, options);

  const headerRow1 = [
    pdfHeaderCell("ลำดับ", { rowSpan: 3, margin: [0, 12, 0, 0] }),
    pdfHeaderCell("รหัส", { rowSpan: 3, margin: [0, 12, 0, 0] }),
    pdfHeaderCell("ชื่อ - นามสกุล", { rowSpan: 3, margin: [0, 12, 0, 0] }),
    pdfHeaderCell("รายการเงินได้", { colSpan: 10 }),
    "", "", "", "", "", "", "", "", "",
    pdfHeaderCell("", {}),
    pdfHeaderCell("รายการหัก", { colSpan: 2 }),
    "",
    pdfHeaderCell("จ่ายเงินสุทธิ", { rowSpan: 3, margin: [0, 12, 0, 0] }),
    pdfHeaderCell("หมายเหตุ", { rowSpan: 3, margin: [0, 12, 0, 0] }),
  ];

  const headerRow2 = [
    "", "", "",
    pdfHeaderCell("เงินเดือน", { rowSpan: 2, margin: [0, 7, 0, 0] }),
    pdfHeaderCell("ค่าแรงรายวัน", { colSpan: 3 }),
    "", "",
    pdfHeaderCell("ค่าล่วงเวลา OT", { colSpan: 3 }),
    "", "",
    pdfHeaderCell("ค่าที่พัก", { rowSpan: 2, margin: [0, 7, 0, 0] }),
    pdfHeaderCell("ค่า\nโทรศัพท์", { rowSpan: 2, margin: [0, 3, 0, 0] }),
    pdfHeaderCell("ค่าใบกว", { rowSpan: 2, margin: [0, 7, 0, 0] }),
    pdfHeaderCell("รวมรายได้", { rowSpan: 2, margin: [0, 7, 0, 0] }),
    pdfHeaderCell("ประกัน\nสังคม", { rowSpan: 2, margin: [0, 3, 0, 0] }),
    pdfHeaderCell("กองทุนกู้\nยืม", { rowSpan: 2, margin: [0, 3, 0, 0] }),
    "", "",
  ];

  const headerRow3 = [
    "", "", "", "",
    pdfHeaderCell("วันละ"),
    pdfHeaderCell("จน.วันที่\nทำงาน"),
    pdfHeaderCell("จำนวน"),
    pdfHeaderCell("OT x1"),
    pdfHeaderCell("OT x1.5"),
    pdfHeaderCell("OT x2"),
    "", "", "", "", "", "", "", "",
  ];

  const body: unknown[][] = [headerRow1, headerRow2, headerRow3];

  for (const group of model.groups) {
    const groupHasOt2 = group.rows.some((r) => r.ot2x > 0);
    for (const entry of group.rows) {
      const cashColor = entry.isCash ? { color: "#cc0000" } : {};
      body.push([
        pdfCell(String(entry.seq), { alignment: "right" }),
        pdfCell(entry.displayCode, { alignment: "left" }),
        pdfCell(entry.fullName, { fillColor: "#d9ead3", alignment: "left" }),
        pdfCell(formatSummaryNumber(entry.baseSalary), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.dailyRate), { alignment: "right" }),
        pdfCell(entry.workingDays ? String(entry.workingDays) : "", { alignment: "right" }),
        pdfCell(
          entry.dailyWageTotal > 0
            ? formatSummaryNumber(entry.dailyWageTotal)
            : (shouldShowDailyZero(entry) ? "0.00" : ""),
          { alignment: "right" },
        ),
        pdfCell(formatSummaryNumber(entry.ot1x), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.ot15x), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.ot2x), {
          alignment: "right",
          ...(!groupHasOt2 && !entry.ot2x ? { fillColor: "#b7b7b7" } : {}),
        }),
        pdfCell(formatSummaryNumber(entry.housing), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.phone), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.license), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.incomeTotal, true), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.sso), { alignment: "center" }),
        pdfCell(formatSummaryNumber(entry.loan), { alignment: "right" }),
        pdfCell(formatSummaryNumber(entry.netPay, true), { alignment: "right", ...cashColor }),
        pdfCell(entry.remark, { alignment: "right", ...cashColor }),
      ]);
    }

    // Department subtotal row (Cols 1-3 merged, Cols 1-17 filled blue, Col 18 white)
    const subOpts = { bold: true, fillColor: "#cfe2f3", alignment: "right" };
    body.push([
      pdfCell(group.subtotalLabel, { colSpan: 3, bold: true, fillColor: "#cfe2f3", alignment: "right" }),
      "",
      "",
      pdfCell(formatSummaryNumber(group.subtotal.baseSalary, true), subOpts),
      pdfCell("", { fillColor: "#cfe2f3" }),
      pdfCell("", { fillColor: "#cfe2f3" }),
      pdfCell(formatSummaryNumber(group.subtotal.dailyWageTotal, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.ot1x, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.ot15x, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.ot2x, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.housing, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.phone, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.license, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.incomeTotal, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.sso, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.loan, true), subOpts),
      pdfCell(formatSummaryNumber(group.subtotal.netPay, true), subOpts),
      pdfCell("", {}),
    ]);
  }

  // Grand summary 3 footer rows inside the 18-column table so totals align strictly under จ่ายเงินสุทธิ
  const noBorder = [false, false, false, false];
  const emptySpan14 = new Array(13).fill("");

  body.push([
    { text: "", colSpan: 14, border: noBorder },
    ...emptySpan14,
    { text: "รวมจ่ายเงินสุทธิ", colSpan: 2, bold: true, fontSize: 7.5, alignment: "left", border: noBorder, margin: [0, 3, 0, 1] },
    "",
    { text: formatSummaryNumber(model.grandTotalNetPay, true), bold: true, fontSize: 7.5, alignment: "right", border: noBorder, margin: [0, 3, 0, 1] },
    { text: "", border: noBorder },
  ]);

  body.push([
    { text: "", colSpan: 14, border: noBorder },
    ...emptySpan14,
    { text: "หักยอดเงินสด,จ่ายแล้ว =", colSpan: 2, bold: true, fontSize: 7.5, color: "#cc0000", alignment: "left", border: noBorder, margin: [0, 1, 0, 1] },
    "",
    { text: formatSummaryNumber(model.cashDeductedTotal, true), bold: true, fontSize: 7.5, color: "#cc0000", alignment: "right", border: noBorder, margin: [0, 1, 0, 1] },
    { text: "", border: noBorder },
  ]);

  body.push([
    { text: "", colSpan: 14, border: noBorder },
    ...emptySpan14,
    { text: "ยอดจ่ายตรงPayroll", colSpan: 2, bold: true, fontSize: 7.5, fillColor: "#ffc000", alignment: "left", border: [false, true, false, true], margin: [0, 2, 0, 2] },
    "",
    { text: formatSummaryNumber(model.directPayrollTotal, true), bold: true, fontSize: 7.5, fillColor: "#ffc000", alignment: "right", border: [false, true, false, true], margin: [0, 2, 0, 2] },
    { text: "", border: noBorder },
  ]);

  return {
    pageSize: "A4",
    pageOrientation: "landscape",
    pageMargins: [14, 16, 14, 16],
    defaultStyle: { font: "NotoSansThai", fontSize: 7.5, color: "#111827" },
    content: [
      {
        text: model.title,
        bold: true,
        fontSize: 10.5,
        alignment: "center",
        margin: [0, 0, 0, 5],
      },
      {
        table: {
          headerRows: 3,
          dontBreakRows: true,
          widths: [19, 25, "*", 41, 31, 34, 34, 30, 36, 36, 35, 34, 35, 42, 42, 46, 44, 32],
          body,
        },
        layout: {
          hLineWidth: (i: number, node: { table: { body: unknown[][] } }) =>
            i === node.table.body.length ? 1.5 : 0.6,
          vLineWidth: () => 0.6,
          hLineColor: () => "#222222",
          vLineColor: () => "#222222",
          paddingLeft: () => 2.5,
          paddingRight: () => 2.5,
          paddingTop: () => 2.2,
          paddingBottom: () => 2.2,
        },
      },
    ],
  };
}

/** Creates the 18-column grouped TJARUSCH_PAYROLL PDF buffer (.pdf). */
export async function createPayrollSummarySheetPdf(
  payroll: Payroll,
  options: SummarySheetBuildOptions = {},
): Promise<Buffer> {
  return createPdfMakeBuffer(createPayrollSummarySheetPdfDefinition(payroll, options));
}
