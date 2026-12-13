import { filterAndSortPayrollRows, type PayrollReportFilterOptions } from "./filter";
import type { Payroll, PayrollRow } from "./types";

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export type SummarySheetBuildOptions = PayrollReportFilterOptions & {
  reportTitle?: string;
  departmentOrder?: string[];
};

export type SummarySheetEmployeeEntry = {
  employeeId: string;
  seq: number;
  code: string;
  displayCode: string;
  fullName: string;
  department: string;
  baseSalary: number;
  dailyRate: number;
  workingDays: number | null;
  dailyWageTotal: number;
  isDailyEmployee: boolean;
  ot1x: number;
  ot15x: number;
  ot2x: number;
  housing: number;
  phone: number;
  license: number;
  incomeTotal: number;
  sso: number;
  loan: number;
  netPay: number;
  remark: string;
  isCash: boolean;
  hasBlockingIssue: boolean;
  unmappedIncomeTotal: number;
  unmappedDeductionTotal: number;
};

export type SummarySheetTotals = {
  baseSalary: number;
  dailyWageTotal: number;
  ot1x: number;
  ot15x: number;
  ot2x: number;
  housing: number;
  phone: number;
  license: number;
  incomeTotal: number;
  sso: number;
  loan: number;
  netPay: number;
};

export type SummarySheetDepartmentGroup = {
  department: string;
  subtotalLabel: string;
  rows: SummarySheetEmployeeEntry[];
  subtotal: SummarySheetTotals;
};

export type PayrollSummarySheetModel = {
  title: string;
  sheetName: string;
  periodSlug: string;
  groups: SummarySheetDepartmentGroup[];
  departmentNames: string[];
  grandTotalNetPay: number;
  cashDeductedTotal: number;
  directPayrollTotal: number;
  totalEmployees: number;
  incompleteCount: number;
  unmappedRowCount: number;
};

function emptyTotals(): SummarySheetTotals {
  return {
    baseSalary: 0,
    dailyWageTotal: 0,
    ot1x: 0,
    ot15x: 0,
    ot2x: 0,
    housing: 0,
    phone: 0,
    license: 0,
    incomeTotal: 0,
    sso: 0,
    loan: 0,
    netPay: 0,
  };
}

function addTotals(acc: SummarySheetTotals, row: SummarySheetEmployeeEntry) {
  acc.baseSalary = money(acc.baseSalary + row.baseSalary);
  acc.dailyWageTotal = money(acc.dailyWageTotal + row.dailyWageTotal);
  acc.ot1x = money(acc.ot1x + row.ot1x);
  acc.ot15x = money(acc.ot15x + row.ot15x);
  acc.ot2x = money(acc.ot2x + row.ot2x);
  acc.housing = money(acc.housing + row.housing);
  acc.phone = money(acc.phone + row.phone);
  acc.license = money(acc.license + row.license);
  acc.incomeTotal = money(acc.incomeTotal + row.incomeTotal);
  acc.sso = money(acc.sso + row.sso);
  acc.loan = money(acc.loan + row.loan);
  acc.netPay = money(acc.netPay + row.netPay);
}

function formatDepartmentSubtotalLabel(dept: string): string {
  const trimmed = dept.trim();
  if (!trimmed || trimmed === "ไม่ระบุแผนก") return "ไม่ระบุแผนก";
  return trimmed.startsWith("แผนก") ? trimmed : `แผนก${trimmed}`;
}

function formatDisplayName(row: PayrollRow): string {
  const prefix = (row.prefix || "").trim();
  const name = row.name.trim();
  if (!prefix) return name;
  return name.startsWith(prefix) ? name : `${prefix}${name}`;
}

function defaultDepartmentBucket(name: string): number {
  if (name === "ไม่ระบุแผนก") return 4;
  if (name.includes("ช่างตรวจ")) return 0;
  if (name.includes("ออฟฟิศ")) return 1;
  if (name.includes("บริหาร")) return 3;
  return 2;
}

export function orderDepartments(depts: string[], customOrder?: string[]): string[] {
  const remaining = new Set(depts);
  const ordered: string[] = [];

  if (Array.isArray(customOrder)) {
    for (const rawName of customOrder) {
      const trimmed = rawName.trim();
      if (trimmed && remaining.has(trimmed)) {
        ordered.push(trimmed);
        remaining.delete(trimmed);
      }
    }
  }

  const rest = [...remaining].sort((a, b) => {
    const bucketDiff = defaultDepartmentBucket(a) - defaultDepartmentBucket(b);
    return bucketDiff !== 0 ? bucketDiff : a.localeCompare(b, "th-TH");
  });
  return [...ordered, ...rest];
}

export function shouldShowDailyZero(entry: SummarySheetEmployeeEntry): boolean {
  return entry.dailyWageTotal === 0 && (entry.isDailyEmployee || entry.dailyRate > 0) && entry.baseSalary === 0;
}

