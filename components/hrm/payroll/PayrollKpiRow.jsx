"use client";

import {
  RiAlertLine,
  RiBankLine,
  RiGovernmentLine,
  RiMoneyDollarCircleLine,
  RiTeamLine,
} from "@remixicon/react";
import { MetricStrip } from "@/components/hrm/common";
import { formatCompactBaht, formatThaiDate } from "./payrollFormat";

export function PayrollKpiRow({ payroll, loading = false, onlyNeedsReview = false, onToggleReviewFilter }) {
  const summary = payroll?.summary;
  const employeeCount = summary?.employeeCount ?? 0;
  const newHireCount = summary?.newHireCount ?? 0;
  const offboardedCount = summary?.offboardedCount ?? 0;

  const grossSubtext = summary?.grossChangePercent != null
    ? `${summary.grossChangePercent >= 0 ? "+" : ""}${summary.grossChangePercent}% จากเดือนก่อน`
    : "ไม่มีข้อมูลงวดก่อน";

  const reviewCount = summary?.reviewCount ?? 0;
  const blockingCount = summary?.blockingCount ?? 0;
  const reviewSubtext = blockingCount > 0
    ? `ข้อมูลไม่ครบ ${blockingCount} รายการ`
    : reviewCount > 0
      ? "ต้องยืนยันก่อนส่งอนุมัติ"
      : "ตรวจสอบครบแล้ว";

  return (
    <MetricStrip
      label="สรุปตัวเลขสำคัญประจำงวด"
      size="lg"
      items={[
        {
          icon: RiTeamLine,
          tone: "info",
          label: "พนักงานในงวด",
          value: loading ? "—" : employeeCount.toLocaleString("th-TH"),
          hint: loading ? "กำลังคำนวณ…" : `เข้าใหม่ ${newHireCount} · ออก ${offboardedCount}`,
        },
        {
          icon: RiMoneyDollarCircleLine,
          tone: "success",
          label: "รวมเงินได้ (Gross)",
          value: loading ? "—" : formatCompactBaht(summary?.grossTotal ?? 0),
          hint: loading ? "…" : grossSubtext,
          hintClassName: summary?.grossChangePercent != null && summary.grossChangePercent > 0
            ? "text-status-success"
            : summary?.grossChangePercent != null && summary.grossChangePercent < 0
              ? "text-status-danger"
              : undefined,
        },
        {
          icon: RiGovernmentLine,
          tone: "neutral",
          label: "ภาษี + ประกันสังคม",
          value: loading ? "—" : formatCompactBaht(summary?.taxAndSsoTotal ?? 0),
          hint: loading ? "…" : `นายจ้างสมทบ ปกส. ${formatCompactBaht(summary?.employerSocialSecurityTotal ?? 0)}`,
        },
        {
          icon: RiBankLine,
          tone: "info",
          label: "จ่ายสุทธิ (Net)",
          value: loading ? "—" : formatCompactBaht(summary?.netTotal ?? 0),
          hint: loading
            ? "…"
            : (summary?.cashNetTotal ?? 0) > 0
              ? `โอน Payroll ${formatCompactBaht(summary.directPayrollTotal)} · เงินสด ${formatCompactBaht(summary.cashNetTotal)}`
              : `โอน ${formatThaiDate(payroll?.payDate)}`,
        },
        {
          icon: RiAlertLine,
          tone: blockingCount > 0 ? "danger" : reviewCount > 0 ? "warning" : "success",
          label: "รายการต้องตรวจสอบ",
          value: loading ? "—" : reviewCount.toLocaleString("th-TH"),
          hint: loading ? "…" : reviewSubtext,
          hintClassName: blockingCount > 0
            ? "text-status-danger"
            : reviewCount > 0
              ? "text-status-warning"
              : "text-status-success",
          onClick: onToggleReviewFilter,
          active: onlyNeedsReview,
        },
      ]}
    />
  );
}
