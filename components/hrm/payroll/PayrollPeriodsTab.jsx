"use client";

import { useEffect, useState } from "react";
import { RiCheckLine, RiEyeLine, RiLock2Line, RiLockUnlockLine } from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, SkeletonRows, Surface } from "@/components/hrm/common";
import { cn } from "@/lib/utils";
import { formatMoney, formatThaiDate, toBuddhistYear } from "./payrollFormat";

function PeriodActions({ period, canOperate, busy, onSelectPeriod, onClosePeriodForMonth, onReopenPeriodForMonth }) {
  const isClosed = period.status === "closed";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        type="button"
        size="xs"
        variant="outline"
        leadingIcon={RiEyeLine}
        onClick={() => onSelectPeriod?.(period.month)}
        className="h-8 px-2 text-xs"
      >
        ดู
      </Button>
      {canOperate && !isClosed ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          leadingIcon={RiLock2Line}
          disabled={busy}
          onClick={() => onClosePeriodForMonth?.(period.month)}
          className="h-8 px-2 text-xs text-status-danger hover:bg-status-danger/10 hover:text-status-danger"
        >
          ปิดงวด
        </Button>
      ) : null}
      {canOperate && isClosed && period.workflowStatus === "locked" ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          leadingIcon={RiLockUnlockLine}
          disabled={busy}
          onClick={() => onReopenPeriodForMonth?.(period.month)}
          className="h-8 px-2 text-xs text-muted-foreground"
        >
          ปลดล็อก
        </Button>
      ) : null}
    </div>
  );
}

