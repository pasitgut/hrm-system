"use client";

import { useEffect, useState } from "react";
import {
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCheckboxCircleLine,
  RiClockwise2Line,
  RiCloseCircleLine,
  RiEditLine,
  RiFileList3Line,
  RiMoneyDollarCircleLine,
} from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { HrmDialog } from "@/components/hrm/HrmDialog";
import { useHrmRole } from "@/components/hrm/HrmShell";
import {
  canManageEmployeeCompensation,
  canViewCompanyOtData,
  canViewEmployeeCompensation,
} from "@/lib/auth/rolePermissionAccess";
import { normalizeRole } from "@/lib/auth/roles";
import { currentMonthInBangkok, formatMonthLabel, shiftMonth } from "@/components/hrm/ot/otStatus";

function formatMoney(value) {
  return value == null
    ? "ยังไม่ระบุ"
    : Number(value).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " บาท";
}

function formatHourlyMoney(value) {
  return value == null
    ? "ยังไม่ระบุ"
    : Number(value).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " บาท/ชม.";
}

function formatMultiplier(value) {
  return Number(value).toLocaleString("th-TH", { maximumFractionDigits: 2 }) + "×";
}

function SummaryCard({ icon: Icon, label, value, helper }) {
  return (
    <article className="min-w-0 border-r border-border py-1 pr-3 last:border-r-0 sm:pr-4">
      <div className="flex items-center gap-1.5">
        <Icon className="size-4 text-muted-foreground" aria-hidden />
        <span className="text-xs leading-4 text-muted-foreground">{label}</span>
      </div>
      <strong className="mt-2 block text-lg font-semibold tracking-tight leading-6 text-foreground">{value}</strong>
      {helper ? <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{helper}</span> : null}
    </article>
  );
}

function MonthNav({ month, onChange }) {
  return (
    <div className="flex items-center justify-between border-y border-border py-1">
      <IconButton icon={RiArrowLeftSLine} aria-label="เดือนก่อนหน้า" onClick={() => onChange(shiftMonth(month, -1))} />
      <strong className="text-sm font-semibold leading-5 text-foreground">{formatMonthLabel(month)}</strong>
      <IconButton icon={RiArrowRightSLine} aria-label="เดือนถัดไป" onClick={() => onChange(shiftMonth(month, 1))} />
    </div>
  );
}

function IndividualSummary({ month, onMonthChange, summary, loading, error, backAction }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        {backAction ? <Button size="small" variant="secondary" onClick={backAction}>ย้อนกลับ</Button> : <span />}
        {summary ? <span className="text-xs leading-5 text-muted-foreground">{summary.employeeName}</span> : null}
      </div>
      <MonthNav month={month} onChange={onMonthChange} />
      {error ? <p role="alert" className="text-xs leading-5 text-status-danger">{error}</p> : null}
      {loading ? (
        <p className="text-xs leading-5 text-muted-foreground">กำลังโหลดข้อมูล...</p>
      ) : !summary ? (
        !error ? <p className="text-xs leading-5 text-muted-foreground">ไม่พบข้อมูลสรุป OT ในงวดนี้</p> : null
      ) : (
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 border-y border-border py-3 sm:grid-cols-3">
          <SummaryCard icon={RiCheckboxCircleLine} label="ชั่วโมงที่อนุมัติแล้ว" value={`${summary.totalApprovedHours} ชม.`} helper={`${summary.byStatus.approved} รายการ`} />
          <SummaryCard icon={RiClockwise2Line} label="ชั่วโมงรอดำเนินการ" value={`${summary.totalPendingHours} ชม.`} helper={`${summary.byStatus.pending} รายการ`} />
          <SummaryCard icon={RiCloseCircleLine} label="ชั่วโมงที่ไม่อนุมัติ" value={`${summary.totalRejectedHours} ชม.`} helper={`${summary.byStatus.rejected} รายการ`} />
        </div>
      )}
    </div>
  );
}

