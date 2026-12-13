export type PayrollValueUnit = "period" | "day" | "hour" | "time";

export type EmployeePayrollItem = {
  code: string;
  label: string;
  amount: number;
  unit: PayrollValueUnit;
  enabled: boolean;
};

export type EmployeePayrollPaymentMethod = "auto" | "transfer" | "cash";

export type EmployeePayrollData = {
  bankName: string;
  bankBranch: string;
  accountName: string;
  accountNumber: string;
  taxCondition: "withhold" | "no_withholding";
  payslipLanguage: "th" | "en";
  doNotPrintPayslip: boolean;
  socialSecurityEnabled: boolean;
  dailyRate: number;
  paymentMethod: EmployeePayrollPaymentMethod;
  hideCodeInSummary: boolean;
  defaultRemark: string;
  incomeItems: EmployeePayrollItem[];
  deductionItems: EmployeePayrollItem[];
};

export const PAYROLL_VALUE_UNITS: { id: PayrollValueUnit; label: string }[] = [
  { id: "period", label: "งวด" },
  { id: "day", label: "วัน" },
  { id: "hour", label: "ชั่วโมง" },
  { id: "time", label: "ครั้ง" },
];

const DEFAULT_INCOME_ITEMS: EmployeePayrollItem[] = [
  { code: "INT002", label: "ค่าล่วงเวลา", amount: 0, unit: "period", enabled: false },
  { code: "INT003", label: "เบี้ยขยัน", amount: 0, unit: "period", enabled: false },
  { code: "INT008", label: "ค่าตอบแทน", amount: 0, unit: "period", enabled: false },
  { code: "INT1801001", label: "โบนัส", amount: 0, unit: "period", enabled: false },
  { code: "INT19", label: "ค่าที่พักอาศัย", amount: 0, unit: "period", enabled: true },
  { code: "license", label: "ค่าใบประกอบวิชาชีพ", amount: 0, unit: "period", enabled: true },
  { code: "Tel", label: "ค่าโทรศัพท์", amount: 0, unit: "period", enabled: true },
];

const DEFAULT_DEDUCTION_ITEMS: EmployeePayrollItem[] = [
  { code: "DDT003", label: "ลางาน", amount: 0, unit: "period", enabled: true },
  { code: "DDT004", label: "มาสาย", amount: 0, unit: "period", enabled: true },
  { code: "DDT005", label: "ขาดงาน", amount: 0, unit: "period", enabled: true },
  { code: "SYSWELFARE", label: "กองทุนสงเคราะห์ลูกจ้าง", amount: 0, unit: "period", enabled: false },
  { code: "SYS001", label: "กองทุนประกันสังคม", amount: 0, unit: "period", enabled: false },
  { code: "SYS002", label: "ภาษี", amount: 0, unit: "period", enabled: false },
  { code: "DDT006", label: "กองทุนสำรองเลี้ยงชีพ", amount: 0, unit: "period", enabled: false },
  { code: "DDT009", label: "กองทุนกู้ยืม", amount: 0, unit: "period", enabled: false },
];

export function createDefaultEmployeePayrollData(): EmployeePayrollData {
  return {
    bankName: "",
    bankBranch: "",
    accountName: "",
    accountNumber: "",
    taxCondition: "withhold",
    payslipLanguage: "th",
    doNotPrintPayslip: false,
    socialSecurityEnabled: true,
    dailyRate: 0,
    paymentMethod: "auto",
    hideCodeInSummary: false,
    defaultRemark: "",
    incomeItems: DEFAULT_INCOME_ITEMS.map((item) => ({ ...item })),
    deductionItems: DEFAULT_DEDUCTION_ITEMS.map((item) => ({ ...item })),
  };
}

function normalizeItems(value: unknown, defaults: EmployeePayrollItem[]): EmployeePayrollItem[] {
  if (!Array.isArray(value)) return defaults.map((item) => ({ ...item }));
  const aliases: Record<string, string> = {
    leave: "DDT003",
    late: "DDT004",
    absence: "DDT005",
    SSO: "SYS001",
    social_security: "SYS001",
    tax: "SYS002",
    provident_fund: "DDT006",
    loan: "DDT009",
  };
  const defaultCodes = new Set(defaults.map((item) => item.code));
  const savedByCode = new Map<string, EmployeePayrollItem>();
  const customItems: EmployeePayrollItem[] = [];

  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.code !== "string" || typeof row.label !== "string") continue;
    const code = aliases[row.code] ?? row.code;
    const defaultItem = defaults.find((entry) => entry.code === code);
    const unit = PAYROLL_VALUE_UNITS.some((option) => option.id === row.unit)
      ? row.unit as PayrollValueUnit
      : defaultItem?.unit ?? "period";
    const normalizedItem: EmployeePayrollItem = {
      code,
      label: row.label,
      amount: typeof row.amount === "number" && Number.isFinite(row.amount) ? row.amount : defaultItem?.amount ?? 0,
      unit,
      enabled: typeof row.enabled === "boolean" ? row.enabled : defaultItem?.enabled ?? false,
    };

    if (defaultCodes.has(code)) {
      if (!savedByCode.has(code)) savedByCode.set(code, normalizedItem);
    } else {
      customItems.push(normalizedItem);
    }
  }

  if (savedByCode.size === 0 && customItems.length === 0) {
    return defaults.map((item) => ({ ...item }));
  }

  return [
    ...defaults.map((defaultItem) => savedByCode.get(defaultItem.code) ?? { ...defaultItem }),
    ...customItems,
  ];
}

export function normalizeEmployeePayrollData(value: unknown): EmployeePayrollData {
  const defaults = createDefaultEmployeePayrollData();
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  const data = value as Record<string, unknown>;
  return {
    bankName: typeof data.bankName === "string" ? data.bankName : defaults.bankName,
    bankBranch: typeof data.bankBranch === "string" ? data.bankBranch : defaults.bankBranch,
    accountName: typeof data.accountName === "string" ? data.accountName : defaults.accountName,
    accountNumber: typeof data.accountNumber === "string" ? data.accountNumber : defaults.accountNumber,
    taxCondition: data.taxCondition === "no_withholding" ? "no_withholding" : defaults.taxCondition,
    payslipLanguage: data.payslipLanguage === "en" ? "en" : defaults.payslipLanguage,
    doNotPrintPayslip: typeof data.doNotPrintPayslip === "boolean" ? data.doNotPrintPayslip : defaults.doNotPrintPayslip,
    socialSecurityEnabled: typeof data.socialSecurityEnabled === "boolean" ? data.socialSecurityEnabled : defaults.socialSecurityEnabled,
    dailyRate: typeof data.dailyRate === "number" && Number.isFinite(data.dailyRate) && data.dailyRate >= 0
      ? data.dailyRate
      : defaults.dailyRate,
    paymentMethod: data.paymentMethod === "transfer" || data.paymentMethod === "cash"
      ? data.paymentMethod
      : defaults.paymentMethod,
    hideCodeInSummary: typeof data.hideCodeInSummary === "boolean" ? data.hideCodeInSummary : defaults.hideCodeInSummary,
    defaultRemark: typeof data.defaultRemark === "string" ? data.defaultRemark.trim().slice(0, 200) : defaults.defaultRemark,
    incomeItems: normalizeItems(data.incomeItems, defaults.incomeItems),
    deductionItems: normalizeItems(data.deductionItems, defaults.deductionItems),
  };
}
