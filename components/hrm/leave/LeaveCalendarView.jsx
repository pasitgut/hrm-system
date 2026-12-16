"use client";

import { useMemo, useState } from "react";
import { CalendarDate, getLocalTimeZone, today } from "@internationalized/date";
import {
  RiArrowRightSLine,
  RiCalendarLine,
  RiCheckLine,
  RiCloseLine,
  RiEditLine,
} from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/badge";
import { Tabs, Tab, TabList } from "@/components/ui/tabs";
import { Surface } from "@/components/hrm/common";
import { HrmDialog } from "@/components/hrm/HrmDialog";
import { Calendar, CalendarNavigation } from "@/components/ui/calendar";
import { useHrmRole } from "@/components/hrm/HrmShell";
import { canApproveLeave, canManageOwnLeaveRequests } from "@/lib/auth/permissions";
import { formatDateRange, formatDays, formatThaiDate, statusColor } from "@/components/hrm/leave/leaveStatus";
import { withCustomLeaveTypes } from "@/components/hrm/leave/leaveTypes";
import { cn } from "@/lib/utils";

const UNKNOWN_TONE = {
  surfaceClass: "bg-muted",
  textClass: "text-muted-foreground",
  dotClass: "bg-muted-foreground",
};

const ACTIVE_STATUSES = new Set(["approved", "pending"]);

function currentDate() {
  return today(getLocalTimeZone());
}

function monthLabel(date) {
  return new Intl.DateTimeFormat("th-TH-u-ca-buddhist", { month: "long", year: "numeric", timeZone: "UTC" }).format(date.toDate("UTC"));
}

