"use client";

import { formatSummaryNumber, shouldShowDailyZero } from "@/lib/payroll/summary-sheet-model";
import { cn } from "@/lib/utils";

const CELL_BORDER = "border border-[#222222] px-1.5 py-1";
const HEAD_BORDER = "border border-[#222222] px-1 py-1 text-center font-semibold align-middle";

export function PayrollSummarySheetTable({
  model,
  editable = false,
  onSelectEmployee,
  className,
}) {
  if (!model || model.groups.length === 0) {
    return (
      <div className="rounded-md border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        ไม่พบข้อมูลพนักงานสำหรับแสดงใบสรุปจ่ายเงินเดือน
      </div>
    );
  }

  const interactive = Boolean(onSelectEmployee);

  return (
    <div className={cn("overflow-x-auto rounded-md border border-border bg-white p-3 text-[#111827] shadow-sm sm:p-5", className)}>
      <div className="min-w-[980px]">
        <h3 className="mb-2 text-center text-sm font-bold tracking-tight text-[#111827]">
          {model.title}
        </h3>

        <table className="w-full border-collapse text-[11px] leading-[1.35] text-[#111827]">
          <thead>
            <tr>
              <th rowSpan={3} className={cn(HEAD_BORDER, "w-9")}>ลำดับ</th>
              <th rowSpan={3} className={cn(HEAD_BORDER, "w-12")}>รหัส</th>
              <th rowSpan={3} className={cn(HEAD_BORDER, "min-w-40")}>ชื่อ - นามสกุล</th>
              <th colSpan={10} className={HEAD_BORDER}>รายการเงินได้</th>
              <th className={HEAD_BORDER} aria-hidden="true" />
              <th colSpan={2} className={HEAD_BORDER}>รายการหัก</th>
              <th rowSpan={3} className={cn(HEAD_BORDER, "w-20")}>จ่ายเงินสุทธิ</th>
              <th rowSpan={3} className={cn(HEAD_BORDER, "w-16")}>หมายเหตุ</th>
            </tr>
            <tr>
              <th rowSpan={2} className={cn(HEAD_BORDER, "w-18")}>เงินเดือน</th>
              <th colSpan={3} className={HEAD_BORDER}>ค่าแรงรายวัน</th>
              <th colSpan={3} className={HEAD_BORDER}>ค่าล่วงเวลา OT</th>
              <th rowSpan={2} className={cn(HEAD_BORDER, "w-16")}>ค่าที่พัก</th>
              <th rowSpan={2} className={cn(HEAD_BORDER, "w-16 whitespace-pre-line")}>{"ค่า\nโทรศัพท์"}</th>
              <th rowSpan={2} className={cn(HEAD_BORDER, "w-16")}>ค่าใบกว</th>
              <th rowSpan={2} className={cn(HEAD_BORDER, "w-20")}>รวมรายได้</th>
              <th rowSpan={2} className={cn(HEAD_BORDER, "w-16 whitespace-pre-line")}>{"ประกัน\nสังคม"}</th>
              <th rowSpan={2} className={cn(HEAD_BORDER, "w-18 whitespace-pre-line")}>{"กองทุนกู้\nยืม"}</th>
            </tr>
            <tr>
              <th className={cn(HEAD_BORDER, "w-14")}>วันละ</th>
              <th className={cn(HEAD_BORDER, "w-16 whitespace-pre-line")}>{"จน.วันที่\nทำงาน"}</th>
              <th className={cn(HEAD_BORDER, "w-16")}>จำนวน</th>
              <th className={cn(HEAD_BORDER, "w-14")}>OT x1</th>
              <th className={cn(HEAD_BORDER, "w-16")}>OT x1.5</th>
              <th className={cn(HEAD_BORDER, "w-16")}>OT x2</th>
            </tr>
          </thead>

          <tbody>
            {model.groups.map((group) => {
              const groupHasOt2 = group.rows.some((r) => r.ot2x > 0);
              return (
                <FragmentGroup
                  key={group.department}
                  group={group}
                  groupHasOt2={groupHasOt2}
                  interactive={interactive}
                  editable={editable}
                  onSelectEmployee={onSelectEmployee}
                />
              );
            })}
          </tbody>

          <tfoot>
            <tr>
              <td colSpan={14} className="border-0 pt-2" />
              <td colSpan={2} className="border-0 px-1.5 pt-2 pb-0.5 text-left text-xs font-bold text-[#111827]">
                รวมจ่ายเงินสุทธิ
              </td>
              <td className="border-0 px-1.5 pt-2 pb-0.5 text-right text-xs font-bold tabular-nums text-[#111827]">
                {formatSummaryNumber(model.grandTotalNetPay, true)}
              </td>
              <td className="border-0 pt-2" />
            </tr>
            <tr>
              <td colSpan={14} className="border-0" />
              <td colSpan={2} className="border-0 px-1.5 py-0.5 text-left text-xs font-bold text-[#cc0000]">
                หักยอดเงินสด,จ่ายแล้ว =
              </td>
              <td className="border-0 px-1.5 py-0.5 text-right text-xs font-bold tabular-nums text-[#cc0000]">
                {formatSummaryNumber(model.cashDeductedTotal, true)}
              </td>
              <td className="border-0" />
            </tr>
            <tr>
              <td colSpan={14} className="border-0" />
              <td
                colSpan={2}
                className="border-x-0 border-t border-b-2 border-[#222222] bg-[#ffc000] px-1.5 py-1 text-left text-xs font-bold text-[#111827]"
              >
                ยอดจ่ายตรงPayroll
              </td>
              <td className="border-x-0 border-t border-b-2 border-[#222222] bg-[#ffc000] px-1.5 py-1 text-right text-xs font-bold tabular-nums text-[#111827]">
                {formatSummaryNumber(model.directPayrollTotal, true)}
              </td>
              <td className="border-0" />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function FragmentGroup({
  group,
  groupHasOt2,
  interactive,
  editable,
  onSelectEmployee,
}) {
  return (
    <>
      {group.rows.map((entry) => {
        const hasUnmapped = Math.abs(entry.unmappedIncomeTotal) > 0.01 || Math.abs(entry.unmappedDeductionTotal) > 0.01;
        return (
          <tr
            key={entry.employeeId}
            tabIndex={interactive ? 0 : undefined}
            onClick={interactive ? () => onSelectEmployee(entry.employeeId) : undefined}
            onKeyDown={
              interactive
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelectEmployee(entry.employeeId);
                    }
                  }
                : undefined
            }
            title={
              editable
                ? `คลิกเพื่อแก้ไขยอดงวดของ ${entry.fullName}`
                : undefined
            }
            className={cn(
              interactive && "cursor-pointer transition-colors hover:bg-blue-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              entry.hasBlockingIssue && "bg-red-50/70",
            )}
          >
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{entry.seq}</td>
            <td className={cn(CELL_BORDER, "text-left font-mono tabular-nums")}>{entry.displayCode}</td>
            <td
              className={cn(
                CELL_BORDER,
                "text-left",
                entry.hasBlockingIssue ? "bg-red-100/80" : "bg-[#d9ead3]",
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <span>{entry.fullName}</span>
                {entry.hasBlockingIssue ? (
                  <span className="rounded bg-[#cc0000] px-1 py-0.5 text-[9px] font-semibold text-white">
                    ข้อมูลไม่ครบ
                  </span>
                ) : hasUnmapped ? (
                  <span
                    title="มีรายได้/รายหักอื่นที่รวมอยู่ในยอดสุทธิแต่ไม่แยกคอลัมน์ในฟอร์มนี้"
                    className="rounded bg-amber-200 px-1 py-0.5 text-[9px] font-medium text-amber-950"
                  >
                    มีรายการอื่น
                  </span>
                ) : null}
              </span>
            </td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.baseSalary)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.dailyRate)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>
              {entry.workingDays ? String(entry.workingDays) : ""}
            </td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>
              {entry.dailyWageTotal > 0
                ? formatSummaryNumber(entry.dailyWageTotal)
                : shouldShowDailyZero(entry)
                  ? "0.00"
                  : ""}
            </td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.ot1x)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.ot15x)}</td>
            <td
              className={cn(
                CELL_BORDER,
                "text-right tabular-nums",
                !groupHasOt2 && !entry.ot2x && "bg-[#b7b7b7]",
              )}
            >
              {formatSummaryNumber(entry.ot2x)}
            </td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.housing)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.phone)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.license)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.incomeTotal, true)}</td>
            <td className={cn(CELL_BORDER, "text-center tabular-nums")}>{formatSummaryNumber(entry.sso)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums")}>{formatSummaryNumber(entry.loan)}</td>
            <td className={cn(CELL_BORDER, "text-right tabular-nums", entry.isCash && "text-[#cc0000]")}>
              {formatSummaryNumber(entry.netPay, true)}
            </td>
            <td className={cn(CELL_BORDER, "text-right", entry.isCash && "text-[#cc0000]")}>
              {entry.remark}
            </td>
          </tr>
        );
      })}

      {/* Department subtotal row */}
      <tr>
        <td colSpan={3} className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold")}>
          {group.subtotalLabel}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.baseSalary, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3]")} />
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3]")} />
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.dailyWageTotal, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.ot1x, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.ot15x, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.ot2x, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.housing, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.phone, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.license, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.incomeTotal, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.sso, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.loan, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-[#cfe2f3] text-right font-bold tabular-nums")}>
          {formatSummaryNumber(group.subtotal.netPay, true)}
        </td>
        <td className={cn(CELL_BORDER, "bg-white")} />
      </tr>
    </>
  );
}
