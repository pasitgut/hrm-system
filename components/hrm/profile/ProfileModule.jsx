"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  RiArchiveLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCalendarTodoLine,
  RiFileTextLine,
  RiShieldUserLine,
  RiTimerLine,
} from "@remixicon/react";
import { Avatar } from "@/components/ui/avatar";
import { Badge, Chip } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { PageHeader, SectionHeading } from "@/components/hrm/PageHeader";
import { useHrmRole } from "@/components/hrm/HrmShell";
import { formatThaiDate } from "@/components/hrm/employees/employee-workflow";
import { formatDateRange, formatDays, statusColor as leaveStatusColor } from "@/components/hrm/leave/leaveStatus";
import { withCustomLeaveTypes } from "@/components/hrm/leave/leaveTypes";
import { currentMonthInBangkok, formatMonthLabel, shiftMonth, statusColor as otStatusColor } from "@/components/hrm/ot/otStatus";
import { canAccessPage } from "@/lib/auth/page-access";
import { canManageOwnLeaveRequests, canManageOwnOtRequests } from "@/lib/auth/permissions";
import { getRoleLabel } from "@/lib/auth/roles";
import { calculateEmploymentTenure } from "@/lib/profile/helpers";
import { cx } from "@/utils/cx";

const WEEKLY_DAYS = [
  { value: 1, label: "วันจันทร์" },
  { value: 2, label: "วันอังคาร" },
  { value: 3, label: "วันพุธ" },
  { value: 4, label: "วันพฤหัสบดี" },
  { value: 5, label: "วันศุกร์" },
  { value: 6, label: "วันเสาร์" },
  { value: 0, label: "วันอาทิตย์" },
];

const SESSION_LABELS = {
  am: "ครึ่งเช้า",
  pm: "ครึ่งบ่าย",
};

function todayInBangkok() {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bangkok",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function initialsFor(employee) {
  const initials = `${employee?.firstName?.[0] || ""}${employee?.lastName?.[0] || ""}`;
  return initials || "พน";
}

function weeklyHolidayLabel(days) {
  if (!Array.isArray(days) || days.length === 0) return "ยังไม่ได้กำหนด";
  return WEEKLY_DAYS.filter((day) => days.includes(day.value)).map((day) => day.label).join(", ");
}

function InfoField({ label, value, mono = false }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs leading-4 text-muted-foreground">{label}</dt>
      <dd className={cx("mt-1 break-words text-sm leading-5 text-foreground", mono && "font-mono")}>
        {value || "-"}
      </dd>
    </div>
  );
}

function SummaryMetric({ label, value, helper, href, linkLabel }) {
  return (
    <div className="min-w-0">
      <p className="text-xs leading-4 text-muted-foreground">{label}</p>
      <strong className="mt-1.5 block text-lg font-semibold leading-6 tabular-nums text-foreground">{value}</strong>
      {helper ? <p className="mt-0.5 text-xs leading-4 text-muted-foreground">{helper}</p> : null}
      {href && linkLabel ? (
        <Link href={href} className="mt-1 inline-block text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {linkLabel}
        </Link>
      ) : null}
    </div>
  );
}

