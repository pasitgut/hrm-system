"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  RiArrowRightLine,
  RiCalendarTodoLine,
  RiFileChartLine,
  RiTimerLine,
  RiUserSharedLine,
  RiTaskLine,
} from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { useHrmRole } from "@/components/hrm/HrmShell";
import { LeaveSummaryView } from "@/components/hrm/leave/LeaveSummaryView";
import { PageHeader, SectionHeading } from "@/components/hrm/PageHeader";
import { canAccessPage } from "@/lib/auth/page-access";
import { canManageOwnLeaveRequests, canManageOwnOtRequests } from "@/lib/auth/permissions";

function QuickLinks({ permissions }) {
  const items = [
    ...(canAccessPage(permissions, "leave")
      ? [{ label: "จัดการคำขอลา", description: "ยื่นคำขอและตรวจสอบสิทธิ์วันลา", icon: RiCalendarTodoLine, href: "/leave" }]
      : []),
    ...(canAccessPage(permissions, "work")
      ? [{ label: "ติดตามงานวันนี้", description: "ดูและอัปเดตสถานะงานที่ได้รับมอบหมาย", icon: RiTaskLine, href: "/work-tracking" }]
      : []),
    ...(canAccessPage(permissions, "ot")
      ? [{ label: "จัดการคำขอ OT", description: "ยื่นคำขอและดูชั่วโมงที่อนุมัติ", icon: RiTimerLine, href: "/ot" }]
      : []),
    ...(canAccessPage(permissions, "reports")
      ? [{ label: "ดูรายงาน", description: "กำหนดช่วงเวลาและรูปแบบรายงาน", icon: RiFileChartLine, href: "/reports" }]
      : []),
    ...(canAccessPage(permissions, "approvals")
      ? [{ label: "คิวอนุมัติ", description: "พิจารณาคำขอลาและ OT ของทีม", icon: RiUserSharedLine, href: "/approvals" }]
      : []),
  ];

  return (
    <nav aria-label="ทางลัด" className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {items.map(({ label, description, icon: Icon, href }) => (
        <Link
          href={href}
          key={href}
          className="group flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block text-sm font-medium text-foreground">{label}</strong>
            <span className="block text-xs text-muted-foreground">{description}</span>
          </span>
          <RiArrowRightLine className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
        </Link>
      ))}
    </nav>
  );
}

export default function OverviewPage() {
  const router = useRouter();
  const { permissions = [], employeeId } = useHrmRole();
  const canOpenReports = canAccessPage(permissions, "reports");
  const canOpenOt = canAccessPage(permissions, "ot");
  const canOpenLeave = canAccessPage(permissions, "leave");
  const canRequestOt = canOpenOt && canManageOwnOtRequests(permissions);
  const canRequestLeave = canOpenLeave && canManageOwnLeaveRequests(permissions);

  return (
    <div className="hrm-page">
      <PageHeader
        title="ภาพรวม"
        description="ติดตามสิทธิ์วันลาและไปยังงานที่ต้องทำได้จากจุดเดียว"
        actions={canOpenReports || canRequestOt || canRequestLeave ? (
          <>
            {canRequestLeave ? (
              <Button leadingIcon={RiCalendarTodoLine} onClick={() => router.push("/leave")}>
                ยื่นขอลา
              </Button>
            ) : null}
            {canOpenReports ? (
              <Button variant="outline" leadingIcon={RiFileChartLine} onClick={() => router.push("/reports")}>
                ดูรายงาน
              </Button>
            ) : null}
            {canRequestOt ? (
              <Button leadingIcon={RiTimerLine} onClick={() => router.push("/ot")}>
                ยื่นคำขอ OT
              </Button>
            ) : null}
          </>
        ) : null}
      />

      {employeeId && canOpenLeave ? (
        <section aria-labelledby="overview-leave-heading" className="min-w-0">
          <SectionHeading
            id="overview-leave-heading"
            title="สิทธิ์วันลาของฉัน"
            description="ยอดคงเหลือล่าสุดจากระบบวันลา"
            actions={<Button asChild size="xs" variant="ghost"><Link href="/leave">ดูรายละเอียด</Link></Button>}
          />
          <div className="mt-3">
            <LeaveSummaryView />
          </div>
        </section>
      ) : null}

      <section aria-labelledby="overview-quick-links-heading" className="min-w-0">
        <SectionHeading
          id="overview-quick-links-heading"
          title="ไปยังงาน"
          description="เปิด workflow ที่ใช้บ่อย"
          className="mb-3"
        />
        <QuickLinks permissions={permissions} />
      </section>
    </div>
  );
}
