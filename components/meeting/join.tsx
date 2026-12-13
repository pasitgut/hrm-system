"use client";
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import useSWR from "swr";
import {
  CalendarDays,
  Clock,
  MapPin,
  UserRound,
  CheckCircle2,
  Plus,
  LockKeyhole,
  ClipboardList,
  MessageSquare,
} from "lucide-react";
import { api, fetcher, uuid } from "./client";
import { dateLabel } from "@/lib/meeting/domain";
import type { Participant, Topic, Meeting } from "@/lib/meeting/types";
const FeedbackDashboard = dynamic(
  () => import("./feedback-dashboard").then((module) => module.FeedbackDashboard),
  {
    loading: () => (
      <div className="join-card" aria-busy="true" aria-label="กำลังโหลดฟีดแบค">
        <div className="skeleton wide" />
        <div className="skeleton wide" />
      </div>
    ),
  },
);
import {
  Brand,
  Avatar,
  ActionForm,
  Field,
  ErrorNote,
  Badge,
  Empty,
} from "./shared";
type JoinData = {
  meeting: Pick<
    Meeting,
    "title" | "starts_at" | "location" | "chair" | "state" | "registration_open"
  >;
  participants: Pick<Participant, "id" | "name" | "position" | "checked_in_at">[];
  attendee: Pick<Participant, "id" | "name" | "position" | "checked_in_at"> | null;
  meetingTopics: (Pick<
    Topic,
    "id" | "title" | "details" | "status" | "created_at"
  > & { participant_name: string | null })[];
  suggestions: {
    id: string;
    topic_id: string | null;
    topic_title: string | null;
    content: string;
    created_at: string;
  }[];
};
export function Join({ token }: { token: string }) {
  const { data, error, mutate } = useSWR<JoinData>(
    `/api/meeting/join/${token}`,
    fetcher,
    { refreshInterval: 3000 },
  );
  const [nonce, setNonce] = useState(0);
  const [suggestionNonce, setSuggestionNonce] = useState(0);
  const [openTopicId, setOpenTopicId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"meeting" | "feedback">("meeting");
  const requestId = useRef<string | null>(null);
  const suggestionRequestIds = useRef<Record<string, string>>({});
  async function submitSuggestion(topicId: string | null, content: string) {
    const key = topicId ?? "general";
    const requestId = (suggestionRequestIds.current[key] ??= uuid());
    await api(`/api/meeting/join/${token}`, {
      kind: "suggestion",
      topicId,
      content,
      requestId,
    });
    delete suggestionRequestIds.current[key];
    await mutate();
  }
  return (
    <main className="join-page">
      <header className="join-brand">
        <Brand />
        <span>สำหรับผู้เข้าประชุม</span>
      </header>
      {error ? (
        <section className="join-card">
          <h1>ไม่สามารถเปิดการประชุมได้</h1>
          <ErrorNote message={error.message} />
          <p className="muted">
            กรุณาติดต่อหัวหน้าเพื่อขอลิงก์ลงชื่อที่ใช้งานได้
          </p>
        </section>
      ) : !data ? (
        <div className="join-card" aria-busy="true">
          <div className="skeleton wide" />
          <div className="skeleton wide" />
        </div>
      ) : (
        <>
          <section className="join-card">
            <Badge status={data.meeting.state} />
            <h1>{data.meeting.title}</h1>
            <div className="join-metadata">
              <span>
                <CalendarDays size={17} />
                {dateLabel(data.meeting.starts_at)}
              </span>
              <span>
                <Clock size={17} />
                {dateLabel(data.meeting.starts_at, true)} น.
              </span>
              <span>
                <MapPin size={17} />
                {data.meeting.location}
              </span>
              <span>
                <UserRound size={17} />
                {data.meeting.chair}
              </span>
            </div>
            {data.attendee ? (
              <div className="checkin-success">
                <CheckCircle2 size={25} />
                <div>
                  <strong>ลงชื่อเข้าร่วมแล้ว</strong>
                  <p>{data.attendee.name}</p>
                  <small>
                    เวลา {dateLabel(data.attendee.checked_in_at!, true)} น.
                  </small>
                </div>
              </div>
            ) : data.meeting.registration_open &&
              data.meeting.state !== "completed" ? (
              <div className="checkin-form">
                <h2>ลงชื่อเข้าร่วมประชุม</h2>
                <p className="muted">
                  เลือกชื่อของคุณจากรายชื่อที่หัวหน้าเตรียมไว้
                </p>
                <ActionForm
                  label="เข้าร่วมประชุม"
                  submit={async (v) => {
                    await api(`/api/meeting/join/${token}`, {
                      kind: "checkin",
                      participantId: String(v.participantId),
                    });
                    await mutate();
                  }}
                >
                  <Field label="ชื่อของคุณ" name="participantId">
                    <select name="participantId" required defaultValue="">
                      <option value="" disabled>
                        เลือกรายชื่อของคุณ
                      </option>
                      {data.participants.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.position}
                          {p.checked_in_at ? " (ลงชื่อแล้ว)" : ""}
                        </option>
                      ))}
                    </select>
                  </Field>
                </ActionForm>
                <small className="muted">
                  ระบบจะบันทึกเวลาลงชื่อให้ทันทีเมื่อกดเข้าร่วม
                </small>
              </div>
            ) : (
              <div className="join-closed">
                <LockKeyhole size={21} />
                <h2>
                  {data.meeting.state === "scheduled"
                    ? "ยังไม่เปิดลงชื่อ"
                    : "ปิดลงชื่อแล้ว"}
                </h2>
                <p>กรุณาติดต่อหัวหน้าหากต้องการเข้าร่วม</p>
              </div>
            )}
          </section>
          <div
            className="join-view-tabs"
            role="tablist"
            aria-label="เลือกเนื้อหา"
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "End") {
                event.preventDefault();
                setActiveTab("feedback");
                document.getElementById("join-feedback-tab")?.focus();
              } else if (event.key === "ArrowLeft" || event.key === "Home") {
                event.preventDefault();
                setActiveTab("meeting");
                document.getElementById("join-meeting-tab")?.focus();
              }
            }}
          >
            <button
              id="join-meeting-tab"
              type="button"
              role="tab"
              aria-selected={activeTab === "meeting"}
              aria-controls="join-meeting-panel"
              tabIndex={activeTab === "meeting" ? 0 : -1}
              className={activeTab === "meeting" ? "is-active" : ""}
              onClick={() => setActiveTab("meeting")}
            >
              การประชุม
            </button>
            <button
              id="join-feedback-tab"
              type="button"
              role="tab"
              aria-selected={activeTab === "feedback"}
              aria-controls="join-feedback-panel"
              tabIndex={activeTab === "feedback" ? 0 : -1}
              className={activeTab === "feedback" ? "is-active" : ""}
              onClick={() => setActiveTab("feedback")}
            >
              ฟีดแบค
            </button>
          </div>
            <div
              id="join-meeting-panel"
              className="join-tab-panel"
              role="tabpanel"
              aria-labelledby="join-meeting-tab"
              tabIndex={0}
              hidden={activeTab !== "meeting"}
            >
          <section className="join-card">
            <div className="section-heading">
              <div>
                <h2>หัวข้อที่เสนอในที่ประชุม</h2>
                <small>หัวข้อทั้งหมดที่สมาชิกเสนอจะอยู่ในรายการนี้</small>
              </div>
              <span className="count">{data.meetingTopics.length} เรื่อง</span>
            </div>
            {data.meetingTopics.length ? (
              data.meetingTopics.map((topic) => (
                <article className="my-topic shared-topic" key={topic.id}>
                  <div className="section-heading">
                    <h3>{topic.title}</h3>
                    <Badge status={topic.status} />
                  </div>
                  <small className="muted topic-author">
                    เสนอโดย {topic.participant_name ?? "หัวหน้าทีม"} · {dateLabel(topic.created_at, true)} น.
                  </small>
                  {topic.details && <p className="prose">{topic.details}</p>}
                  {data.attendee && data.meeting.state === "active" ? (
                    <div className="topic-suggestion-actions">
                      <button
                        type="button"
                        className="button compact"
                        aria-expanded={openTopicId === topic.id}
                        aria-controls={`suggestion-for-${topic.id}`}
                        onClick={() =>
                          setOpenTopicId((current) =>
                            current === topic.id ? null : topic.id,
                          )
                        }
                      >
                        <Plus size={15} />
                        {openTopicId === topic.id
                          ? "ปิดแบบฟอร์ม"
                          : "เพิ่มข้อเสนอแนะให้หัวข้อนี้"}
                      </button>
                      <div
                        id={`suggestion-for-${topic.id}`}
                        hidden={openTopicId !== topic.id}
                      >
                        {openTopicId === topic.id && (
                          <ActionForm
                            className="inline-suggestion-form"
                            label="ส่งข้อเสนอแนะ"
                            submit={async (v) => {
                              await submitSuggestion(
                                topic.id,
                                String(v.content),
                              );
                            }}
                            onDone={() => setOpenTopicId(null)}
                          >
                            <Field
                              label="ข้อเสนอแนะสำหรับหัวข้อนี้"
                              name="content"
                              type="textarea"
                              placeholder="เพิ่มความเห็นหรือข้อเสนอสำหรับหัวข้อนี้"
                            />
                          </ActionForm>
                        )}
                      </div>
                    </div>
                  ) : !data.attendee ? (
                    <small className="muted">
                      ลงชื่อเข้าร่วมก่อน เพื่อเพิ่มข้อเสนอแนะให้หัวข้อนี้
                    </small>
                  ) : (
                    <small className="muted">
                      {data.meeting.state === "completed"
                        ? "ปิดรับข้อเสนอแนะแล้ว"
                        : "ส่งข้อเสนอแนะได้เมื่อเริ่มประชุม"}
                    </small>
                  )}
                </article>
              ))
            ) : (
              <Empty title="ยังไม่มีหัวข้อในที่ประชุม">
                สมาชิกที่ลงชื่อแล้วสามารถเพิ่มหัวข้อได้เมื่อเริ่มประชุม
              </Empty>
            )}
          </section>
          {data.attendee && (
            <>
              <section className="join-card">
                <div className="section-heading">
                  <div className="person-cell">
                    <Avatar name={data.attendee.name} />
                    <div>
                      <h2>เสนอหัวข้อประชุม</h2>
                      <small>{data.attendee.name}</small>
                    </div>
                  </div>
                  <ClipboardList size={21} />
                </div>
                {data.meeting.state === "active" ? (
                  <>
                    <p className="muted">
                      เมื่อบันทึก หัวข้อจะส่งเข้าระบบกลางให้หัวหน้าเห็นทันที
                    </p>
                    <ActionForm
                      key={nonce}
                      label="บันทึกหัวข้อเข้าประชุม"
                      submit={async (v) => {
                        requestId.current ??= uuid();
                        await api(`/api/meeting/join/${token}`, {
                          kind: "topic",
                          title: String(v.title),
                          details: String(v.details),
                          requestId: requestId.current,
                        });
                        requestId.current = null;
                        setNonce((value) => value + 1);
                        await mutate();
                      }}
                    >
                      <Field
                        label="ชื่อหัวข้อ"
                        name="title"
                        placeholder="คุณต้องการนำเรื่องอะไรเข้าประชุม?"
                      />
                      <Field
                        label="รายละเอียด"
                        name="details"
                        type="textarea"
                        required={false}
                        placeholder="ข้อมูลประกอบหรือประเด็นที่ต้องการหารือ"
                      />
                    </ActionForm>
                  </>
                ) : (
                  <p className="join-closed">
                    ปิดการประชุมแล้ว ไม่รับหัวข้อใหม่
                  </p>
                )}
              </section>
              <section className="join-card">
                <div className="section-heading">
                  <div>
                    <h2>ข้อเสนอแนะทั่วไป</h2>
                    <small>{data.attendee.name}</small>
                  </div>
                  <MessageSquare size={21} />
                </div>
                {data.meeting.state === "active" ? (
                  <>
                    <p className="muted">
                      ใช้สำหรับข้อเสนอแนะที่ไม่ได้ผูกกับหัวข้อใดหัวข้อหนึ่ง
                    </p>
                    <ActionForm
                      key={suggestionNonce}
                      label="บันทึกข้อเสนอแนะทั่วไป"
                      submit={async (v) => {
                        await submitSuggestion(null, String(v.content));
                        setSuggestionNonce((value) => value + 1);
                      }}
                    >
                      <Field
                        label="ข้อเสนอแนะทั่วไป"
                        name="content"
                        type="textarea"
                        placeholder="พิมพ์ข้อเสนอแนะของคุณ"
                      />
                    </ActionForm>
                  </>
                ) : (
                  <p className="join-closed">
                    ปิดการประชุมแล้ว ไม่รับข้อเสนอแนะใหม่
                  </p>
                )}
                {data.suggestions.length ? (
                  <div className="own-suggestions">
                    <h3>ข้อเสนอแนะที่คุณส่งแล้ว</h3>
                    {data.suggestions.map((suggestion) => (
                      <article className="my-submission" key={suggestion.id}>
                        <span className="topic-ref">
                          {suggestion.topic_title ?? "ข้อเสนอแนะทั่วไป"}
                        </span>
                        <p className="prose">{suggestion.content}</p>
                        <small className="muted">
                          ส่งเมื่อ {dateLabel(suggestion.created_at, true)} น.
                        </small>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="muted no-suggestion">ยังไม่มีข้อเสนอแนะที่ส่ง</p>
                )}
              </section>
            </>
          )}
          <p className="join-footnote">
            T.HOME MEETING · ข้อมูลการประชุมของทีม
          </p>
            </div>
            <div
              id="join-feedback-panel"
              className="join-feedback-tab"
              role="tabpanel"
              aria-labelledby="join-feedback-tab"
              tabIndex={0}
              hidden={activeTab !== "feedback"}
            >
              {activeTab === "feedback" && <FeedbackDashboard meetingToken={token} />}
            </div>
        </>
      )}
    </main>
  );
}
