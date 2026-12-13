import type { PayrollRow } from "./types";

export type PayrollReportFilterOptions = {
  departments?: string[];
  employeeId?: string;
  sortBy?: "code" | "name" | "department";
  filingType?: "normal" | "additional";
};

function compareCodeThenName(left: PayrollRow, right: PayrollRow): number {
  const leftCode = left.code.trim();
  const rightCode = right.code.trim();
  if (leftCode && rightCode) {
    const codeDiff = leftCode.localeCompare(rightCode, "th-TH", { numeric: true, sensitivity: "base" });
    if (codeDiff !== 0) return codeDiff;
  } else if (leftCode !== rightCode) {
    return leftCode ? -1 : 1;
  }
  return left.name.localeCompare(right.name, "th-TH", { sensitivity: "base" });
}

export function filterAndSortPayrollRows(
  rows: PayrollRow[],
  options: PayrollReportFilterOptions = {},
): PayrollRow[] {
  const deptSet = options.departments && options.departments.length > 0
    ? new Set(options.departments.map((item) => item.trim()).filter(Boolean))
    : null;

  const filtered = rows.filter((row) => {
    if (options.employeeId && row.employeeId !== options.employeeId) return false;
    if (deptSet && !deptSet.has(row.department || "ไม่ระบุแผนก")) return false;
    return true;
  });

  const sortBy = options.sortBy ?? "code";
  return [...filtered].sort((left, right) => {
    if (sortBy === "name") {
      return left.name.localeCompare(right.name, "th-TH", { sensitivity: "base" })
        || compareCodeThenName(left, right);
    }
    if (sortBy === "department") {
      return (left.department || "").localeCompare(right.department || "", "th-TH", { sensitivity: "base" })
        || compareCodeThenName(left, right);
    }
    return compareCodeThenName(left, right);
  });
}
