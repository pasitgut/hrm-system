"use client";
import { useState, useEffect, useRef, useId, type FormEvent } from "react";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Search,
  Plus,
  Users,
  LogOut,
  CalendarDays,
  MapPin,
  Clock,
  UserRound,
  ClipboardList,
  MessageSquare,
  BarChart3,
  CheckCircle2,
  Copy,
  Download,
  ChevronDown,
  Menu,
  X,
  Settings2,
  Check,
  Trash2,
  LockKeyhole,
  ArrowLeft,
  Radio,
  FileText,
  UserCog,
  CircleAlert,
} from "lucide-react";
import { logout } from "@/lib/client/auth";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getRoleShortLabel } from "@/lib/auth/roles";
import { api, fetcher } from "./client";
import { FontScaleControl } from "./font-scale";
import { FeedbackDashboard, InternalErrorsDashboard } from "./feedback-dashboard";
import {
  dateLabel,
  evaluationScore,
  grade,
  isEvaluationExemptPosition,
} from "@/lib/meeting/domain";
import type {
  Meeting,
  MeetingData,
  Employee,
  MeetingUser,
  Topic,
  Participant,
} from "@/lib/meeting/types";
import {
  Brand,
  Avatar,
  Badge,
  Empty,
  Field,
  ActionForm,
  ErrorNote,
} from "./shared";
const tabs = [
  ["overview", "ภาพรวม", Users],
  ["topics", "หัวข้อประชุม", ClipboardList],
  ["suggestions", "ข้อเสนอแนะ", MessageSquare],
  ["evaluation", "ประเมินผล", BarChart3],
  ["attendance", "ลงชื่อเข้าร่วม", CheckCircle2],
] as const;
const formText = (v: Record<string, FormDataEntryValue>) =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)]));
function ParticipantSelect({
  people,
  value,
}: {
  people: Participant[];
  value?: string;
}) {
  return (
    <Field label="ผู้เสนอ" name="participantId">
      <select name="participantId" required defaultValue={value ?? ""}>
        <option value="" disabled>
          เลือกรายชื่อ
        </option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.position}
          </option>
        ))}
      </select>
    </Field>
  );
}
function StatusSelect({ value = "pending" }: { value?: string }) {
  return (
    <Field label="สถานะ" name="status">
      <select name="status" defaultValue={value}>
        <option value="pending">รอพิจารณา</option>
        <option value="approved">อนุมัติ</option>
        <option value="followup">ติดตามผล</option>
      </select>
    </Field>
  );
}
function EmployeeMultiSelect({
  people,
  value,
  onChange,
}: {
  people: Employee[];
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const controlId = `meeting-chair-${useId()}`;
  const labelId = `${controlId}-label`;
  const optionsId = `${controlId}-options`;
  const selected = people.filter((person) => value.includes(person.id));

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  };

  return (
    <div className="field meeting-chair-field">
      <span id={labelId}>
        ประธาน <span className="required">*</span>
      </span>
      <div className="feedback-multi-select" ref={rootRef}>
        <button
          ref={triggerRef}
          className="feedback-multi-select-trigger"
          type="button"
          aria-label="ประธาน"
          aria-expanded={open}
          aria-controls={optionsId}
          aria-labelledby={labelId}
          onClick={() => setOpen((current) => !current)}
        >
          <span className={selected.length ? "has-selection" : "placeholder"}>
            {selected.length
              ? selected.length === 1
                ? selected[0].name
                : `เลือกแล้ว ${selected.length} คน`
              : "เลือกประธานจากรายชื่อพนักงาน"}
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
        <div className="feedback-multi-select-menu" id={optionsId} hidden={!open}>
          <div className="feedback-multi-select-menu-heading">
            <span>เลือกรายชื่อประธาน</span>
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={!value.length}
            >
              ล้างที่เลือก
            </button>
          </div>
          <div
            className="feedback-multi-select-options"
            role="group"
            aria-label="รายชื่อประธาน"
          >
            {people.length ? (
              people.map((person) => (
                <label
                  key={person.id}
                  className="feedback-multi-select-option"
                >
                  <input
                    type="checkbox"
                    checked={value.includes(person.id)}
                    onChange={() => toggle(person.id)}
                  />
                  <span>{person.name}</span>
                  <small>{person.position}</small>
                </label>
              ))
            ) : (
              <p className="feedback-multi-select-empty">
                ยังไม่มีรายชื่อพนักงานที่ใช้งานอยู่
              </p>
            )}
          </div>
          <p className="feedback-multi-select-hint">
            เลือกได้มากกว่าหนึ่งคน
          </p>
        </div>
      </div>
    </div>
  );
}
export function Workspace({ selection }: { selection: string }) {
  const [drawer, setDrawer] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => {
      setIsMobile(media.matches);
      if (!media.matches) setDrawer(false);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!drawer || !isMobile) return;
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    const controls = () =>
      [
        ...sidebar.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), a[href], select:not(:disabled), [tabindex="0"]',
        ),
      ].filter((el) => el.getClientRects().length);
    controls()[0]?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setDrawer(false);
      } else if (event.key === "Tab") {
        const items = controls();
        const first = items[0],
          last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    sidebar.addEventListener("keydown", handle);
    return () => {
      sidebar.removeEventListener("keydown", handle);
      menuRef.current?.focus();
    };
  }, [drawer, isMobile]);
  const router = useRouter();
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [tab, setTab] = useState("overview"),
    [toast, setToast] = useState(""),
    [commandPending, setCommandPending] = useState(false),
    [editing, setEditing] = useState(false);
  const [deletingMeetingId, setDeletingMeetingId] = useState<string | null>(null);
  const { data: user } = useSWR<MeetingUser>("/api/meeting/app/me", fetcher);
  const canEditWork = Boolean(user?.canManageMeetings);
  const canAccessEvaluations = Boolean(user?.canEvaluate);
  const canEditFeedback = Boolean(user?.canManageFeedback);
  const canSeeMeetings = user ? user.canViewMeetings : true;
  const canSeeFeedback = user ? user.canViewFeedback : true;
  const {
    data: meetings,
    error: listError,
    mutate: refreshList,
  } = useSWR<Meeting[]>(
    canSeeMeetings
      ? `/api/meeting/app/meetings?q=${encodeURIComponent(search)}`
      : null,
    fetcher,
    { refreshInterval: 5000 },
  );
  const selected = /^[a-f0-9-]{36}$/i.test(selection) ? selection : null;
  const {
    data,
    error,
    mutate: refresh,
  } = useSWR<MeetingData>(
    selected ? `/api/meeting/app/meetings/${selected}` : null,
    fetcher,
    { refreshInterval: 3000 },
  );
  useEffect(() => {
    const t = setTimeout(() => setSearch(query), 250);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => {
    if (!selection && canSeeMeetings && meetings?.length)
      router.replace(`/meetings/${meetings[0].id}`);
  }, [selection, canSeeMeetings, meetings, router]);
  useEffect(() => {
    setTab("overview");
    setEditing(false);
  }, [selection]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  const navigate = (path: string) => {
    setDrawer(false);
    router.push(path);
  };
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const removeMeeting = (meeting: Meeting) => {
    setConfirmState({
      title: `ลบการประชุม “${meeting.title}”?`,
      message: "ข้อมูลผู้เข้าร่วม หัวข้อ ข้อเสนอแนะ การลงชื่อ และผลประเมินของการประชุมนี้จะถูกลบด้วย",
      confirmLabel: "ลบการประชุม",
      onConfirm: () => void executeRemoveMeeting(meeting),
    });
  };

  const executeRemoveMeeting = async (meeting: Meeting) => {
    setDeletingMeetingId(meeting.id);
    try {
      await api(`/api/meeting/app/meetings/${meeting.id}`, {}, "DELETE");
      const refreshedMeetings = await refreshList();
      setToast(`ลบการประชุม “${meeting.title}” แล้ว`);
      if (selection === meeting.id) {
        const nextMeeting = (refreshedMeetings ?? meetings ?? []).find(
          (item) => item.id !== meeting.id,
        );
        router.replace(nextMeeting ? `/meetings/${nextMeeting.id}` : "/meetings");
      }
    } catch (cause) {
      setToast(cause instanceof Error ? cause.message : "ลบการประชุมไม่สำเร็จ");
    } finally {
      setDeletingMeetingId(null);
    }
  };
  const save = async (body: unknown) => {
    await api(`/api/meeting/app/meetings/${selected}/actions`, body);
    await Promise.all([refresh(), refreshList()]);
    setToast("บันทึกข้อมูลแล้ว");
  };
  const run = async (body: unknown) => {
    setCommandPending(true);
    try {
      await save(body);
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setCommandPending(false);
    }
  };
  const m = data?.meeting;
  return (
    <div className="workspace">
      <button
        ref={menuRef}
        hidden={drawer && isMobile}
        className="mobile-menu icon-button"
        aria-label={drawer ? "ปิดรายการการประชุม" : "เปิดรายการการประชุม"}
        aria-expanded={drawer}
        onClick={() => setDrawer(!drawer)}
      >
        {drawer ? <X size={22} /> : <Menu size={22} />}
      </button>
      {drawer && (
        <button
          className="drawer-scrim"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside
        ref={sidebarRef}
        role={drawer && isMobile ? "dialog" : undefined}
        aria-modal={drawer && isMobile ? true : undefined}
        aria-labelledby={drawer && isMobile ? "meeting-list-title" : undefined}
        className={`sidebar ${drawer ? "is-open" : ""}`}
      >
        {drawer && isMobile && (
          <button
            className="drawer-close icon-button"
            aria-label="ปิดรายการการประชุม"
            onClick={() => setDrawer(false)}
          >
            <X size={22} />
          </button>
        )}
        <Brand />
        <p className="sidebar-company">
          T.Jarusuchai International Construction Co., Ltd.
        </p>
        {canSeeMeetings && (
          <div className="sidebar-tools">
            <label className="search">
              <Search size={16} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาการประชุม"
                aria-label="ค้นหาการประชุม"
              />
            </label>
            {canEditWork && (
              <button
                className="button primary compact sidebar-create"
                onClick={() => navigate("/meetings/new")}
              >
                <Plus size={16} />
                <span>สร้าง</span>
              </button>
            )}
          </div>
        )}
        {canSeeFeedback && (
          <nav className="sidebar-quick-nav" aria-label="เมนูหลัก">
            <button
              className={`sidebar-link ${selection === "feedback" ? "selected" : ""}`}
              onClick={() => navigate("/feedback")}
            >
              <MessageSquare size={17} />
              ฟีดแบคลูกค้า
            </button>
            <button
              className={`sidebar-link ${selection === "internal-errors" ? "selected" : ""}`}
              onClick={() => navigate("/internal-errors")}
            >
              <CircleAlert size={16} />
              ความผิดพลาดภายใน
            </button>
          </nav>
        )}
        {canSeeMeetings && (
          <>
            <h2 className="sidebar-list-heading" id="meeting-list-title">
              รายการประชุม <span>{meetings?.length ?? 0}</span>
            </h2>
            <nav className="meeting-list" aria-label="รายการการประชุม">
              <ErrorNote message={listError?.message} />
              {!meetings && !listError ? (
                <div className="skeleton-list" aria-label="กำลังโหลด">
                  {[1, 2, 3].map((i) => (
                    <div className="skeleton" key={i} />
                  ))}
                </div>
              ) : (
                meetings?.map((x) => (
                  <div
                    className={`meeting-item ${selection === x.id ? "selected" : ""}`}
                    key={x.id}
                  >
                    <button
                      type="button"
                      className="meeting-item-open"
                      onClick={() => navigate(`/meetings/${x.id}`)}
                    >
                      <span className="meeting-date-tile">
                        <strong>
                          {new Intl.DateTimeFormat("th-TH", { day: "numeric", timeZone: "Asia/Bangkok" }).format(new Date(x.starts_at))}
                        </strong>
                        <small>
                          {new Intl.DateTimeFormat("th-TH", { month: "short", timeZone: "Asia/Bangkok" }).format(new Date(x.starts_at))}
                        </small>
                      </span>
                      <span className="meeting-item-copy">
                        <strong>{x.title}</strong>
                        <span className="meeting-item-bottom">
                          {x.registration_open ? (
                            <span className="registration-state">เปิดลงชื่อ</span>
                          ) : (
                            <span>{x.participant_count} คน · {x.topic_count} หัวข้อ</span>
                          )}
                          {x.state === "completed" && <span className="meeting-completed">ปิดแล้ว</span>}
                        </span>
                      </span>
                    </button>
                    {canEditWork && (
                      <button
                        type="button"
                        className="meeting-delete"
                        aria-label={`ลบการประชุม ${x.title}`}
                        title="ลบการประชุม"
                        disabled={deletingMeetingId === x.id}
                        onClick={() => void removeMeeting(x)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))
              )}
              {meetings?.length === 0 && (
                <p className="sidebar-empty">
                  {query
                    ? "ไม่พบการประชุมที่ค้นหา"
                    : "ยังไม่มีการประชุมในรายการนี้"}
                </p>
              )}
            </nav>
          </>
        )}
        <div className="sidebar-footer">
          <Link className="sidebar-link" href="/">
            <ArrowLeft size={18} />
            กลับระบบ HRM
          </Link>
          {user?.canViewEmployees && (
            <Link className="sidebar-link" href="/employees">
              <Users size={18} />
              รายชื่อพนักงาน
            </Link>
          )}
          {user?.canManageUsers && (
            <Link className="sidebar-link" href="/settings/permissions">
              <UserCog size={18} />
              บัญชีผู้ใช้
            </Link>
          )}
          <FontScaleControl />
          <div className="user-profile">
            <Avatar name={user?.name ?? "T"} />
            <div>
              <strong>{user?.name ?? "กำลังโหลด"}</strong>
              <small>
                {user
                  ? user.isSystemAdmin
                    ? "ผู้ดูแลระบบ"
                    : getRoleShortLabel(user.role)
                  : "กำลังโหลด"}
              </small>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="ออกจากระบบ"
              onClick={() => void logout()}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <main
        className={`workspace-main ${selection === "feedback" || selection === "internal-errors" ? "feedback-workspace" : ""}`}
        inert={drawer && isMobile}
      >
        <ConfirmDialog
          open={confirmState !== null}
          onOpenChange={(open) => { if (!open) setConfirmState(null); }}
          title={confirmState?.title ?? ""}
          description={confirmState?.message}
          confirmLabel={confirmState?.confirmLabel ?? "ยืนยัน"}
          destructive={confirmState?.destructive ?? true}
          onConfirm={() => {
            const action = confirmState;
            setConfirmState(null);
            action?.onConfirm();
          }}
        />
        {toast && (
          <div className="toast" role="status">
            <CheckCircle2 size={18} />
            {toast}
            <button
              className="icon-button"
              aria-label="ปิดข้อความ"
              onClick={() => setToast("")}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {selection === "new" ? (
          canEditWork ? (
            <NewMeeting
              canViewEmployees={Boolean(user?.canViewEmployees)}
              onCreated={(id) => {
                refreshList();
                navigate(`/meetings/${id}`);
              }}
            />
          ) : (
            <div className="page">
              <Empty title="ผู้บริหารดูข้อมูลและทำแบบประเมินได้">
                เลือกการประชุมจากรายการด้านซ้าย
              </Empty>
            </div>
          )
        ) : selection === "feedback" ? (
          <FeedbackDashboard canEdit={canEditFeedback} />
        ) : selection === "internal-errors" ? (
          <InternalErrorsDashboard canEdit={canEditFeedback} />
        ) : error ? (
          <div className="page">
            <ErrorNote message={error.message} />
            <Link className="button" href="/meetings">
              กลับไปรายการประชุม
            </Link>
          </div>
        ) : m && data ? (
          <>
            <header className="meeting-header">
              <div className="heading-top">
                <div className="header-tools">
                  {canEditWork && (
                    <button
                      className="button"
                      aria-label="แก้ไขข้อมูลการประชุม"
                      onClick={() => setEditing(!editing)}
                    >
                      <Settings2 size={16} />
                      <span>แก้ไขข้อมูล</span>
                    </button>
                  )}
                  <ExportMenu data={data} onMessage={setToast} canViewEvaluations={canAccessEvaluations} />
                </div>
              </div>
              <div className="heading-main">
                <div>
                  <div className="title-line">
                    <h1>{m.title}</h1>
                  </div>
                  <div className="metadata">
                    <span>
                      <CalendarDays size={16} />
                      {dateLabel(m.starts_at)}
                    </span>
                    <span>
                      <Clock size={16} />
                      {dateLabel(m.starts_at, true)} น.
                    </span>
                    <span>
                      <MapPin size={16} />
                      {m.location}
                    </span>
                    <span>
                      <UserRound size={16} />
                      {m.chair}
                    </span>
                  </div>
                </div>
                <div className="meeting-actions">
                  <Badge status={m.state} />
                  {canEditWork && m.state !== "completed" && (
                    <button
                      className={`button ${m.registration_open ? "" : "primary"}`}
                      disabled={commandPending}
                      onClick={() =>
                        run({
                          kind: "registration",
                          open: !m.registration_open,
                        })
                      }
                    >
                      {m.registration_open ? (
                        <LockKeyhole size={16} />
                      ) : (
                        <Radio size={16} />
                      )}{" "}
                      {m.registration_open ? "ปิดลงชื่อ" : "เปิดลงชื่อเข้าร่วม"}
                    </button>
                  )}
                </div>
              </div>
              {m.demo && (
                <div className="demo-note">ข้อมูลตัวอย่างสำหรับทดสอบระบบ</div>
              )}
              {canEditWork && editing && (
                <div className="edit-panel">
                  <ActionForm
                    label="บันทึกข้อมูลการประชุม"
                    submit={(v) =>
                      save({
                        kind: "info",
                        ...formText(v),
                        startsAt: new Date(`${v.startsAt}+07:00`).toISOString(),
                      })
                    }
                    onDone={() => setEditing(false)}
                  >
                    <div className="form-grid">
                      <Field
                        label="ชื่อการประชุม"
                        name="title"
                        value={m.title}
                      />
                      <Field
                        label="วันที่และเวลา (กรุงเทพฯ)"
                        name="startsAt"
                        type="datetime-local"
                        value={new Date(
                          new Date(m.starts_at).getTime() + 7 * 3600000,
                        )
                          .toISOString()
                          .slice(0, 16)}
                      />
                      <Field
                        label="สถานที่"
                        name="location"
                        value={m.location}
                      />
                      <Field label="ประธาน" name="chair" value={m.chair} />
                    </div>
                    <Field
                      label="หัวข้อการประชุมครั้งนี้"
                      name="notes"
                      type="textarea"
                      required={false}
                      value={m.notes}
                    />
                    <Field
                      label="หมายเหตุการประชุมครั้งถัดไป"
                      name="nextMeetingNote"
                      type="textarea"
                      required={false}
                      value={m.next_meeting_note}
                    />
                  </ActionForm>
                </div>
              )}
            </header>
            <nav
              className="tabs"
              role="tablist"
              aria-label="ส่วนของการประชุม"
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  const buttons = [
                    ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
                      "button",
                    ),
                  ];
                  const i = buttons.indexOf(
                    document.activeElement as HTMLButtonElement,
                  );
                  buttons[
                    (i + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) %
                      buttons.length
                  ]?.click();
                  buttons[
                    (i + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) %
                      buttons.length
                  ]?.focus();
                }
              }}
            >
              {tabs.filter(([id]) => id !== "evaluation" || canAccessEvaluations).map(([id, label, Icon]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls={`panel-${id}`}
                  id={`tab-${id}`}
                  tabIndex={tab === id ? 0 : -1}
                  className={tab === id ? "selected" : ""}
                  onClick={() => setTab(id)}
                >
                  <Icon size={17} />
                  {label}
                  {id === "topics" && <span>{data.topics.length}</span>}
                  {id === "suggestions" && (
                    <span>{data.suggestions.length}</span>
                  )}
                  {id === "attendance" && (
                    <span>
                      {data.participants.filter((x) => x.checked_in_at).length}/
                      {data.participants.length}
                    </span>
                  )}
                </button>
              ))}
            </nav>
            <div
              className="tab-content"
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
            >
              {tab === "overview" && <Overview data={data} save={save} canManageWork={canEditWork} />}
              {tab === "topics" && <Topics data={data} save={save} canManageWork={canEditWork} onMessage={setToast} />}
              {tab === "suggestions" && <Suggestions data={data} save={save} canManageWork={canEditWork} onMessage={setToast} />}
              {tab === "evaluation" && canAccessEvaluations && <Evaluations data={data} save={save} canManageWork={canEditWork} />}
              {tab === "attendance" && (
                <Attendance
                  data={data}
                  baseUrl={user?.baseUrl}
                  save={save}
                  onMessage={setToast}
                  canManageWork={canEditWork}
                />
              )}
            </div>
            <footer className="meeting-footer">
              <span>
                {m.state === "active" ? (
                  <>
                    <span className="live-dot" />
                    อัปเดตอัตโนมัติทุก 3 วินาที
                  </>
                ) : (
                  "ข้อมูลบันทึกไว้ในระบบ"
                )}{" "}
                · ผู้จัด {m.owner_name}
              </span>
              {canEditWork && m.state !== "completed" && (
                <button
                  className="text-button"
                  disabled={commandPending}
                  onClick={() =>
                    setConfirmState({
                      title: "ปิดการประชุมนี้?",
                      message: "พนักงานจะไม่สามารถลงชื่อหรือเสนอหัวข้อใหม่ได้ แต่หัวหน้ายังแก้ไขบันทึกได้",
                      confirmLabel: "ปิดการประชุม",
                      destructive: false,
                      onConfirm: () => void run({ kind: "complete" }),
                    })
                  }
                >
                  ปิดการประชุม
                </button>
              )}
            </footer>
          </>
        ) : selected ? (
          <div className="page" aria-busy="true">
            <div className="skeleton wide" />
            <div className="skeleton wide" />
            <div className="skeleton wide" />
          </div>
        ) : (
          <div className="page">
            <Empty title={canEditWork ? "เริ่มการประชุมของทีมคุณ" : "ยังไม่มีการประชุม"}>
              {canEditWork ? "สร้างการประชุม ใส่รายชื่อ และเปิดลิงก์ให้ทีมลงชื่อ" : "เมื่อมีการประชุม ระบบจะแสดงรายการให้คุณดูที่นี่"}
            </Empty>
            {canEditWork && (
              <button
                className="button primary centered"
                onClick={() => navigate("/meetings/new")}
              >
                <Plus size={17} />
                สร้างการประชุม
              </button>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
function NewMeeting({
  canViewEmployees,
  onCreated,
}: {
  canViewEmployees: boolean;
  onCreated: (id: string) => void;
}) {
  const { data: people } = useSWR<Employee[]>(
    "/api/meeting/app/employees",
    fetcher,
  );
  const [ids, setIds] = useState<string[]>([]),
    [chairIds, setChairIds] = useState<string[]>([]),
    [query, setQuery] = useState("");
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <Link className="back-link" href="/meetings">
            <ArrowLeft size={16} />
            กลับไปการประชุม
          </Link>
          <h1>สร้างการประชุม</h1>
          <p className="muted">
            เตรียมรายละเอียดและรายชื่อ ก่อนเปิดให้ทีมลงชื่อ
          </p>
        </div>
      </div>
      <ActionForm
        label="สร้างการประชุม"
        submit={async (v) => {
          if (!chairIds.length) {
            throw new Error("กรุณาเลือกประธานอย่างน้อย 1 คน");
          }
          const r = await api<{ id: string }>("/api/meeting/app/meetings", {
            ...formText(v),
            startsAt: new Date(`${v.startsAt}+07:00`).toISOString(),
            employeeIds: ids,
            chairEmployeeIds: chairIds,
          });
          onCreated(r.id);
        }}
      >
        <section className="form-section">
          <h2>รายละเอียดการประชุม</h2>
          <div className="form-grid meeting-create-grid">
            <Field
              label="ชื่อการประชุม"
              name="title"
              placeholder="เช่น ประชุมติดตามความคืบหน้าประจำเดือน"
            />
            <Field
              label="สถานที่"
              name="location"
              placeholder="ห้องประชุม หรือสถานที่นัดหมาย"
            />
            <Field
              label="วันที่และเวลา (กรุงเทพฯ)"
              name="startsAt"
              type="datetime-local"
              value={new Date(Date.now() + 7 * 3600000)
                .toISOString()
                .slice(0, 16)}
            />
            <EmployeeMultiSelect
              people={people?.filter((person) => person.active) ?? []}
              value={chairIds}
              onChange={setChairIds}
            />
          </div>
          <Field
            label="หัวข้อการประชุมครั้งนี้"
            name="notes"
            type="textarea"
            required={false}
          />
          <Field
            label="หมายเหตุการประชุมครั้งถัดไป"
            name="nextMeetingNote"
            type="textarea"
            required={false}
          />
        </section>
        <section className="form-section">
          <div className="section-heading">
            <h2>
              ผู้เข้าประชุม{" "}
              <span className="count">เลือกแล้ว {ids.length} คน</span>
            </h2>
            {canViewEmployees ? (
              <Link className="text-button" href="/employees">
                <Plus size={16} />
                จัดการรายชื่อพนักงาน
              </Link>
            ) : (
              <span className="count">จัดการรายชื่อพนักงานได้ที่ฝ่ายบุคคล (HR)</span>
            )}
          </div>
          <label className="search">
            <Search size={16} />
            <input
              aria-label="ค้นหารายชื่อพนักงาน"
              placeholder="ค้นหารายชื่อหรือตำแหน่ง"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="person-picker">
            {people
              ?.filter((p) => p.active && (p.name + p.position).includes(query))
              .map((p) => (
                <label
                  className={`person-option ${ids.includes(p.id) ? "selected" : ""}`}
                  key={p.id}
                >
                  <input
                    type="checkbox"
                    checked={ids.includes(p.id)}
                    onChange={(e) =>
                      setIds(
                        e.target.checked
                          ? [...ids, p.id]
                          : ids.filter((x) => x !== p.id),
                      )
                    }
                  />
                  <Avatar name={p.name} />
                  <span>
                    <strong>{p.name}</strong>
                    <small>{p.position}</small>
                  </span>
                </label>
              ))}
            {people?.filter((p) => p.active).length === 0 && (
              <p className="muted">
                {canViewEmployees
                  ? "ยังไม่มีพนักงาน กด “จัดการรายชื่อพนักงาน” เพื่อเตรียมรายชื่อ"
                  : "ยังไม่มีพนักงาน กรุณาติดต่อฝ่ายบุคคล (HR) เพื่อเพิ่มรายชื่อ"}
              </p>
            )}
          </div>
        </section>
      </ActionForm>
    </div>
  );
}
type SectionProps = {
  data: MeetingData;
  save: (body: unknown) => Promise<void>;
  canManageWork: boolean;
  onMessage?: (message: string) => void;
};

type ConfirmState = {
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
};
function Overview({ data, save, canManageWork }: SectionProps) {
  const { data: employees } = useSWR<Employee[]>(
    canManageWork ? "/api/meeting/app/employees" : null,
    fetcher,
  );
  const [adding, setAdding] = useState(false);
  const { participants: p, topics: t, suggestions: s } = data;
  const attendedParticipants = p.filter(
    (participant) => participant.checked_in_at,
  );
  const stats = [
    ["หัวข้อทั้งหมด", t.length, "เรื่อง"],
    [
      "เรื่องที่ปิดแล้ว",
      t.filter((x) => x.status === "approved").length,
      "เรื่อง",
    ],
    ["ต้องติดตามผล", t.filter((x) => x.status === "followup").length, "เรื่อง"],
    ["ข้อเสนอแนะ", s.length, "ข้อ"],
  ];
  return (
    <>
      <div className="summary-strip">
        {stats.map(([label, n, unit], i) => (
          <div key={label} className={`summary ${i === 2 ? "amber" : ""}`}>
            <span>{label}</span>
            <strong>
              {n}
              <small>{unit}</small>
            </strong>
          </div>
        ))}
      </div>
      {(data.meeting.notes || data.meeting.next_meeting_note) && (
        <section className="panel document-notes" aria-label="บันทึกการประชุม">
          {data.meeting.notes && (
            <div>
              <h3>หัวข้อการประชุมครั้งนี้</h3>
              <p>{data.meeting.notes}</p>
            </div>
          )}
          {data.meeting.next_meeting_note && (
            <div>
              <h3>หมายเหตุการประชุมครั้งถัดไป</h3>
              <p>{data.meeting.next_meeting_note}</p>
            </div>
          )}
        </section>
      )}
      <div className="overview-grid">
        <section className="panel">
          <div className="section-heading">
            <h2>
              ผู้เข้าประชุม{" "}
              <span className="count">{attendedParticipants.length} คน</span>
            </h2>
            {canManageWork && data.meeting.state !== "completed" && (
              <button
                className="text-button"
                onClick={() => setAdding(!adding)}
              >
                <Plus size={16} />
                เพิ่มรายชื่อ
              </button>
            )}
          </div>
          {canManageWork && adding && (
            <div className="inline-panel">
              <ActionForm
                label="เพิ่มผู้เข้าประชุม"
                submit={(v) =>
                  save({
                    kind: "participant",
                    employeeId: String(v.employeeId),
                  })
                }
                onDone={() => setAdding(false)}
              >
                <Field label="พนักงาน" name="employeeId">
                  <select name="employeeId" required defaultValue="">
                    <option value="" disabled>
                      เลือกรายชื่อที่ยังไม่อยู่ในการประชุม
                    </option>
                    {employees
                      ?.filter(
                        (x) =>
                          x.active && !p.some((y) => y.employee_id === x.id),
                      )
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} · {x.position}
                        </option>
                      ))}
                  </select>
                </Field>
              </ActionForm>
            </div>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ชื่อ–นามสกุล</th>
                  <th>ตำแหน่ง</th>
                </tr>
              </thead>
              <tbody>
                {attendedParticipants.length === 0 && (
                  <tr>
                    <td className="muted" colSpan={2}>
                      ยังไม่มีผู้เข้าร่วมประชุม
                    </td>
                  </tr>
                )}
                {attendedParticipants.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <div className="person-cell">
                        <Avatar name={x.name} />
                        <strong>{x.name}</strong>
                      </div>
                    </td>
                    <td className="muted">{x.position}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <aside className="overview-aside">
          <section className="attendance-summary">
            <div className="section-heading">
              <h3>การลงชื่อเข้าร่วม</h3>
              <Users size={19} />
            </div>
            <div className="attendance-total">
              <strong>{p.filter((x) => x.checked_in_at).length}</strong>
              <span>/ {p.length} คน</span>
            </div>
            <div className="progress-track">
              <div
                style={{
                  width: `${p.length ? (p.filter((x) => x.checked_in_at).length / p.length) * 100 : 0}%`,
                }}
              />
            </div>
            <p>
              {data.meeting.registration_open ? (
                <>
                  <span className="live-dot" />
                  เปิดรับลงชื่ออยู่
                </>
              ) : (
                "ปิดรับลงชื่ออยู่"
              )}
            </p>
          </section>
          <section className="overview-note">
            <h3>เรื่องที่ต้องเดินต่อ</h3>
            {t.filter((x) => x.status === "followup").length ? (
              t
                .filter((x) => x.status === "followup")
                .map((x) => (
                  <div className="followup-item" key={x.id}>
                    <span className="amber-dot" />
                    <div>
                      <strong>{x.title}</strong>
                      <p>{x.proposer_name}</p>
                    </div>
                  </div>
                ))
            ) : (
              <p className="muted">ยังไม่มีหัวข้อที่ต้องติดตามผล</p>
            )}
            <small className="muted">
              หัวข้อ “อนุมัติ” นับเป็นเรื่องที่ปิดแล้ว
            </small>
          </section>
        </aside>
      </div>
    </>
  );
}
function TopicForm({
  data,
  save,
  topic,
}: {
  data: MeetingData;
  save: SectionProps["save"];
  topic?: Topic;
}) {
  return (
    <ActionForm
      label={topic ? "บันทึกหัวข้อ" : "เพิ่มหัวข้อประชุม"}
      submit={(v) => save({ kind: "topic", id: topic?.id, ...formText(v) })}
    >
      <div className="form-grid">
        <ParticipantSelect
          people={data.participants}
          value={topic?.participant_id}
        />
        <StatusSelect value={topic?.status} />
      </div>
      <Field label="ชื่อหัวข้อ" name="title" value={topic?.title} />
      <Field
        label="รายละเอียด"
        name="details"
        type="textarea"
        required={false}
        value={topic?.details}
      />
      <Field
        label="มติ / ผลการพิจารณา"
        name="resolution"
        type="textarea"
        required={false}
        value={topic?.resolution}
      />
    </ActionForm>
  );
}
function Topics({ data, save, canManageWork, onMessage }: SectionProps) {
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  return (
    <>
      <ConfirmDialog
        open={confirmState !== null}
        onOpenChange={(open) => { if (!open) setConfirmState(null); }}
        title={confirmState?.title ?? ""}
        description={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel ?? "ยืนยัน"}
        destructive={confirmState?.destructive ?? true}
        onConfirm={() => {
          const action = confirmState;
          setConfirmState(null);
          action?.onConfirm();
        }}
      />
      <div className="section-heading">
        <div>
          <h2>หัวข้อประชุม</h2>
          <p className="muted">เรื่องที่เสนอ รายละเอียด และมติของการประชุม</p>
        </div>
        <span className="count">{data.topics.length} เรื่อง</span>
      </div>
      {canManageWork && (
        <details className="add-details">
          <summary>
            <Plus size={16} />
            เพิ่มหัวข้อประชุม
          </summary>
          <TopicForm data={data} save={save} />
        </details>
      )}
      {data.topics.length ? (
        data.topics.map((t, i) => (
          <article className="topic" key={t.id}>
            <div className="topic-number">{String(i + 1).padStart(2, "0")}</div>
            <div className="topic-main">
              <div className="section-heading">
                <h3>{t.title}</h3>
                <Badge status={t.status} />
              </div>
              <p className="topic-author">
                <Avatar name={t.proposer_name} />
                {t.proposer_name}
                <span>{t.proposer_position}</span>
                {t.source === "employee" && (
                  <small className="source-label">เสนอผ่านลิงก์</small>
                )}
              </p>
              {t.details && <p className="prose">{t.details}</p>}
              <div className="resolution">
                <strong>มติ / ผลการพิจารณา</strong>
                <p>{t.resolution || "ยังไม่ได้บันทึกมติ"}</p>
              </div>
              {canManageWork && (
                <div className="topic-controls">
                  <details>
                    <summary className="text-button">
                      <Settings2 size={14} />
                      แก้ไขหัวข้อและมติ
                    </summary>
                    <TopicForm data={data} save={save} topic={t} />
                  </details>
                  <button
                    className="icon-button danger"
                    aria-label={`ลบหัวข้อ ${t.title}`}
                    onClick={() =>
                      setConfirmState({
                        title: "ลบหัวข้อนี้?",
                        message: "ข้อเสนอแนะที่ผูกกับหัวข้อจะกลายเป็นข้อเสนอแนะทั่วไป",
                        confirmLabel: "ลบหัวข้อ",
                        onConfirm: () =>
                          save({ kind: "delete-topic", id: t.id }).catch((e) =>
                            onMessage?.(e instanceof Error ? e.message : String(e)),
                          ),
                      })
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </div>
          </article>
        ))
      ) : (
        <Empty title="ยังไม่มีหัวข้อประชุม">
          เพิ่มหัวข้อแรก หรือให้พนักงานเสนอผ่านลิงก์หลังลงชื่อ
        </Empty>
      )}
    </>
  );
}
function Suggestions({ data, save, canManageWork, onMessage }: SectionProps) {
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  return (
    <>
      <ConfirmDialog
        open={confirmState !== null}
        onOpenChange={(open) => { if (!open) setConfirmState(null); }}
        title={confirmState?.title ?? ""}
        description={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel ?? "ยืนยัน"}
        destructive={confirmState?.destructive ?? true}
        onConfirm={() => {
          const action = confirmState;
          setConfirmState(null);
          action?.onConfirm();
        }}
      />
      <div className="section-heading">
        <div>
          <h2>ข้อเสนอแนะของทีม</h2>
          <p className="muted">แยกตามผู้เสนอ และเชื่อมกับหัวข้อที่เกี่ยวข้อง</p>
        </div>
        <span className="count">{data.suggestions.length} ข้อ</span>
      </div>
      {canManageWork && (
        <details className="add-details">
          <summary>
            <Plus size={16} />
            บันทึกข้อเสนอแนะ
          </summary>
          <ActionForm
            label="บันทึกข้อเสนอแนะ"
            submit={(v) =>
              save({
                kind: "suggestion",
                ...formText(v),
                topicId: v.topicId ? String(v.topicId) : null,
              })
            }
          >
            <div className="form-grid">
              <ParticipantSelect people={data.participants} />
              <Field label="หัวข้อที่เกี่ยวข้อง" name="topicId" required={false}>
                <select name="topicId">
                  <option value="">ข้อเสนอแนะทั่วไป</option>
                  {data.topics.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="ข้อเสนอแนะ" name="content" type="textarea" />
          </ActionForm>
        </details>
      )}
      <div className="suggestion-grid">
        {data.participants.map((p) => {
          const ss = data.suggestions.filter((x) => x.participant_id === p.id);
          return (
            <section className="suggestion-card" key={p.id}>
              <div className="person-cell">
                <Avatar name={p.name} />
                <div>
                  <h3>{p.name}</h3>
                  <small>{p.position}</small>
                </div>
                <span className="count">{ss.length} ข้อ</span>
              </div>
              {ss.length ? (
                ss.map((s) => (
                  <div className="suggestion" key={s.id}>
                    <span className="topic-ref">
                      {s.topic_title ?? "ข้อเสนอแนะทั่วไป"}
                    </span>
                    <p className="prose">{s.content}</p>
                    {canManageWork && (
                      <button
                        className="text-button danger"
                        onClick={() =>
                          setConfirmState({
                            title: "ลบข้อเสนอแนะนี้?",
                            message: "รายการนี้จะถูกลบอย่างถาวร",
                            confirmLabel: "ลบข้อเสนอแนะ",
                            onConfirm: () =>
                              save({ kind: "delete-suggestion", id: s.id }).catch(
                                (e) => onMessage?.(e instanceof Error ? e.message : String(e)),
                              ),
                          })
                        }
                      >
                        <Trash2 size={13} />
                        ลบ
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <p className="muted no-suggestion">ยังไม่มีข้อเสนอแนะ</p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
function Evaluations({ data, save }: SectionProps) {
  const evaluableParticipants = data.participants.filter(
    (participant) =>
      participant.checked_in_at &&
      !isEvaluationExemptPosition(participant.position),
  );
  const evaluableIds = new Set(evaluableParticipants.map((participant) => participant.id));
  const ranked = data.evaluations.filter((evaluation) => evaluableIds.has(evaluation.participant_id)).sort(
    (a, b) =>
      evaluationScore(b) - evaluationScore(a) ||
      a.name.localeCompare(b.name, "th"),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function submitEvaluations(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    setSaved(false);
    try {
      await save({
        kind: "evaluations",
        evaluations: evaluableParticipants.map((participant) => ({
          participantId: participant.id,
          score: Number(values.get(`score-${participant.id}`)),
          comment: String(values.get(`comment-${participant.id}`) ?? ""),
        })),
      });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "บันทึกผลประเมินไม่สำเร็จ");
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <h2>ประเมินผลรายบุคคล</h2>
          <p className="muted">ให้คะแนนเฉพาะผู้ที่ลงชื่อเข้าร่วมประชุม ยกเว้นตำแหน่ง CEO · บันทึกพร้อมกันได้</p>
        </div>
        <span className="privacy">
          <LockKeyhole size={14} />
          เฉพาะแอดมินและผู้บริหาร
        </span>
      </div>
      <section className="score-chart panel">
        <div className="section-heading">
          <h3>สรุปคะแนนของทีม</h3>
          <span className="count">
            ประเมินแล้ว {ranked.length}/{evaluableParticipants.length} คน
          </span>
        </div>
        {!evaluableParticipants.length ? (
          <Empty title="ไม่มีรายชื่อที่ต้องประเมิน">
            รายชื่อผู้เข้าร่วมที่ลงชื่อแล้วจะแสดงที่นี่ โดยยกเว้นตำแหน่ง CEO
          </Empty>
        ) : ranked.length ? (
          <ol className="chart" aria-label="คะแนนเรียงจากมากไปน้อย">
            {ranked.map((p) => (
              <li className="chart-row" key={p.id}>
                <span>{p.name}</span>
                <div className="chart-track" aria-hidden="true">
                  <div
                    style={{ width: `${(evaluationScore(p) / 10) * 100}%` }}
                  />
                </div>
                <strong>
                  {evaluationScore(p)}
                  <small>/10</small>
                </strong>
                <span className="grade-label">
                  {grade(evaluationScore(p))}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <Empty title="ยังไม่มีผลประเมิน">
            บันทึกคะแนนรายบุคคล แล้วระบบจะเรียงคะแนนให้อัตโนมัติ
          </Empty>
        )}
        <div className="grade-key">
          <span>ดีเยี่ยม 9–10</span>
          <span>ดี 7–8</span>
          <span>พอใช้ 5–6</span>
          <span>ควรปรับปรุง 1–4</span>
        </div>
      </section>
      {evaluableParticipants.length ? (
        <form className="evaluation-batch-form" onSubmit={submitEvaluations}>
          <fieldset className="evaluation-batch-fields" disabled={pending}>
            <div className="evaluation-list">
              {evaluableParticipants.map((p) => {
                const e = data.evaluations.find((x) => x.participant_id === p.id);
                return (
                  <section className="evaluation-card" key={p.id}>
                    <div className="section-heading">
                      <div className="person-cell">
                        <Avatar name={p.name} />
                        <div>
                          <h3>{p.name}</h3>
                          <small>{p.position}</small>
                        </div>
                      </div>
                      {e ? (
                        <span className="evaluation-total">
                          {evaluationScore(e)}
                          <small>/10</small>
                          <span>{grade(evaluationScore(e))}</span>
                        </span>
                      ) : (
                        <span className="muted">ยังไม่ประเมิน</span>
                      )}
                    </div>
                    <fieldset className="rating-fieldset">
                      <legend>คะแนนรวม 1–10 สำหรับ {p.name}</legend>
                      <div className="rating-guide" aria-hidden="true">
                        <span>ต่ำ</span>
                        <span>ปานกลาง</span>
                        <span>สูง</span>
                      </div>
                      <div className="rating-scale">
                        {Array.from({ length: 10 }, (_, index) => index + 1).map(
                          (score) => (
                            <label className="rating-choice" key={score}>
                              <input
                                type="radio"
                                name={`score-${p.id}`}
                                value={score}
                                required
                                defaultChecked={e?.score === score}
                                aria-label={`${p.name}: ${score} จาก 10`}
                              />
                              <span>{score}</span>
                            </label>
                          ),
                        )}
                      </div>
                    </fieldset>
                    <Field
                      label="ความคิดเห็น"
                      name={`comment-${p.id}`}
                      type="textarea"
                      required={false}
                      value={e?.comment}
                      placeholder="จุดเด่น หรือสิ่งที่ควรพัฒนา"
                    />
                  </section>
                );
              })}
            </div>
            <ErrorNote message={error} />
            <div className="form-footer">
              <button className="button primary" type="submit" disabled={pending}>
                {pending ? "กำลังบันทึก…" : "บันทึกผลประเมินทั้งหมด"}
              </button>
              {saved && (
                <span className="saved" role="status">
                  <CheckCircle2 size={16} />
                  บันทึกแล้ว
                </span>
              )}
            </div>
          </fieldset>
        </form>
      ) : (
        <Empty title="ยังไม่มีผู้เข้าร่วมที่ลงชื่อ">
          เมื่อพนักงานลงชื่อเข้าร่วมประชุม รายชื่อจะปรากฏให้ประเมินที่นี่
        </Empty>
      )}
    </>
  );
}
function Attendance({
  data,
  baseUrl,
  save,
  onMessage,
  canManageWork,
}: SectionProps & { baseUrl?: string; onMessage: (message: string) => void }) {
  const [copied, setCopied] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const url = `${baseUrl ?? (typeof window !== "undefined" ? window.location.origin : "")}/join/${data.meeting.share_token}`;
  const attendedParticipants = data.participants.filter(
    (participant) => participant.checked_in_at,
  );
  const attended = attendedParticipants.length;
  return (
    <>
      <ConfirmDialog
        open={confirmState !== null}
        onOpenChange={(open) => { if (!open) setConfirmState(null); }}
        title={confirmState?.title ?? ""}
        description={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel ?? "ยืนยัน"}
        destructive={confirmState?.destructive ?? true}
        onConfirm={() => {
          const action = confirmState;
          setConfirmState(null);
          action?.onConfirm();
        }}
      />
      <div className="section-heading">
        <div>
          <h2>ลงชื่อเข้าร่วมประชุม</h2>
          <p className="muted">
            ส่งลิงก์ให้ทีม แล้วติดตามเวลาเข้าร่วมจากหน้านี้
          </p>
        </div>
        <span
          className={`badge ${data.meeting.registration_open ? "active" : "completed"}`}
        >
          {data.meeting.registration_open ? "เปิดลงชื่ออยู่" : "ปิดลงชื่ออยู่"}
        </span>
      </div>
      <section className="share-panel">
        <div>
          <h3>ลิงก์สำหรับผู้เข้าประชุม</h3>
          <p>เลือกชื่อ ลงชื่อ และเสนอหัวข้อเข้าระบบกลาง</p>
        </div>
        <div className="link-row">
          <input
            aria-label="ลิงก์ลงชื่อ"
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
          />
          <button
            className="button primary"
            onClick={async () => {
              try {
                if (navigator.clipboard && window.isSecureContext)
                  await navigator.clipboard.writeText(url);
                else {
                  const input =
                    document.querySelector<HTMLInputElement>(
                      ".link-row input",
                    )!;
                  input.focus();
                  input.select();
                  if (!document.execCommand("copy")) throw new Error();
                }
                setCopied(true);
                setTimeout(() => setCopied(false), 3000);
              } catch {
                onMessage("กรุณาเลือกลิงก์ในช่องแล้วคัดลอกด้วยตนเอง");
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}{" "}
            {copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}
          </button>
        </div>
        <div className="share-footer">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="text-button"
          >
            เปิดหน้าลงชื่อ
          </a>
          {canManageWork && (
            <button
              className="text-button"
              onClick={() =>
                setConfirmState({
                  title: "สร้างลิงก์ใหม่?",
                  message: "ลิงก์และสิทธิ์ส่งหัวข้อจากลิงก์เดิมจะถูกยกเลิก",
                  confirmLabel: "สร้างลิงก์ใหม่",
                  onConfirm: () =>
                    save({ kind: "rotate" }).catch((e) => onMessage(e instanceof Error ? e.message : String(e))),
                })
              }
            >
              เปลี่ยนลิงก์
            </button>
          )}
        </div>
      </section>
      <div className="section-heading attendance-heading">
        <span className="count">เข้าร่วมแล้ว {attended} คน</span>
        <span className="live-status">
          <span className="live-dot" />
          อัปเดตอัตโนมัติ
        </span>
      </div>
      <section className="panel">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>ชื่อ–นามสกุล</th>
                <th>ตำแหน่ง</th>
              </tr>
            </thead>
            <tbody>
              {attendedParticipants.length === 0 && (
                <tr>
                  <td className="muted" colSpan={2}>
                    ยังไม่มีผู้เข้าร่วมประชุม
                  </td>
                </tr>
              )}
              {attendedParticipants.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="person-cell">
                      <Avatar name={p.name} />
                      <strong>{p.name}</strong>
                    </div>
                  </td>
                  <td className="muted">{p.position}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
function ExportMenu({
  data,
  onMessage,
  canViewEvaluations,
}: {
  data: MeetingData;
  onMessage: (message: string) => void;
  canViewEvaluations: boolean;
}) {
  const [scores, setScores] = useState(false),
    [busy, setBusy] = useState(false);
  const url = `/api/meeting/export/${data.meeting.id}?scores=${canViewEvaluations && scores ? 1 : 0}`;
  async function download(format: string) {
    setBusy(true);
    try {
      const r = await fetch(`${url}&format=${format}`);
      if (!r.ok) {
        const e = await r.json();
        throw new Error(e.error);
      }
      const blob = await r.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `T.HOME-${data.meeting.id.slice(0, 8)}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10000);
      onMessage("ดาวน์โหลดเอกสารแล้ว");
    } catch (e) {
      onMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="export-menu">
      <summary className="button">
        <Download size={16} />
        Export
        <ChevronDown size={14} />
      </summary>
      <div className="export-popover">
        {canViewEvaluations && (
          <label>
            <input
              type="checkbox"
              checked={scores}
              onChange={(e) => setScores(e.target.checked)}
            />
            รวมคะแนนประเมิน
          </label>
        )}
        <button disabled={busy} onClick={() => download("xlsx")}>
          <Download size={16} />
          {busy ? "กำลังสร้างไฟล์…" : "ดาวน์โหลด Excel"}
        </button>
        <button disabled={busy} onClick={() => download("pdf")}>
          <FileText size={16} />
          {busy ? "กำลังสร้างไฟล์…" : "ดาวน์โหลด PDF"}
        </button>
        <a href={`${url}&format=html`} target="_blank" rel="noreferrer">
          <FileText size={16} />
          ดูเอกสารบนเว็บ / พิมพ์
        </a>
      </div>
    </details>
  );
}