export function PayrollPeriodsTab({
  year,
  currentMonth,
  refreshToken = 0,
  canOperate = false,
  busy = false,
  onSelectPeriod,
  onClosePeriodForMonth,
  onReopenPeriodForMonth,
}) {
  const [periods, setPeriods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/payroll?year=${year}&listPeriods=1`, { cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload.error || "โหลดรายการงวดเงินเดือนไม่สำเร็จ");
        }
        if (!cancelled) {
          setPeriods(payload.periods ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "โหลดรายการงวดเงินเดือนไม่สำเร็จ");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [year, refreshToken]);

  return (
    <Surface variant="panel" className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
        <div>
          <h2 className="text-lg font-medium text-foreground">
            ตารางงวดการจ่ายเงินเดือน — ปี พ.ศ. {toBuddhistYear(year)}
          </h2>
          <p className="text-xs text-muted-foreground">
            จัดการสถานะเปิด/ปิดงวด กำหนดวันที่ตัด OT และวันลา หรือคลิก “ดู” เพื่อเปิดตารางคำนวณของงวดนั้น
          </p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mx-4 mb-3 rounded-md border border-status-danger/30 bg-status-danger/10 px-3 py-2 text-xs text-status-danger">
          {error}
        </p>
      ) : null}

      <div className="hidden md:block">
      <Table className="[&_td]:py-3.5 [&_th]:py-3">
        <TableHeader>
          <TableRow>
            <TableHead>จัดการ</TableHead>
            <TableHead>รหัสงวด</TableHead>
            <TableHead>สถานะ</TableHead>
            <TableHead>กลุ่ม</TableHead>
            <TableHead className="text-center">รายเดือน</TableHead>
            <TableHead className="text-center">รายวัน</TableHead>
            <TableHead>จากวันที่</TableHead>
            <TableHead>ถึงวันที่</TableHead>
            <TableHead>วันที่จ่าย</TableHead>
            <TableHead>วันที่ตัด ขาด,ลา,มาสาย</TableHead>
            <TableHead>วันที่ตัด OT</TableHead>
            <TableHead className="text-right">ยอดจ่ายสุทธิ (ปิดงวด)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={12} className="py-10 text-center text-sm text-muted-foreground">
                กำลังโหลดรายการงวดเงินเดือน…
              </TableCell>
            </TableRow>
          ) : periods.length === 0 ? (
            <TableRow>
              <TableCell colSpan={12} className="py-10 text-center text-sm text-muted-foreground">
                ไม่พบข้อมูลงวดเงินเดือน
              </TableCell>
            </TableRow>
          ) : (
            periods.map((period) => {
              const isSelected = String(period.month) === String(currentMonth);
              const isClosed = period.status === "closed";

              return (
                <TableRow
                  key={period.periodCode}
                  className={cn(isSelected && "bg-primary/5")}
                >
                  <TableCell>
                    <PeriodActions
                      period={period}
                      canOperate={canOperate}
                      busy={busy}
                      onSelectPeriod={onSelectPeriod}
                      onClosePeriodForMonth={onClosePeriodForMonth}
                      onReopenPeriodForMonth={onReopenPeriodForMonth}
                    />
                  </TableCell>
                  <td className="px-3 py-2 font-mono text-xs font-medium tabular-nums text-foreground">
                    {period.periodCode}
                    {isSelected ? <Badge color="info" variant="caption" className="ml-1.5">กำลังดู</Badge> : null}
                  </td>
                  <TableCell>
                    <Badge color={isClosed ? "danger" : "success"} variant="caption">
                      {isClosed ? "ปิดงวด" : "เปิด"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">{period.groupName}</TableCell>
                  <TableCell className="text-center">
                    {period.includeMonthly ? <RiCheckLine className="mx-auto size-4 text-status-success" aria-label="รวมรายเดือน" /> : "—"}
                  </TableCell>
                  <TableCell className="text-center">
                    {period.includeDaily ? <RiCheckLine className="mx-auto size-4 text-status-success" aria-label="รวมรายวัน" /> : "—"}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">{formatThaiDate(period.periodStart)}</TableCell>
                  <TableCell className="text-xs tabular-nums">{formatThaiDate(period.periodEnd)}</TableCell>
                  <TableCell className="text-xs tabular-nums">{formatThaiDate(period.payDate)}</TableCell>
                  <TableCell className="text-xs tabular-nums">{formatThaiDate(period.leaveCutoffDate)}</TableCell>
                  <TableCell className="text-xs tabular-nums">{formatThaiDate(period.otCutoffDate)}</TableCell>
                  <TableCell className="text-right text-xs font-medium tabular-nums">
                    {period.netTotal != null ? formatMoney(period.netTotal) : "—"}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
      </div>

      <div className="grid gap-2 p-3 md:hidden">
        {loading ? <SkeletonRows rows={3} /> : periods.length === 0 ? <EmptyState title="ไม่พบข้อมูลงวดเงินเดือน" /> : periods.map((period) => {
          const isSelected = String(period.month) === String(currentMonth);
          const isClosed = period.status === "closed";
          return (
            <Surface key={period.periodCode} padded="sm" className={cn(isSelected && "border-primary/40 bg-primary/5")}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-medium tabular-nums text-foreground">
                    {period.periodCode}
                    {isSelected ? <span className="ml-1.5 font-sans text-primary">· กำลังดู</span> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{period.groupName}</p>
                </div>
                <Badge color={isClosed ? "danger" : "success"} variant="caption">{isClosed ? "ปิดงวด" : "เปิด"}</Badge>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <div><dt className="text-muted-foreground">ช่วงงวด</dt><dd className="tabular-nums">{formatThaiDate(period.periodStart)} – {formatThaiDate(period.periodEnd)}</dd></div>
                <div><dt className="text-muted-foreground">วันที่จ่าย</dt><dd className="tabular-nums">{formatThaiDate(period.payDate)}</dd></div>
                <div><dt className="text-muted-foreground">ตัดลา/ขาด/สาย</dt><dd className="tabular-nums">{formatThaiDate(period.leaveCutoffDate)}</dd></div>
                <div><dt className="text-muted-foreground">ตัด OT</dt><dd className="tabular-nums">{formatThaiDate(period.otCutoffDate)}</dd></div>
                <div className="col-span-2"><dt className="text-muted-foreground">ยอดจ่ายสุทธิ (ปิดงวด)</dt><dd className="font-medium tabular-nums">{period.netTotal != null ? formatMoney(period.netTotal) : "—"}</dd></div>
              </dl>
              <div className="mt-2 border-t border-border pt-2">
                <PeriodActions
                  period={period}
                  canOperate={canOperate}
                  busy={busy}
                  onSelectPeriod={onSelectPeriod}
                  onClosePeriodForMonth={onClosePeriodForMonth}
                  onReopenPeriodForMonth={onReopenPeriodForMonth}
                />
              </div>
            </Surface>
          );
        })}
      </div>
    </Surface>
  );
}