function shiftKey(key, days) {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function weekStartKey(key) {
  const weekday = new Date(`${key}T00:00:00Z`).getUTCDay();
  return shiftKey(key, -weekday);
}

function requestsInRange(items, start, end) {
  return items.filter(
    (item) => ACTIVE_STATUSES.has(item.statusCode) && item.startOn <= end && item.endOn >= start,
  );
}

function requestsForDate(items, key) {
  return requestsInRange(items, key, key);
}

function LeaveAgendaButton({ item, tone, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="flex w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-sm", tone?.dotClass || UNKNOWN_TONE.dotClass)} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <strong className="text-sm font-medium text-foreground">{item.employeeName}</strong>
          <Chip variant="caption" color={statusColor(item.statusCode)}>{item.statusName}</Chip>
        </span>
        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
          {item.leaveTypeName} · {formatDateRange(item.startOn, item.endOn)} · {formatDays(item.days)}
        </span>
        {item.reason ? <span className="mt-0.5 block truncate text-xs leading-5 text-muted-foreground">{item.reason}</span> : null}
      </span>
      <RiArrowRightSLine className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

export function LeaveCalendarView({ items = [], isTeamView = false, onEdit = undefined, onUpdated = undefined }) {
  const { employeeId, permissions = [] } = useHrmRole() ?? {};
  const canApprove = canApproveLeave(permissions);
  const canManageOwn = canManageOwnLeaveRequests(permissions);
  const [month, setMonth] = useState(() => {
    const current = currentDate();
    return new CalendarDate(current.year, current.month, 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => currentDate().toString());
  const [view, setView] = useState("monthly");
  const [detailItem, setDetailItem] = useState(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const todayDate = currentDate();
  const selectedRequests = useMemo(() => requestsForDate(items, selectedDate), [items, selectedDate]);
  const typeMap = useMemo(
    () => new Map(withCustomLeaveTypes(items.map((item) => ({ code: item.leaveTypeCode, name: item.leaveTypeName }))).map((type) => [type.code, type])),
    [items],
  );
  const weekDates = useMemo(() => {
    const start = weekStartKey(selectedDate);
    return Array.from({ length: 7 }, (_, index) => shiftKey(start, index));
  }, [selectedDate]);

  const periodLabel = view === "monthly"
    ? monthLabel(month)
    : view === "weekly"
      ? formatDateRange(weekDates[0], weekDates[6])
      : formatThaiDate(selectedDate);
  const previousLabel = view === "daily" ? "วันก่อนหน้า" : view === "weekly" ? "สัปดาห์ก่อนหน้า" : "เดือนก่อนหน้า";
  const nextLabel = view === "daily" ? "วันถัดไป" : view === "weekly" ? "สัปดาห์ถัดไป" : "เดือนถัดไป";

  function changeMonth(offset) {
    const next = new CalendarDate(month.year, month.month, 1).add({ months: offset });
    setMonth(next);
    setSelectedDate(next.toString());
  }

  function shiftPeriod(delta) {
    if (view === "daily") setSelectedDate((key) => shiftKey(key, delta));
    else if (view === "weekly") setSelectedDate((key) => shiftKey(key, delta * 7));
    else changeMonth(delta);
  }

  function openDetail(item) {
    setActionError("");
    setDetailItem(item);
  }

  async function decide(decision) {
    if (!detailItem) return;
    setBusy(true);
    setActionError("");
    try {
      const response = await fetch(`/api/leave/${detailItem.id}/decision`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setActionError(payload.error || "ไม่สามารถบันทึกผลการพิจารณาได้");
        return;
      }
      setDetailItem(payload.item ?? {
        ...detailItem,
        statusCode: decision,
        statusName: decision === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติ",
      });
      onUpdated?.();
    } catch {
      setActionError("ไม่สามารถเชื่อมต่อกับระบบได้ กรุณาลองใหม่");
    } finally {
      setBusy(false);
    }
  }

  const canDecide = Boolean(canApprove && detailItem?.statusCode === "pending");
  const canEditOwn = Boolean(canManageOwn && detailItem?.employeeId === employeeId && detailItem?.statusCode === "pending");
  const tone = detailItem ? typeMap.get(detailItem.leaveTypeCode) : null;

  return (
    <Surface aria-labelledby="leave-calendar-heading">
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="leave-calendar-heading" className="text-lg font-medium leading-6 text-foreground">
              {isTeamView ? "ปฏิทินการลาของทีม" : "ปฏิทินวันลาของฉัน"}
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">แสดงรายการที่อนุมัติแล้วและกำลังรออนุมัติ · กดรายการเพื่อดูรายละเอียด</p>
          </div>
          <CalendarNavigation
            monthLabel={periodLabel}
            previousLabel={previousLabel}
            nextLabel={nextLabel}
            onPrevious={() => shiftPeriod(-1)}
            onNext={() => shiftPeriod(1)}
          />
        </div>
        <Tabs selectedKey={view} onSelectionChange={(key) => setView(String(key))} className="w-auto">
          <TabList aria-label="เลือกมุมมองปฏิทินวันลา" className="w-fit">
            <Tab id="daily">Daily</Tab>
            <Tab id="weekly">Weekly</Tab>
            <Tab id="monthly">Monthly</Tab>
          </TabList>
        </Tabs>
      </div>

      {view === "monthly" ? (
        <div className="overflow-x-auto p-3 sm:p-4">
          <Calendar
            month={month}
            ariaLabel={`ปฏิทินเดือน${monthLabel(month)}`}
            todayDate={todayDate}
            selectedDate={selectedDate}
            className="min-w-[490px] overflow-hidden rounded-b-xl"
            renderEmptyDay={() => <div aria-hidden="true" className="min-h-20 bg-muted/30" />}
            renderDay={({ date, dateKey, isSelected, isToday }) => {
              const dayRequests = requestsForDate(items, dateKey);
              return (
                <button
                  type="button"
                  aria-label={formatThaiDate(dateKey)}
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => setSelectedDate(dateKey)}
                  className={cn(
                    "flex min-h-20 w-full flex-col items-start gap-1 p-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected && "bg-primary/5 ring-1 ring-inset ring-primary/40",
                  )}
                >
                  <span className={cn("text-[11px] leading-4", isToday ? "font-semibold text-primary" : "text-muted-foreground")}>{date.day}</span>
                  <div className="mt-1 w-full space-y-1">
                    {dayRequests.slice(0, 2).map((item) => {
                      const itemTone = typeMap.get(item.leaveTypeCode) || UNKNOWN_TONE;
                      return (
                        <div
                          key={item.id}
                          title={`${item.employeeName} · ${item.leaveTypeName}`}
                          className={cn(
                            "truncate rounded px-1 py-0.5 text-[10px] leading-4",
                            itemTone.surfaceClass,
                            itemTone.textClass,
                            item.statusCode === "pending" && "border border-dashed border-current/40",
                          )}
                        >
                          {item.employeeName}
                        </div>
                      );
                    })}
                    {dayRequests.length > 2 ? <p className="px-1 text-[10px] leading-4 text-muted-foreground">+{dayRequests.length - 2} รายการ</p> : null}
                  </div>
                </button>
              );
            }}
          />
        </div>
      ) : view === "weekly" ? (
        <div className="overflow-x-auto p-3 sm:p-4">
          <div className="grid min-w-[700px] grid-cols-7 divide-x divide-border overflow-hidden rounded-xl border border-border">
            {weekDates.map((date) => {
              const dayItems = requestsForDate(items, date);
              return (
                <section key={date} className="min-w-0">
                  <header className={cn("min-h-[68px] border-b border-border bg-muted/50 px-2 py-2", date === todayDate.toString() && "bg-primary/5")}>
                    <span className="block text-[11px] leading-4 text-muted-foreground">
                      {new Intl.DateTimeFormat("th-TH", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`))}
                    </span>
                    <h3 className="mt-0.5 text-xs font-semibold leading-4 text-foreground">{formatThaiDate(date)}</h3>
                    <p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">{dayItems.length} รายการ</p>
                  </header>
                  <div className="min-h-28 px-1.5 py-1">
                    {dayItems.map((item) => {
                      const itemTone = typeMap.get(item.leaveTypeCode) || UNKNOWN_TONE;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openDetail(item)}
                          className={cn(
                            "mb-1 w-full rounded-md px-1.5 py-1 text-left text-[11px] leading-4 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            itemTone.surfaceClass,
                            itemTone.textClass,
                            item.statusCode === "pending" && "border border-dashed border-current/40",
                          )}
                        >
                          <span className="block truncate font-medium">{item.employeeName}</span>
                          <span className="block truncate opacity-80">{item.leaveTypeName}</span>
                        </button>
                      );
                    })}
                    {!dayItems.length ? <p className="py-3 text-[11px] leading-4 text-muted-foreground">ไม่มีรายการ</p> : null}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="px-4 py-3 sm:px-5">
          {selectedRequests.length ? (
            <ul className="divide-y divide-border border-y border-border">
              {selectedRequests.map((item) => (
                <li key={item.id}><LeaveAgendaButton item={item} tone={typeMap.get(item.leaveTypeCode)} onOpen={openDetail} /></li>
              ))}
            </ul>
          ) : (
            <p className="py-10 text-center text-xs leading-5 text-muted-foreground">ไม่มีรายการลาในวันนี้</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border px-4 py-3 sm:px-5">
        {withCustomLeaveTypes(items.map((item) => ({ code: item.leaveTypeCode, name: item.leaveTypeName }))).map((type) => (
          <span key={type.code} className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <span className={cn("size-2.5 rounded-sm", type.dotClass)} aria-hidden="true" />{type.name}
          </span>
        ))}
        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-2.5 rounded-sm border border-dashed border-muted-foreground" aria-hidden="true" />รออนุมัติ
        </span>
      </div>

      <div className="border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 sm:px-5">
          <div className="flex items-center gap-2 text-xs leading-5">
            <RiCalendarLine className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="font-medium text-foreground">{formatThaiDate(selectedDate)}</span>
            <span className="text-muted-foreground">· {selectedRequests.length} รายการ</span>
          </div>
          {view !== "daily" ? (
            <Button type="button" size="xs" variant="ghost" onClick={() => setView("daily")}>เปิดมุมมองรายวัน</Button>
          ) : null}
        </div>
        {selectedRequests.length ? (
          <ul className="divide-y divide-border px-2 pb-2 sm:px-3">
            {selectedRequests.map((item) => (
              <li key={item.id}><LeaveAgendaButton item={item} tone={typeMap.get(item.leaveTypeCode)} onOpen={openDetail} /></li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-xs leading-5 text-muted-foreground sm:px-5">ไม่มีรายการลาในวันนี้</p>
        )}
      </div>

      <HrmDialog
        open={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title="รายละเอียดการลา"
        description={detailItem ? `${detailItem.employeeName} · ${detailItem.leaveTypeName}` : ""}
        footer={(
          <>
            {detailItem?.attachmentUrl ? (
              <a
                href={detailItem.attachmentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                เปิดหลักฐานแนบ
              </a>
            ) : null}
            <Button type="button" variant="secondary" onClick={() => setDetailItem(null)}>ปิด</Button>
          </>
        )}
      >
        {detailItem ? (
          <div className="mt-3 space-y-3">
            <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">ช่วงที่ลา</dt><dd className="mt-0.5 font-medium text-foreground">{formatDateRange(detailItem.startOn, detailItem.endOn)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">จำนวนวัน</dt><dd className="mt-0.5 font-medium text-foreground">{formatDays(detailItem.days)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">สถานะ</dt><dd className="mt-0.5"><Chip variant="caption" color={statusColor(detailItem.statusCode)}>{detailItem.statusName}</Chip></dd></div>
              <div><dt className="text-xs text-muted-foreground">ประเภท</dt><dd className="mt-0.5 inline-flex items-center gap-2 font-medium text-foreground"><span className={cn("size-2.5 rounded-sm", tone?.dotClass || UNKNOWN_TONE.dotClass)} aria-hidden="true" />{detailItem.leaveTypeName}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">เหตุผล</dt><dd className="mt-0.5 whitespace-pre-wrap text-foreground">{detailItem.reason || "ไม่ได้ระบุเหตุผล"}</dd></div>
            </dl>
            {actionError ? <p role="alert" className="rounded-md border border-status-danger/30 bg-status-danger/10 px-3 py-2 text-xs text-status-danger">{actionError}</p> : null}
            {canDecide || canEditOwn ? (
              <div className="grid gap-2 border-t border-border pt-3">
                {canDecide ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" leadingIcon={RiCheckLine} disabled={busy} onClick={() => decide("approved")}>อนุมัติ</Button>
                    <Button type="button" variant="outline" leadingIcon={RiCloseLine} disabled={busy} onClick={() => decide("rejected")}>ไม่อนุมัติ</Button>
                  </div>
                ) : null}
                {canEditOwn ? (
                  <Button type="button" variant="outline" leadingIcon={RiEditLine} onClick={() => { onEdit?.(detailItem); setDetailItem(null); }}>แก้ไขคำขอ</Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </HrmDialog>
    </Surface>
  );
}

export default LeaveCalendarView;