function QuotaCard({ type, quota }) {
  const isMissing = !quota;
  const isUncapped = quota?.annualQuotaDays == null;
  const remainingDays = quota?.remainingDays;
  const usedDays = quota?.usedDays ?? 0;
  const progress = isMissing || isUncapped || quota.annualQuotaDays === 0
    ? 0
    : Math.min(100, Math.round((usedDays / quota.annualQuotaDays) * 100));

  return (
    <article className="min-w-0 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={cx("size-2.5 rounded-full", type.dotClass)} aria-hidden="true" />
          <h3 className="text-sm font-medium leading-5 text-foreground">{type.name}</h3>
        </div>
        {isMissing ? <Chip variant="caption" color="gray">ยังไม่ตั้งค่า</Chip> : isUncapped ? <Chip variant="caption" color="cyan">ไม่จำกัด</Chip> : null}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <strong className="text-xl font-semibold tracking-tight tabular-nums text-foreground">
          {isMissing ? "—" : isUncapped ? usedDays : remainingDays}
        </strong>
        <span className="text-xs text-muted-foreground">{isUncapped ? "วันที่ใช้ไป" : "วันคงเหลือ"}</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {isMissing
          ? "ยังไม่มีข้อมูลโควตาสำหรับประเภทนี้"
          : isUncapped
            ? `ใช้ไป ${usedDays} วัน`
            : `ใช้ไป ${usedDays} จาก ${quota.annualQuotaDays} วัน`}
        {!isMissing && quota.pendingDays > 0 ? ` · รออนุมัติ ${quota.pendingDays} วัน` : ""}
      </p>
      {quota?.quotaBasis === "tenure" && quota.maxAnnualQuotaDays != null ? (
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {quota.annualQuotaDays < quota.maxAnnualQuotaDays
            ? `คิดตามอายุงาน (สูงสุด ${quota.maxAnnualQuotaDays} วัน เมื่อครบ 1 ปี)`
            : `สูงสุด ${quota.maxAnnualQuotaDays} วัน (อายุงานครบ 1 ปี)`}
        </p>
      ) : null}
      {!isUncapped && !isMissing ? (
        <div
          className="mt-3 h-1 overflow-hidden rounded-sm bg-muted"
          role="meter"
          aria-label={`ใช้สิทธิ์${type.name}ไป ${progress}%`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div className={cnSafe(type.barClass)} style={{ width: `${progress}%` }} />
        </div>
      ) : null}
    </article>
  );
}

function cnSafe(barClass) {
  return cx("h-full transition-[width]", barClass);
}

export default function ProfileModule() {
  const { permissions = [] } = useHrmRole() ?? {};
  const initialMonth = currentMonthInBangkok();
  const [otMonth, setOtMonth] = useState(initialMonth);
  const [leaveYear, setLeaveYear] = useState(() => Number(initialMonth.slice(0, 4)));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const canOpenLeave = canAccessPage(permissions, "leave");
  const canOpenOt = canAccessPage(permissions, "ot");
  const canOpenAssets = canAccessPage(permissions, "assets");
  const canOpenDocuments = canAccessPage(permissions, "documents");
  const canRequestLeave = canOpenLeave && canManageOwnLeaveRequests(permissions);
  const canRequestOt = canOpenOt && canManageOwnOtRequests(permissions);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    if (data) setUpdating(true);
    else setLoading(true);

    const params = new URLSearchParams({
      year: String(leaveYear),
      month: otMonth,
    });

    fetch(`/api/profile?${params.toString()}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "ไม่สามารถโหลดข้อมูลโปรไฟล์ได้");
        return payload;
      })
      .then((payload) => {
        if (!controller.signal.aborted) setData(payload);
      })
      .catch((fetchError) => {
        if (fetchError.name !== "AbortError" && !controller.signal.aborted) {
          setError(fetchError.message || "ไม่สามารถโหลดข้อมูลโปรไฟล์ได้");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setUpdating(false);
        }
      });

    return () => controller.abort();
  }, [leaveYear, otMonth, attempt]);

  const headerActions = (canRequestLeave || canRequestOt) ? (
    <>
      {canRequestLeave ? (
        <Button asChild variant="outline" leadingIcon={RiCalendarTodoLine}>
          <Link href="/leave">ยื่นคำขอลา</Link>
        </Button>
      ) : null}
      {canRequestOt ? (
        <Button asChild leadingIcon={RiTimerLine}>
          <Link href="/ot">ยื่นคำขอ OT</Link>
        </Button>
      ) : null}
    </>
  ) : null;

  const account = data?.account ?? null;
  const employee = data?.employee ?? null;
  const leave = data?.leave ?? null;
  const overtime = data?.overtime ?? null;
  const assets = data?.assets ?? null;
  const todayBangkok = todayInBangkok();

  const quotaMap = new Map((leave?.quotas || []).map((quota) => [quota.code, quota]));
  const leaveTypeCards = withCustomLeaveTypes(leave?.quotas || []);

  return (
    <div className="hrm-page">
      <PageHeader
        eyebrow="ข้อมูลของฉัน · โปรไฟล์"
        title="โปรไฟล์ของฉัน"
        description="ดูข้อมูลส่วนตัว ข้อมูลการทำงาน สรุปสิทธิ์วันลา และสรุปการทำงานล่วงเวลาของฉัน"
        actions={headerActions}
      />

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-status-danger/30 bg-status-danger/5 px-4 py-3 text-sm text-status-danger">
          <span>{error}</span>
          <Button type="button" size="small" variant="outline" onClick={() => setAttempt((count) => count + 1)}>
            โหลดข้อมูลใหม่
          </Button>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="space-y-4" aria-label="กำลังโหลดข้อมูลโปรไฟล์">
          <div className="h-32 animate-pulse rounded-lg border border-border bg-muted/50" />
          <div className="h-56 animate-pulse rounded-lg border border-border bg-muted/50" />
          <div className="h-44 animate-pulse rounded-lg border border-border bg-muted/50" />
        </div>
      ) : null}

      {!loading && account?.isSystemAdmin && !employee ? (
        <section aria-labelledby="profile-admin-title" className="rounded-lg border border-border bg-card p-5">
          <div className="flex flex-wrap items-start gap-4">
            <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
              <RiShieldUserLine className="size-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="profile-admin-title" className="text-base font-semibold text-foreground">{account.displayName}</h2>
                <Badge color="info">ผู้ดูแลระบบ</Badge>
              </div>
              <p className="text-sm text-muted-foreground">{account.email}</p>
              <p className="pt-2 text-sm text-muted-foreground">
                บัญชีผู้ดูแลระบบกลางนี้เป็นบัญชีสำหรับตั้งค่าและดูแลระบบ จึงไม่มีประวัติพนักงาน วันลา หรือรายการ OT ส่วนตัวผูกอยู่
              </p>
              <div className="flex flex-wrap gap-2 pt-3">
                {canAccessPage(permissions, "employees") ? (
                  <Button asChild size="small" variant="outline">
                    <Link href="/employees">ไปที่ทะเบียนพนักงาน</Link>
                  </Button>
                ) : null}
                {canAccessPage(permissions, "settings") ? (
                  <Button asChild size="small" variant="outline">
                    <Link href="/settings">ไปที่ตั้งค่าระบบ</Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {employee ? (
        <>
          {updating ? (
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
              กำลังอัปเดตข้อมูล…
            </p>
          ) : null}

          <section aria-label="สรุปตัวตนและภาพรวมของฉัน" className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3.5">
                <Avatar
                  src={employee.avatarUrl}
                  alt={`${employee.firstName} ${employee.lastName}`}
                  initials={initialsFor(employee)}
                  color="blue"
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold leading-6 text-foreground sm:text-lg">
                      {employee.prefix || ""}{employee.firstName} {employee.lastName}
                    </h2>
                    {employee.nickname ? (
                      <span className="text-sm text-muted-foreground">({employee.nickname})</span>
                    ) : null}
                  </div>
                  {(employee.firstNameEn || employee.lastNameEn) ? (
                    <p className="text-xs text-muted-foreground">
                      {[employee.firstNameEn, employee.lastNameEn].filter(Boolean).join(" ")}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    รหัสพนักงาน <span className="font-mono font-medium text-foreground">{employee.code || "-"}</span>
                    {employee.department?.name ? ` · ${employee.department.name}` : ""}
                    {employee.position?.name ? ` · ${employee.position.name}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {employee.employmentStatus?.name ? (
                  <Chip variant="caption" color={employee.employmentStatus.name === "ปฏิบัติงาน" ? "lime" : "gray"}>
                    {employee.employmentStatus.name}
                  </Chip>
                ) : null}
                <Badge color="info" variant="caption">{getRoleLabel(account?.role)}</Badge>
                <Badge color={employee.lineConnected ? "success" : "neutral"} variant="caption">
                  {employee.lineConnected ? "เชื่อมต่อ LINE แล้ว" : "ยังไม่เชื่อมต่อ LINE"}
                </Badge>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 border-t border-border pt-4 lg:grid-cols-4">
              <SummaryMetric
                label="อายุงาน"
                value={calculateEmploymentTenure(employee.startDate, employee.endDate, todayBangkok)}
                helper={`เริ่มงาน ${formatThaiDate(employee.startDate)}`}
              />
              {leave ? (
                <SummaryMetric
                  label={`วันลาที่ใช้ไป (พ.ศ. ${leave.year + 543})`}
                  value={`${leave.totals.usedDays} วัน`}
                  helper={
                    leave.totals.remainingDays != null
                      ? `คงเหลือรวม ${leave.totals.remainingDays} วัน${leave.totals.pendingDays > 0 ? ` · รออนุมัติ ${leave.totals.pendingDays} วัน` : ""}`
                      : (leave.totals.pendingDays > 0 ? `รออนุมัติ ${leave.totals.pendingDays} วัน` : "ไม่มีวันลารออนุมัติ")
                  }
                  href={canOpenLeave ? "/leave" : undefined}
                  linkLabel={canOpenLeave ? "ดูวันลา" : undefined}
                />
              ) : (
                <SummaryMetric
                  label="วันหยุดประจำสัปดาห์"
                  value={weeklyHolidayLabel(employee.weeklyHolidays)}
                />
              )}
              {overtime ? (
                <SummaryMetric
                  label={`OT อนุมัติ (${formatMonthLabel(overtime.month)})`}
                  value={`${overtime.monthSummary.approvedHours} ชม.`}
                  helper={`สะสมปี พ.ศ. ${overtime.year + 543}: ${overtime.yearSummary.approvedHours} ชม.`}
                  href={canOpenOt ? "/ot" : undefined}
                  linkLabel={canOpenOt ? "ดู OT" : undefined}
                />
              ) : (
                <SummaryMetric
                  label="ชั่วโมงทำงานปกติ"
                  value={`${employee.workHoursPerDay} ชม./วัน`}
                />
              )}
              {assets ? (
                <SummaryMetric
                  label="ทรัพย์สินที่กำลังยืม"
                  value={`${assets.activeBorrowedCount} รายการ`}
                  helper={assets.pendingCount > 0 ? `รออนุมัติ ${assets.pendingCount} รายการ` : `ประวัติทั้งหมด ${assets.totalCount} รายการ`}
                  href={canOpenAssets ? "/assets" : undefined}
                  linkLabel={canOpenAssets ? "ดูทรัพย์สิน" : undefined}
                />
              ) : (
                <SummaryMetric
                  label="ชั่วโมงทำงานปกติ"
                  value={`${employee.workHoursPerDay} ชม./วัน`}
                  helper={weeklyHolidayLabel(employee.weeklyHolidays)}
                />
              )}
            </div>
          </section>

          <section aria-labelledby="profile-info-heading" className="space-y-3">
            <SectionHeading
              id="profile-info-heading"
              title="ข้อมูลส่วนตัวและการทำงาน"
              description="ข้อมูลทะเบียนประวัติพนักงานของคุณ (หากต้องการแก้ไขข้อมูลกรุณาติดต่อฝ่ายบุคคล)"
              actions={canOpenDocuments ? (
                <Button asChild size="small" variant="outline" leadingIcon={RiFileTextLine}>
                  <Link href="/documents">เอกสารของฉัน</Link>
                </Button>
              ) : null}
            />
            <div className="grid divide-y divide-border rounded-lg border border-border bg-card lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              <div className="p-4 sm:p-5">
                <h3 className="text-sm font-semibold text-foreground">ข้อมูลส่วนตัว</h3>
                <dl className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">
                  <InfoField label="รหัสพนักงาน" value={employee.code || "-"} mono />
                  <InfoField label="ชื่อ - นามสกุล (ไทย)" value={`${employee.prefix || ""}${employee.firstName} ${employee.lastName}`} />
                  <InfoField label="ชื่อ - นามสกุล (อังกฤษ)" value={[employee.firstNameEn, employee.lastNameEn].filter(Boolean).join(" ") || "-"} />
                  <InfoField label="ชื่อเล่น" value={employee.nickname || "-"} />
                  <InfoField label="วันเกิด" value={formatThaiDate(employee.birthDate)} />
                  <InfoField label="เลขบัตรประชาชน" value={employee.citizenIdMasked || "-"} mono />
                  <InfoField label="อีเมล" value={employee.email || account?.email || "-"} />
                  <InfoField label="โทรศัพท์" value={employee.phone || "-"} />
                </dl>
              </div>
              <div className="p-4 sm:p-5">
                <h3 className="text-sm font-semibold text-foreground">ข้อมูลการทำงาน</h3>
                <dl className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">
                  <InfoField label="แผนก" value={employee.department?.name || "-"} />
                  <InfoField label="ตำแหน่ง" value={employee.position?.name || "-"} />
                  <InfoField label="ประเภทการจ้าง" value={employee.employmentType?.name || "-"} />
                  <InfoField label="สถานะพนักงาน" value={employee.employmentStatus?.name || "-"} />
                  <InfoField label="วันที่เริ่มงาน" value={formatThaiDate(employee.startDate)} />
                  <InfoField label="อายุงาน" value={calculateEmploymentTenure(employee.startDate, employee.endDate, todayBangkok)} />
                  <InfoField label="หัวหน้างาน" value={employee.managerName || "-"} />
                  <InfoField label="ชั่วโมงทำงานปกติ" value={`${employee.workHoursPerDay} ชม./วัน`} />
                  <div className="sm:col-span-2">
                    <InfoField label="วันหยุดประจำสัปดาห์" value={weeklyHolidayLabel(employee.weeklyHolidays)} />
                  </div>
                </dl>
              </div>
            </div>
          </section>

          {leave ? (
            <section aria-labelledby="profile-leave-heading" className="space-y-3">
              <SectionHeading
                id="profile-leave-heading"
                title="สรุปวันลาประจำปี"
                description={`สิทธิ์วันลาและประวัติคำขอลาในปี พ.ศ. ${leave.year + 543}`}
                actions={(
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center rounded-md border border-border bg-card">
                      <IconButton
                        icon={RiArrowLeftSLine}
                        aria-label="ปีก่อนหน้า"
                        onClick={() => setLeaveYear((year) => Math.max(2000, year - 1))}
                      />
                      <span className="min-w-24 px-2 text-center text-xs font-semibold tabular-nums text-foreground">
                        ปี พ.ศ. {leave.year + 543}
                      </span>
                      <IconButton
                        icon={RiArrowRightSLine}
                        aria-label="ปีถัดไป"
                        onClick={() => setLeaveYear((year) => Math.min(2100, year + 1))}
                      />
                    </div>
                    {canOpenLeave ? (
                      <Button asChild size="small" variant="outline">
                        <Link href="/leave">ไปหน้าวันลา</Link>
                      </Button>
                    ) : null}
                  </div>
                )}
              />

              <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="grid divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
                  {leaveTypeCards.map((type) => (
                    <QuotaCard key={type.code} type={type} quota={quotaMap.get(type.code)} />
                  ))}
                </div>

                <div className="border-t border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-4 py-2.5">
                    <h3 className="text-xs font-semibold text-foreground">รายการคำขอลาล่าสุดในปีนี้</h3>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      ทั้งหมด {leave.totals.requestCount} รายการ
                    </span>
                  </div>
                  {leave.recentRequests.length === 0 ? (
                    <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                      ยังไม่มีประวัติคำขอลาในปี พ.ศ. {leave.year + 543}
                    </p>
                  ) : (
                    <>
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full min-w-[640px] text-left">
                          <thead className="border-t border-border bg-muted/60">
                            <tr className="text-xs font-semibold text-muted-foreground">
                              <th scope="col" className="px-4 py-2.5">ประเภทการลา</th>
                              <th scope="col" className="px-4 py-2.5">ช่วงวันที่</th>
                              <th scope="col" className="px-4 py-2.5">จำนวนวัน</th>
                              <th scope="col" className="px-4 py-2.5">เหตุผล</th>
                              <th scope="col" className="px-4 py-2.5">สถานะ</th>
                            </tr>
                          </thead>
                          <tbody>
                            {leave.recentRequests.map((item) => (
                              <tr key={item.id} className="border-t border-border text-xs">
                                <td className="whitespace-nowrap px-4 py-3 font-medium text-foreground">{item.leaveTypeName}</td>
                                <td className="whitespace-nowrap px-4 py-3 text-foreground">
                                  {formatDateRange(item.startOn, item.endOn)}
                                  {SESSION_LABELS[item.session] ? (
                                    <span className="ml-1.5 text-muted-foreground">({SESSION_LABELS[item.session]})</span>
                                  ) : null}
                                </td>
                                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-foreground">{formatDays(item.days)}</td>
                                <td className="min-w-44 px-4 py-3 text-muted-foreground">{item.reason || "-"}</td>
                                <td className="whitespace-nowrap px-4 py-3">
                                  <Chip variant="caption" color={leaveStatusColor(item.statusCode)}>{item.statusName}</Chip>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="divide-y divide-border border-t border-border md:hidden">
                        {leave.recentRequests.map((item) => (
                          <article key={item.id} className="space-y-1.5 px-4 py-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-medium text-foreground">{item.leaveTypeName}</p>
                                <p className="text-xs text-muted-foreground">
                                  {formatDateRange(item.startOn, item.endOn)} · {formatDays(item.days)}
                                  {SESSION_LABELS[item.session] ? ` (${SESSION_LABELS[item.session]})` : ""}
                                </p>
                              </div>
                              <Chip variant="caption" color={leaveStatusColor(item.statusCode)}>{item.statusName}</Chip>
                            </div>
                            {item.reason ? <p className="text-xs text-muted-foreground">{item.reason}</p> : null}
                          </article>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>
          ) : null}

          {overtime ? (
            <section aria-labelledby="profile-ot-heading" className="space-y-3">
              <SectionHeading
                id="profile-ot-heading"
                title="สรุปการทำงานล่วงเวลา (OT)"
                description={`ชั่วโมง OT รายเดือน (${formatMonthLabel(overtime.month)}) และยอดสะสมปี พ.ศ. ${overtime.year + 543}`}
                actions={(
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center rounded-md border border-border bg-card">
                      <IconButton
                        icon={RiArrowLeftSLine}
                        aria-label="เดือนก่อนหน้า"
                        onClick={() => setOtMonth((month) => shiftMonth(month, -1))}
                      />
                      <span className="min-w-32 px-2 text-center text-xs font-semibold text-foreground">
                        {formatMonthLabel(overtime.month)}
                      </span>
                      <IconButton
                        icon={RiArrowRightSLine}
                        aria-label="เดือนถัดไป"
                        onClick={() => setOtMonth((month) => shiftMonth(month, 1))}
                      />
                    </div>
                    {canOpenOt ? (
                      <Button asChild size="small" variant="outline">
                        <Link href="/ot">ไปหน้า OT</Link>
                      </Button>
                    ) : null}
                  </div>
                )}
              />

              <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="grid grid-cols-2 divide-x divide-y divide-border lg:grid-cols-4 lg:divide-y-0">
                  <div className="p-4">
                    <p className="text-xs text-muted-foreground">อนุมัติแล้วเดือนนี้</p>
                    <strong className="mt-1.5 block text-lg font-semibold tabular-nums text-foreground">
                      {overtime.monthSummary.approvedHours} ชม.
                    </strong>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      ธรรมดา {overtime.monthSummary.weekdayApprovedHours} · วันหยุด {overtime.monthSummary.holidayApprovedHours} ชม.
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="text-xs text-muted-foreground">รอดำเนินการเดือนนี้</p>
                    <strong className="mt-1.5 block text-lg font-semibold tabular-nums text-foreground">
                      {overtime.monthSummary.pendingHours} ชม.
                    </strong>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {overtime.monthSummary.byStatus.pending} รายการ
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="text-xs text-muted-foreground">ไม่อนุมัติเดือนนี้</p>
                    <strong className="mt-1.5 block text-lg font-semibold tabular-nums text-foreground">
                      {overtime.monthSummary.rejectedHours} ชม.
                    </strong>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {overtime.monthSummary.byStatus.rejected} รายการ
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="text-xs text-muted-foreground">สะสมอนุมัติปี พ.ศ. {overtime.year + 543}</p>
                    <strong className="mt-1.5 block text-lg font-semibold tabular-nums text-foreground">
                      {overtime.yearSummary.approvedHours} ชม.
                    </strong>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      ธรรมดา {overtime.yearSummary.weekdayApprovedHours} · วันหยุด {overtime.yearSummary.holidayApprovedHours} ชม.
                    </p>
                  </div>
                </div>

                <div className="border-t border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-4 py-2.5">
                    <h3 className="text-xs font-semibold text-foreground">รายการคำขอ OT ในเดือน {formatMonthLabel(overtime.month)}</h3>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      ทั้งหมด {overtime.requests.length} รายการ
                    </span>
                  </div>
                  {overtime.requests.length === 0 ? (
                    <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                      ไม่มีรายการคำขอ OT ในเดือน {formatMonthLabel(overtime.month)}
                    </p>
                  ) : (
                    <>
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full min-w-[680px] text-left">
                          <thead className="border-t border-border bg-muted/60">
                            <tr className="text-xs font-semibold text-muted-foreground">
                              <th scope="col" className="px-4 py-2.5">วันที่</th>
                              <th scope="col" className="px-4 py-2.5">เวลา</th>
                              <th scope="col" className="px-4 py-2.5">ระยะเวลา</th>
                              <th scope="col" className="px-4 py-2.5">ประเภทวัน</th>
                              <th scope="col" className="px-4 py-2.5">รายละเอียดงานที่ทำ</th>
                              <th scope="col" className="px-4 py-2.5">สถานะ</th>
                            </tr>
                          </thead>
                          <tbody>
                            {overtime.requests.map((item) => (
                              <tr key={item.id} className="border-t border-border text-xs">
                                <td className="whitespace-nowrap px-4 py-3 font-medium text-foreground">{formatThaiDate(item.date)}</td>
                                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">{item.startTime} – {item.endTime}</td>
                                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-foreground">{item.durationHours} ชม.</td>
                                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                                  {item.overtimeType === "holiday" ? "วันหยุดประจำสัปดาห์" : "วันธรรมดา"}
                                </td>
                                <td className="min-w-48 px-4 py-3 text-muted-foreground">{item.reason || "-"}</td>
                                <td className="whitespace-nowrap px-4 py-3">
                                  <Chip variant="caption" color={otStatusColor(item.statusCode)}>{item.statusName}</Chip>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="divide-y divide-border border-t border-border md:hidden">
                        {overtime.requests.map((item) => (
                          <article key={item.id} className="space-y-1.5 px-4 py-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-medium text-foreground">{formatThaiDate(item.date)}</p>
                                <p className="text-xs text-muted-foreground">
                                  {item.startTime} – {item.endTime} · {item.durationHours} ชม. · {item.overtimeType === "holiday" ? "วันหยุดประจำสัปดาห์" : "วันธรรมดา"}
                                </p>
                              </div>
                              <Chip variant="caption" color={otStatusColor(item.statusCode)}>{item.statusName}</Chip>
                            </div>
                            {item.reason ? <p className="text-xs text-muted-foreground">{item.reason}</p> : null}
                          </article>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>
          ) : null}

          {assets ? (
            <section aria-labelledby="profile-assets-heading" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                  <RiArchiveLine className="size-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="profile-assets-heading" className="text-sm font-semibold text-foreground">ทรัพย์สินที่ยืมใช้งาน</h2>
                  <p className="text-xs text-muted-foreground">
                    กำลังยืม {assets.activeBorrowedCount} รายการ · รออนุมัติ {assets.pendingCount} รายการ · คืนแล้ว {assets.returnedCount} รายการ
                  </p>
                </div>
              </div>
              {canOpenAssets ? (
                <Button asChild size="small" variant="outline">
                  <Link href="/assets">ดูรายการทรัพย์สิน</Link>
                </Button>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