export function formatSummaryNumber(value: number, showZero = false): string {
  if (!showZero && value === 0) return "";
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Builds the grouped department payroll summary model matching the TJARUSCH_PAYROLL_YYYY-MM-01 layout.
 * Client-safe: contains no Node/ExcelJS/PDFMake imports.
 */
export function buildPayrollSummarySheetModel(
  payroll: Payroll,
  options: SummarySheetBuildOptions = {},
): PayrollSummarySheetModel {
  const mm = String(payroll.month).padStart(2, "0");
  const periodSlug = `${payroll.year}-${mm}-01`;
  const customTitle = (options.reportTitle || payroll.workflow?.settings?.reportTitle || "").trim();
  const title = customTitle || `TJARUSCH_PAYROLL_${periodSlug}`;
  const sheetName = `TJARUSCH_PAYROLL_${payroll.year}-${mm}`;

  const sortedRows = filterAndSortPayrollRows(payroll.rows, options);
  const groupedMap = new Map<string, PayrollRow[]>();
  for (const row of sortedRows) {
    const dept = (row.department || "").trim() || "ไม่ระบุแผนก";
    const list = groupedMap.get(dept) ?? [];
    list.push(row);
    groupedMap.set(dept, list);
  }

  const departmentOrder = options.departmentOrder ?? payroll.workflow?.settings?.departmentOrder;
  const orderedDepts = orderDepartments([...groupedMap.keys()], departmentOrder);
  let seq = 0;
  let grandTotalNetPay = 0;
  let cashDeductedTotal = 0;
  let incompleteCount = 0;
  let unmappedRowCount = 0;

  const groups: SummarySheetDepartmentGroup[] = orderedDepts.map((department) => {
    const deptRows = groupedMap.get(department)!;
    const subtotal = emptyTotals();
    const entries: SummarySheetEmployeeEntry[] = deptRows.map((row) => {
      seq += 1;
      const isCash = row.paymentMethod === "cash";
      const baseSalary = money(row.incomeBreakdown?.INT001 ?? row.baseSalary ?? 0);
      const dailyRate = money(row.dailyRate ?? 0);
      const dailyWageTotal = money(row.dailyWageTotal ?? 0);
      const ot1x = money(row.ot1xAmount ?? 0);
      const ot15x = money(row.weekdayOtAmount ?? 0);
      const ot2x = money(row.holidayOtAmount ?? 0);
      const housing = money(row.incomeBreakdown?.INT19 ?? 0);
      const phone = money(row.incomeBreakdown?.Tel ?? 0);
      const license = money(row.incomeBreakdown?.license ?? 0);
      const sheetIncomeSum = money(baseSalary + dailyWageTotal + ot1x + ot15x + ot2x + housing + phone + license);
      const incomeTotal = money(row.incomeTotal ?? sheetIncomeSum);
      const sso = money(row.deductionBreakdown?.SYS001 ?? row.socialSecurityAmount ?? 0);
      const loan = money(row.deductionBreakdown?.DDT009 ?? 0);
      const sheetDeductionSum = money(sso + loan);
      const deductionTotal = money(row.deductionTotal ?? sheetDeductionSum);
      const netPay = money(row.netPay ?? (incomeTotal - deductionTotal));
      const remark = row.remark || (isCash ? "เงินสด" : "");
      const hasBlockingIssue = Boolean(row.hasBlockingIssue || row.netPay == null);
      if (hasBlockingIssue) incompleteCount += 1;

      const unmappedIncomeTotal = row.incomeTotal != null ? money(row.incomeTotal - sheetIncomeSum) : 0;
      const unmappedDeductionTotal = row.deductionTotal != null ? money(row.deductionTotal - sheetDeductionSum) : 0;
      if (Math.abs(unmappedIncomeTotal) > 0.01 || Math.abs(unmappedDeductionTotal) > 0.01) {
        unmappedRowCount += 1;
      }

      const entry: SummarySheetEmployeeEntry = {
        employeeId: row.employeeId,
        seq,
        code: row.code,
        displayCode: row.hideCodeInSummary || !row.code.trim() ? "" : row.code,
        fullName: formatDisplayName(row),
        department,
        baseSalary,
        dailyRate,
        workingDays: row.workingDays ?? null,
        dailyWageTotal,
        isDailyEmployee: Boolean(row.isDailyEmployee),
        ot1x,
        ot15x,
        ot2x,
        housing,
        phone,
        license,
        incomeTotal,
        sso,
        loan,
        netPay,
        remark,
        isCash,
        hasBlockingIssue,
        unmappedIncomeTotal,
        unmappedDeductionTotal,
      };
      addTotals(subtotal, entry);
      grandTotalNetPay = money(grandTotalNetPay + netPay);
      if (isCash) cashDeductedTotal = money(cashDeductedTotal + netPay);
      return entry;
    });

    return {
      department,
      subtotalLabel: formatDepartmentSubtotalLabel(department),
      rows: entries,
      subtotal,
    };
  });

  return {
    title,
    sheetName,
    periodSlug,
    groups,
    departmentNames: orderedDepts,
    grandTotalNetPay,
    cashDeductedTotal,
    directPayrollTotal: money(grandTotalNetPay - cashDeductedTotal),
    totalEmployees: sortedRows.length,
    incompleteCount,
    unmappedRowCount,
  };
}
