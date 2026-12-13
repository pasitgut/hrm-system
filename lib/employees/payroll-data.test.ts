import { describe, expect, it } from "vitest";
import { createDefaultEmployeePayrollData, normalizeEmployeePayrollData } from "./payroll-data";

describe("employee payroll data normalization", () => {
  it("includes SYS001 กองทุนประกันสังคม in default deduction items", () => {
    const defaults = createDefaultEmployeePayrollData();
    const ssoItem = defaults.deductionItems.find((item) => item.code === "SYS001");

    expect(ssoItem).toEqual({
      code: "SYS001",
      label: "กองทุนประกันสังคม",
      amount: 0,
      unit: "period",
      enabled: false,
    });
  });

  it("backfills SYS001 กองทุนประกันสังคม for legacy 7-item deduction arrays while preserving saved and custom items", () => {
    const normalized = normalizeEmployeePayrollData({
      deductionItems: [
        { code: "DDT003", label: "ลางาน", amount: 500, unit: "day", enabled: true },
        { code: "DDT004", label: "มาสาย", amount: 0, unit: "period", enabled: true },
        { code: "DDT005", label: "ขาดงาน", amount: 0, unit: "period", enabled: true },
        { code: "SYSWELFARE", label: "กองทุนสงเคราะห์ลูกจ้าง", amount: 0, unit: "period", enabled: false },
        { code: "SYS002", label: "ภาษี", amount: 1200, unit: "period", enabled: true },
        { code: "DDT006", label: "กองทุนสำรองเลี้ยงชีพ", amount: 0, unit: "period", enabled: false },
        { code: "DDT009", label: "กองทุนกู้ยืม", amount: 300, unit: "period", enabled: true },
        { code: "CUSTOM01", label: "หักอื่นๆ", amount: 250, unit: "time", enabled: true },
      ],
    });

    expect(normalized.deductionItems.map((item) => item.code)).toEqual([
      "DDT003",
      "DDT004",
      "DDT005",
      "SYSWELFARE",
      "SYS001",
      "SYS002",
      "DDT006",
      "DDT009",
      "CUSTOM01",
    ]);
    expect(normalized.deductionItems.find((item) => item.code === "SYS001")).toEqual({
      code: "SYS001",
      label: "กองทุนประกันสังคม",
      amount: 0,
      unit: "period",
      enabled: false,
    });
    expect(normalized.deductionItems.find((item) => item.code === "DDT003")).toEqual({
      code: "DDT003",
      label: "ลางาน",
      amount: 500,
      unit: "day",
      enabled: true,
    });
    expect(normalized.deductionItems.find((item) => item.code === "SYS002")).toEqual({
      code: "SYS002",
      label: "ภาษี",
      amount: 1200,
      unit: "period",
      enabled: true,
    });
    expect(normalized.deductionItems.find((item) => item.code === "CUSTOM01")).toEqual({
      code: "CUSTOM01",
      label: "หักอื่นๆ",
      amount: 250,
      unit: "time",
      enabled: true,
    });
  });

  it("maps legacy social_security and SSO aliases to SYS001 without duplicating rows", () => {
    const fromAlias = normalizeEmployeePayrollData({
      deductionItems: [
        { code: "social_security", label: "ประกันสังคม", amount: 750, unit: "period", enabled: true },
      ],
    });
    expect(fromAlias.deductionItems.filter((item) => item.code === "SYS001")).toEqual([
      { code: "SYS001", label: "ประกันสังคม", amount: 750, unit: "period", enabled: true },
    ]);

    const fromSso = normalizeEmployeePayrollData({
      deductionItems: [
        { code: "SSO", label: "กองทุนประกันสังคม", amount: 875, unit: "period", enabled: true },
      ],
    });
    expect(fromSso.deductionItems.filter((item) => item.code === "SYS001")).toEqual([
      { code: "SYS001", label: "กองทุนประกันสังคม", amount: 875, unit: "period", enabled: true },
    ]);
  });

  it("provides defaults and validates dailyRate, paymentMethod, hideCodeInSummary, and defaultRemark", () => {
    const defaults = createDefaultEmployeePayrollData();
    expect(defaults.dailyRate).toBe(0);
    expect(defaults.paymentMethod).toBe("auto");
    expect(defaults.hideCodeInSummary).toBe(false);
    expect(defaults.defaultRemark).toBe("");

    const invalidFallback = normalizeEmployeePayrollData({
      dailyRate: -100,
      paymentMethod: "crypto",
      hideCodeInSummary: "yes",
      defaultRemark: "   ",
    });
    expect(invalidFallback.dailyRate).toBe(0);
    expect(invalidFallback.paymentMethod).toBe("auto");
    expect(invalidFallback.hideCodeInSummary).toBe(false);
    expect(invalidFallback.defaultRemark).toBe("");

    const valid = normalizeEmployeePayrollData({
      dailyRate: 650,
      paymentMethod: "cash",
      hideCodeInSummary: true,
      defaultRemark: "  จ่ายเงินสดหน้าไซต์  ",
    });
    expect(valid.dailyRate).toBe(650);
    expect(valid.paymentMethod).toBe("cash");
    expect(valid.hideCodeInSummary).toBe(true);
    expect(valid.defaultRemark).toBe("จ่ายเงินสดหน้าไซต์");

    const transfer = normalizeEmployeePayrollData({ paymentMethod: "transfer" });
    expect(transfer.paymentMethod).toBe("transfer");
  });
});
