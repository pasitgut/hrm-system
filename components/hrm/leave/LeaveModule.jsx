"use client";

import { useEffect, useState } from "react";
import { RiAddLine, RiFileList3Line } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { useHrmRole } from "@/components/hrm/HrmShell";
import { PageHeader, SectionHeading } from "@/components/hrm/PageHeader";
import { FeedbackBanner } from "@/components/hrm/common";
import { LeaveCalendarView } from "@/components/hrm/leave/LeaveCalendarView";
import { LeaveInsightsView } from "@/components/hrm/leave/LeaveInsightsView";
import { LeaveListView } from "@/components/hrm/leave/LeaveListView";
import { LeaveRequestDialog } from "@/components/hrm/leave/LeaveRequestDialog";
import { LeaveRequestPanel } from "@/components/hrm/leave/LeaveRequestPanel";
import { LeaveQuotaDialog } from "@/components/hrm/leave/LeaveQuotaDialog";
import { LeaveSummaryView } from "@/components/hrm/leave/LeaveSummaryView";
import { canManageLeaveQuotas, canManageOwnLeaveRequests, canViewCompanyLeave, canViewOwnLeaveRequests } from "@/lib/auth/permissions";

export default function LeaveModule() {
  const { permissions = [], employeeId } = useHrmRole();
  const [addOpen, setAddOpen] = useState(false);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const isTeamView = canViewCompanyLeave(permissions);
  const canViewLeaveData = isTeamView || canViewOwnLeaveRequests(permissions);
  const canRequestOwnLeave = canManageOwnLeaveRequests(permissions);
  const canManageQuotas = canManageLeaveQuotas(permissions);

  function bump() {
    setRefreshKey((current) => current + 1);
  }

  useEffect(() => {
    let cancelled = false;
    if (!canViewLeaveData) {
      setItems([]);
      setLoading(false);
      setLoadError("");
      return () => { cancelled = true; };
    }
    setLoading(true);
    setLoadError("");

    fetch("/api/leave?status=all")
      .then((response) => {
        if (!response.ok) throw new Error("failed to load");
        return response.json();
      })
      .then((payload) => {
        if (!cancelled) setItems(payload.items || []);
      })
      .catch(() => {
        if (!cancelled) setLoadError("ไม่สามารถโหลดรายการวันลาได้ กรุณาลองใหม่");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [canViewLeaveData, refreshKey]);

  function handleDecision(updatedItem) {
    setItems((current) => current.map((item) => (item.id === updatedItem.id ? updatedItem : item)));
    setNotice(updatedItem.statusCode === "approved" ? "อนุมัติคำขอลาเรียบร้อยแล้ว" : "ไม่อนุมัติคำขอลาเรียบร้อยแล้ว");
    bump();
  }

  return (
    <div className="hrm-page">
      <PageHeader
        eyebrow="การทำงาน · วันลา"
        title="การลา"
        description={`ตรวจสอบสิทธิ์ ยื่นคำขอ และติดตามการลาของคุณ${isTeamView ? "และทีม" : ""}`}
        actions={canRequestOwnLeave || (canManageQuotas && (!canViewLeaveData || !employeeId)) ? (
          <div className="flex flex-wrap items-center gap-2">
            {canManageQuotas && (!canViewLeaveData || !employeeId) ? <Button variant="outline" onClick={() => setQuotaOpen(true)}>ตั้งค่าโควตา</Button> : null}
            {canRequestOwnLeave ? <Button leadingIcon={RiAddLine} onClick={() => setAddOpen(true)}>ยื่นคำขอลา</Button> : null}
          </div>
        ) : null}
      />

      {notice ? <FeedbackBanner tone="success" onDismiss={() => setNotice("")}>{notice}</FeedbackBanner> : null}
      {loadError ? <FeedbackBanner tone="danger">{loadError}</FeedbackBanner> : null}

      {canViewLeaveData && employeeId ? (
        <section aria-labelledby="leave-balance-heading" className="min-w-0">
          <SectionHeading
            id="leave-balance-heading"
            title="สิทธิ์วันลาคงเหลือของฉัน"
            description="โควต้าประจำปี"
            className="mb-3"
            actions={(
              <>
                <span className="text-xs text-muted-foreground">ปี {new Date().getFullYear() + 543}</span>
                {canManageQuotas ? <Button size="small" variant="outline" className="min-h-10" onClick={() => setQuotaOpen(true)}>ตั้งค่าโควตา</Button> : null}
              </>
            )}
          />
          <LeaveSummaryView refreshKey={refreshKey} />
        </section>
      ) : null}

      {canViewLeaveData ? (
        <>
          <section className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.95fr)]">
            <LeaveCalendarView items={items} isTeamView={isTeamView} onEdit={setEditTarget} onUpdated={bump} />
            <LeaveRequestPanel items={items} loading={loading} permissions={permissions} onUpdated={handleDecision} />
          </section>

          <LeaveInsightsView items={items} isTeamView={isTeamView} />

          <section aria-labelledby="leave-history-heading" className="min-w-0">
            <SectionHeading
              id="leave-history-heading"
              icon={RiFileList3Line}
              title="ประวัติการลา"
              description="รายการคำขอทั้งหมดและสถานะล่าสุด"
              className="mb-3"
            />
            <LeaveListView
              items={items}
              loading={loading}
              onEdit={(item) => setEditTarget(item)}
              onCancelled={() => { bump(); setNotice("ยกเลิกคำขอลาเรียบร้อยแล้ว"); }}
            />
          </section>
        </>
      ) : null}

      {canRequestOwnLeave ? (
        <LeaveRequestDialog
          open={addOpen}
          mode="create"
          onClose={() => setAddOpen(false)}
          onSaved={() => { bump(); setNotice("ส่งคำขอลาเรียบร้อยแล้ว รอการอนุมัติ"); }}
        />
      ) : null}
      <LeaveRequestDialog
        open={Boolean(editTarget)}
        mode="edit"
        initialValues={editTarget}
        onClose={() => setEditTarget(null)}
        onSaved={() => { bump(); setNotice("บันทึกการแก้ไขคำขอลาเรียบร้อยแล้ว"); setEditTarget(null); }}
      />
      <LeaveQuotaDialog
        open={quotaOpen}
        onClose={() => setQuotaOpen(false)}
        onSaved={() => { bump(); setNotice("บันทึกโควต้าวันลาเรียบร้อยแล้ว"); }}
      />
    </div>
  );
}