export function OtSummaryView({ refreshKey = 0, mode = undefined }) {
  const user = useHrmRole() ?? {};
  const effectiveRole = mode || (user.isSystemAdmin ? "hr" : normalizeRole(user.role));
  const isExecutiveMode = effectiveRole === "executive";
  const isCompanyCapable = canViewCompanyOtData(user);
  const canViewCompensation = canViewEmployeeCompensation(user);
  const canViewPayrollFormula = canManageEmployeeCompensation(user);
  const [month, setMonth] = useState(() => currentMonthInBangkok());
  const [drillEmployeeId, setDrillEmployeeId] = useState(null);
  const [individualSummary, setIndividualSummary] = useState(null);
  const [companySummary, setCompanySummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [localRefreshKey, setLocalRefreshKey] = useState(0);
  const [rateEditTarget, setRateEditTarget] = useState(null);
  const [rateForm, setRateForm] = useState({ otWeekdayMultiplier: "1.5", otHolidayMultiplier: "2" });
  const [rateSaving, setRateSaving] = useState(false);
  const [rateError, setRateError] = useState("");
  const [rateNotice, setRateNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const targetEmployeeId = isCompanyCapable ? drillEmployeeId : null;
    const query = new URLSearchParams({ month });
    if (targetEmployeeId) query.set("employeeId", targetEmployeeId);

    fetch(`/api/ot/summary?${query.toString()}`)
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "ไม่สามารถโหลดสรุป OT ได้");
        return payload;
      })
      .then((payload) => {
        if (cancelled) return;
        if (payload.scope === "company") setCompanySummary(payload);
        else setIndividualSummary(payload);
      })
      .catch((fetchError) => {
        if (!cancelled) {
          setError(fetchError instanceof Error && fetchError.message ? fetchError.message : "ไม่สามารถโหลดสรุป OT ได้");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [month, drillEmployeeId, isCompanyCapable, refreshKey, localRefreshKey]);

  function openRateEditor(row) {
    setRateEditTarget(row);
    setRateForm({
      otWeekdayMultiplier: String(row.otWeekdayMultiplier ?? 1.5),
      otHolidayMultiplier: String(row.otHolidayMultiplier ?? 2),
    });
    setRateError("");
  }

  function closeRateEditor() {
    if (rateSaving) return;
    setRateEditTarget(null);
    setRateError("");
  }

  async function saveEmployeeRates(event) {
    event.preventDefault();
    if (!rateEditTarget || rateSaving) return;

    const otWeekdayMultiplier = Number(rateForm.otWeekdayMultiplier);
    const otHolidayMultiplier = Number(rateForm.otHolidayMultiplier);
    if (![otWeekdayMultiplier, otHolidayMultiplier].every((value) => Number.isFinite(value) && value > 0 && value <= 10)) {
      setRateError("เรท OT ต้องมากกว่า 0 และไม่เกิน 10 เท่า");
      return;
    }

    setRateSaving(true);
    setRateError("");
    setRateNotice("");
    try {
      const response = await fetch(`/api/employees/${rateEditTarget.employeeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otWeekdayMultiplier, otHolidayMultiplier }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "บันทึกเรท OT พนักงานไม่สำเร็จ");
      setRateNotice(`อัปเดตเรท OT ของ ${rateEditTarget.employeeName} แล้ว`);
      setRateEditTarget(null);
      setLocalRefreshKey((current) => current + 1);
    } catch (saveError) {
      setRateError(saveError.message || "บันทึกเรท OT พนักงานไม่สำเร็จ");
    } finally {
      setRateSaving(false);
    }
  }

  if (!isCompanyCapable) {
    return <IndividualSummary month={month} onMonthChange={setMonth} summary={individualSummary} loading={loading} error={error} />;
  }

  if (drillEmployeeId) {
    return (
      <IndividualSummary
        month={month}
        onMonthChange={setMonth}
        summary={individualSummary}
        loading={loading}
        error={error}
        backAction={() => setDrillEmployeeId(null)}
      />
    );
  }

  const byEmployee = companySummary?.byEmployee || [];

  return (
    <div className="space-y-4">
      <MonthNav month={month} onChange={setMonth} />
      {error ? <p className="text-xs leading-5 text-status-danger">{error}</p> : null}
      {rateNotice ? (
        <div role="status" className="flex items-center justify-between gap-3 rounded-md border border-status-success/30 bg-status-success/5 px-3 py-2 text-xs font-medium text-foreground">
          <span>{rateNotice}</span>
          <Button type="button" size="xs" variant="ghost" onClick={() => setRateNotice("")}>ปิด</Button>
        </div>
      ) : null}
      {companySummary ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border py-3 sm:grid-cols-4">
          <SummaryCard icon={RiCheckboxCircleLine} label="ชั่วโมง OT ที่อนุมัติ" value={String(companySummary.totalApprovedHours) + " ชม."} />
          <SummaryCard icon={RiClockwise2Line} label="ชั่วโมง OT ที่รอจัดการ" value={String(companySummary.totalPendingHours) + " ชม."} />
          {canViewCompensation ? (
            <SummaryCard
              icon={RiMoneyDollarCircleLine}
              label={isExecutiveMode ? "ยอดงบประมาณ OT ที่อนุมัติ" : "ยอด OT ที่ต้องจ่าย"}
              value={companySummary.totalApprovedPay == null ? "ข้อมูลไม่ครบ" : formatMoney(companySummary.totalApprovedPay)}
              helper={companySummary.missingPayInfoCount ? "ข้อมูลเงินเดือน/ประเภทวันยังไม่ครบ " + companySummary.missingPayInfoCount + " คน" : "เฉพาะรายการที่อนุมัติแล้ว"}
            />
          ) : null}
          <SummaryCard icon={RiFileList3Line} label="จำนวนคำขอในงวด" value={String(companySummary.requestCount) + " รายการ"} />
        </div>
      ) : null}
      <section className="overflow-hidden border-y border-border bg-card">
        <div className="hidden overflow-x-auto md:block">
          <table className={`w-full text-left ${canViewPayrollFormula ? "min-w-[920px]" : "min-w-[680px]"}`}>
            <thead className="bg-muted">
              <tr className="text-xs font-semibold leading-4 text-muted-foreground">
                <th className="px-3 py-3">พนักงาน</th>
                {canViewPayrollFormula ? <th className="px-3 py-3 text-right">ฐานเงินเดือน</th> : null}
                {canViewPayrollFormula ? <th className="min-w-56 px-3 py-3">เรท OT</th> : null}
                <th className="px-3 py-3">ชั่วโมง OT ที่อนุมัติ</th>
                {canViewCompensation ? (
                  <th className="px-3 py-3 text-right">{isExecutiveMode ? "ยอดค่า OT ที่อนุมัติ" : "เงินที่ต้องจ่าย"}</th>
                ) : null}
                <th className="px-3 py-3">รอดำเนินการ</th>
                <th className="px-3 py-3">ไม่อนุมัติ</th>
                <th className="px-3 py-3">จำนวนคำขอ</th>
              </tr>
            </thead>
            <tbody>
              {byEmployee.map((row) => (
                <tr key={row.employeeId} className="border-b border-border last:border-0 hover:bg-accent">
                  <td className="px-3 py-3 text-xs font-medium leading-5 text-foreground">
                    <button type="button" className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setDrillEmployeeId(row.employeeId)}>
                      {row.employeeName}{row.employeeCode ? <> <span className="text-muted-foreground">({row.employeeCode})</span></> : null}
                    </button>
                  </td>
                  {canViewPayrollFormula ? <td className="whitespace-nowrap px-3 py-3 text-right text-xs tabular-nums text-foreground">{formatMoney(row.baseSalary)}</td> : null}
                  {canViewPayrollFormula ? (
                    <td className="px-3 py-3 text-xs leading-5 text-muted-foreground">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="block">ธรรมดา {formatMultiplier(row.otWeekdayMultiplier)} · {formatHourlyMoney(row.weekdayRatePerHour)}</span>
                          <span className="block">วันหยุดประจำสัปดาห์ {formatMultiplier(row.otHolidayMultiplier)} · {formatHourlyMoney(row.holidayRatePerHour)}</span>
                        </div>
                        <IconButton
                          icon={RiEditLine}
                          aria-label={`แก้ไขเรท OT ของ ${row.employeeName}`}
                          onClick={() => openRateEditor(row)}
                        />
                      </div>
                    </td>
                  ) : null}
                  <td className="whitespace-nowrap px-3 py-3 text-xs leading-5 text-foreground">
                    <span className="block tabular-nums">{row.approvedHours} ชม.</span>
                    <span className="block text-[11px] text-muted-foreground">
                      ธรรมดา {row.weekdayApprovedHours} · วันหยุด {row.holidayApprovedHours}
                    </span>
                  </td>
                  {canViewCompensation ? (
                    <td className="whitespace-nowrap px-3 py-3 text-right text-xs font-semibold tabular-nums text-foreground">
                      {row.approvedPay == null ? "ตรวจสอบข้อมูล" : formatMoney(row.approvedPay)}
                    </td>
                  ) : null}
                  <td className="px-3 py-3 text-xs leading-5 tabular-nums text-muted-foreground">{row.pendingHours} ชม.</td>
                  <td className="px-3 py-3 text-xs leading-5 tabular-nums text-muted-foreground">{row.rejectedHours} ชม.</td>
                  <td className="px-3 py-3 text-xs leading-5 tabular-nums text-muted-foreground">{row.requestCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 p-3 md:hidden">
          {byEmployee.map((row) => (
            <article
              key={row.employeeId}
              className="rounded-md border border-border bg-card p-3 text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setDrillEmployeeId(row.employeeId)}
                  className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <strong className="block text-sm font-medium leading-5 text-foreground">{row.employeeName}</strong>
                  <span className="text-xs leading-4 text-muted-foreground">{row.employeeCode || "-"}</span>
                </button>
                {canViewPayrollFormula ? (
                  <IconButton
                    icon={RiEditLine}
                    aria-label={`แก้ไขเรท OT ของ ${row.employeeName}`}
                    onClick={() => openRateEditor(row)}
                  />
                ) : null}
              </div>
              {canViewPayrollFormula ? (
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-3 text-xs leading-4">
                  <span className="text-muted-foreground">ฐานเงินเดือน</span>
                  <span className="text-right tabular-nums text-foreground">{formatMoney(row.baseSalary)}</span>
                  <span className="text-muted-foreground">เรท OT ธรรมดา / วันหยุดประจำสัปดาห์</span>
                  <span className="text-right tabular-nums text-foreground">{formatMultiplier(row.otWeekdayMultiplier)} / {formatMultiplier(row.otHolidayMultiplier)}</span>
                  <span className="text-muted-foreground">OT ที่อนุมัติ</span>
                  <span className="text-right tabular-nums text-foreground">{row.approvedHours} ชม.</span>
                  <span className="text-muted-foreground">เงินที่ต้องจ่าย</span>
                  <strong className="text-right tabular-nums text-foreground">{row.approvedPay == null ? "ตรวจสอบข้อมูล" : formatMoney(row.approvedPay)}</strong>
                  <span className="col-span-2 text-[11px] leading-4 text-muted-foreground">
                    ธรรมดา {row.weekdayApprovedHours} ชม. · วันหยุด {row.holidayApprovedHours} ชม.
                  </span>
                </div>
              ) : canViewCompensation ? (
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-3 text-xs leading-4">
                  <span className="text-muted-foreground">OT ที่อนุมัติ</span>
                  <span className="text-right tabular-nums text-foreground">{row.approvedHours} ชม.</span>
                  <span className="text-muted-foreground">ยอดค่า OT ที่อนุมัติ</span>
                  <strong className="text-right tabular-nums text-foreground">{row.approvedPay == null ? "ตรวจสอบข้อมูล" : formatMoney(row.approvedPay)}</strong>
                  <span className="col-span-2 text-[11px] leading-4 text-muted-foreground">
                    ธรรมดา {row.weekdayApprovedHours} ชม. · วันหยุด {row.holidayApprovedHours} ชม. · รอ {row.pendingHours} ชม.
                  </span>
                </div>
              ) : (
                <div className="mt-2 grid grid-cols-3 gap-2 text-xs leading-4 text-muted-foreground">
                  <span>อนุมัติ {row.approvedHours} ชม.</span>
                  <span>รอ {row.pendingHours} ชม.</span>
                  <span>ไม่อนุมัติ {row.rejectedHours} ชม.</span>
                </div>
              )}
            </article>
          ))}
        </div>
        {!loading && byEmployee.length === 0 ? <p className="p-10 text-center text-xs leading-5 text-muted-foreground">ไม่มีข้อมูล OT ในงวดนี้</p> : null}
        {loading ? <p className="p-10 text-center text-xs leading-5 text-muted-foreground">กำลังโหลดข้อมูล...</p> : null}
      </section>
      <p className="text-xs leading-5 text-muted-foreground">
        {canViewPayrollFormula
          ? "คำนวณจากเงินเดือน ÷ 30 ÷ ชั่วโมงทำงานปกติต่อวัน × เรท OT × ชั่วโมงที่อนุมัติแล้ว · คลิกชื่อพนักงานเพื่อดูสรุป OT รายบุคคล"
          : isExecutiveMode && canViewCompensation
            ? "สรุปจากรายการ OT ที่อนุมัติแล้วรายงวด · คลิกชื่อพนักงานเพื่อดูสรุป OT รายบุคคล"
            : "คลิกชื่อพนักงานเพื่อดูสรุป OT รายบุคคล"}
      </p>

      <HrmDialog
        open={Boolean(rateEditTarget)}
        onClose={closeRateEditor}
        title="แก้ไขเรท OT พนักงาน"
        description={rateEditTarget ? `${rateEditTarget.employeeCode ? `${rateEditTarget.employeeCode} · ` : ""}${rateEditTarget.employeeName}` : ""}
        size="sm"
        footer={(
          <>
            <Button type="button" variant="secondary" onClick={closeRateEditor} disabled={rateSaving}>ยกเลิก</Button>
            <Button type="submit" form="ot-summary-rate-form" disabled={rateSaving}>
              {rateSaving ? "กำลังบันทึก..." : "บันทึกเรท OT"}
            </Button>
          </>
        )}
      >
        <form id="ot-summary-rate-form" className="grid gap-4" onSubmit={saveEmployeeRates} noValidate>
          <Input
            label="เรท OT วันธรรมดา (เท่า)"
            type="number"
            min="0.01"
            max="10"
            step="0.01"
            inputMode="decimal"
            value={rateForm.otWeekdayMultiplier}
            onChange={(value) => {
              setRateForm((current) => ({ ...current, otWeekdayMultiplier: value }));
              if (rateError) setRateError("");
            }}
            isRequired
          />
          <Input
            label="เรท OT วันหยุดประจำสัปดาห์ (เท่า)"
            type="number"
            min="0.01"
            max="10"
            step="0.01"
            inputMode="decimal"
            value={rateForm.otHolidayMultiplier}
            onChange={(value) => {
              setRateForm((current) => ({ ...current, otHolidayMultiplier: value }));
              if (rateError) setRateError("");
            }}
            isRequired
          />
          {rateError ? <p role="alert" className="text-xs text-status-danger">{rateError}</p> : null}
        </form>
      </HrmDialog>
    </div>
  );
}

export default OtSummaryView;
