"use client";

/* Hallmark · pre-emit critique: P4 H4 E4 S5 R5 V4 */
import Image from "next/image";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  ImagePlus,
  LoaderCircle,
  MessageSquareText,
  Plus,
  Search,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { api, apiFormData, ApiRequestError, fetcher } from "./client";
import { optimizeImageFile } from "@/lib/client/optimize-image";
import { uploadImage } from "@/lib/client/upload-image";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  feedbackValidationFieldLabels,
  validateFeedbackSubmission,
  type FeedbackValidationErrors,
  type FeedbackValidationField,
} from "@/lib/meeting/feedback-validation";
import {
  FEEDBACK_IMAGE_ACCEPT,
  FEEDBACK_IMAGE_MIME_TYPES,
  MAX_FEEDBACK_IMAGE_SIZE,
  MAX_FEEDBACK_IMAGES,
  type FeedbackImageMetadata,
} from "@/lib/meeting/feedback-image-config";
import type { Employee } from "@/lib/meeting/types";
import { DateInput, ErrorNote } from "./shared";

type Sentiment = "compliment" | "complaint" | "late";
type SentimentFilter = "all" | "compliment" | "complaint";
type InternalErrorFilter = "all" | "late" | "wrong_report";
type OtherFeedbackType = "late" | "wrong_report";
type FollowUp = "none" | "open" | "closed";
type ComplaintSeverity = "low" | "medium" | "high";
type PendingFeedbackImage = { file: File; previewUrl: string };
type FeedbackRecord = {
  id: string;
  customer_name: string;
  house_number: string;
  inspection_round: string;
  received_date: string;
  channel: string;
  category: string;
  employee_id: string | null;
  employee_name: string;
  sentiment: Sentiment;
  other_type: OtherFeedbackType | null;
  content: string;
  follow_up_status: FollowUp;
  severity: ComplaintSeverity | null;
  resolution: string;
  cost: number | string;
  created_at: string;
  images: FeedbackImageMetadata[];
};
type MonthCost = {
  month: string;
  complaintCost: number | string;
};
type Breakdown = {
  label: string;
  compliments: number;
  complaints: number;
  otherCount: number;
};
type FeedbackData = {
  employees: Employee[];
  feedback: FeedbackRecord[];
  followUps: FeedbackRecord[];
  summary: {
    total: number;
    compliments: number;
    complaints: number;
    otherCount: number;
    openComplaints: number;
    complaintCost: number | string;
  };
  trend: MonthCost[];
  categories: Breakdown[];
  employeesReport: Breakdown[];
  channels: Breakdown[];
  years: number[];
  internalSummary?: {
    total: number;
    lateArrivals: number;
    wrongReports: number;
  };
  internalTrend?: Array<{
    month: string;
    lateArrivals: number;
    wrongReports: number;
  }>;
};

const CATEGORY_SEPARATOR = "\u001f";
const feedbackChannelLabel = (channel: string) => channel === "หน้างาน" ? "ทำประเมิน" : channel;
const FEEDBACK_CATEGORIES = [
  "ความละเอียดงานตรวจ",
  "มารยาท / การสื่อสารของช่าง",
  "ความตรงต่อเวลา",
  "การทำงานของพนักงาน",
  "อุปกรณ์การตรวจ",
  "การอธิบายการตรวจสอบของพนักงาน",
  "รายงานผลตรวจ",
  "การนัดหมาย / แอดมิน",
  "ราคา / ค่าบริการ",
  "การติดตามแก้ไข",
  "อื่น ๆ",
];

function complaintRoundName(value: string) {
  const round = value.trim();
  if (!round) return "ไม่ระบุรอบ";
  const match = /^(?:รอบ(?:ที่)?\s*)?(\d+)$/.exec(round);
  if (match) return `รอบ ${Number(match[1])}`;
  return round.startsWith("รอบ") ? round : `อื่น ๆ · ${round}`;
}

function splitCategories(value: string) {
  return value.split(CATEGORY_SEPARATOR).map((category) => category.trim()).filter(Boolean);
}

const monthKey = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
  }).format(date);

function monthTitle(key: string) {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("th-TH", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

const monthOptions = [
  { value: "all", label: "ทั้งปี" },
  ...Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1).padStart(2, "0"),
    label: `${index + 1} · ${new Intl.DateTimeFormat("th-TH", {
      month: "long",
      timeZone: "Asia/Bangkok",
    }).format(new Date(Date.UTC(2025, index, 15)))}`,
  })),
];

function yearTitle(year: string) {
  return new Intl.DateTimeFormat("th-TH", {
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(Date.UTC(Number(year), 0, 1)));
}

function periodTitle(period: string) {
  const [year, month] = period.split("-");
  return month === "all" ? `ทั้งปี ${yearTitle(year)}` : monthTitle(period);
}

function dateLabel(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

const bahtFormatter = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function bahtLabel(value: number | string) {
  const amount = Number(value);
  return bahtFormatter.format(Number.isFinite(amount) ? amount : 0);
}

function roundChoiceFromValue(value: string) {
  const match = /^(?:รอบ(?:ที่)?\s*)?(\d+)$/.exec(value.trim());
  if (!match) return value.trim() ? "other" : "";
  return ["1", "2", "3"].includes(match[1]) ? match[1] : "other";
}

function roundOtherValue(value: string) {
  const match = /^(?:รอบ(?:ที่)?\s*)?(\d+)$/.exec(value.trim());
  return match && !["1", "2", "3"].includes(match[1]) ? match[1] : "";
}

function roundLabel(value: string) {
  const round = value.trim();
  if (!round) return "";
  return round.startsWith("รอบ") ? round : `รอบ ${round}`;
}

function todayInBangkok() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function daysSinceBangkokDate(value: string) {
  const receivedAt = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
  const todayAt = Date.parse(`${todayInBangkok()}T00:00:00Z`);
  if (!Number.isFinite(receivedAt) || !Number.isFinite(todayAt)) return 0;
  return Math.max(0, Math.floor((todayAt - receivedAt) / 86_400_000));
}

function monthShort(key: string) {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("th-TH", {
    month: "short",
    timeZone: "Asia/Bangkok",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

const chartCompactFormatter = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function ChartPanel({
  data,
  period,
  totalCost,
  costRecordCount,
  onViewRecords,
}: {
  data: MonthCost[];
  period: string;
  totalCost: number | string;
  costRecordCount: number;
  onViewRecords: () => void;
}) {
  const values = data.map((item) => Math.max(0, Number(item.complaintCost) || 0));
  const highestCost = Math.max(0, ...values);
  const targetStep = highestCost / 4;
  const magnitude = targetStep > 0 ? 10 ** Math.floor(Math.log10(targetStep)) : 1;
  const stepFraction = [1, 2, 2.5, 5, 10].find((step) => step >= targetStep / magnitude) ?? 10;
  const stepSize = magnitude * stepFraction;
  const roundedMax = stepSize * 4;
  const hasCost = highestCost > 0;
  const left = 64;
  const right = 588;
  const top = 18;
  const bottom = 143;
  const currentMonth = todayInBangkok().slice(0, 7);
  const hasFutureMonths = data.some((item) => item.month > currentMonth);
  const slotWidth = (right - left) / Math.max(1, data.length);
  const barWidth = Math.min(42, slotWidth * 0.56);

  return (
    <section className="feedback-panel feedback-trend" aria-labelledby="feedback-trend-title">
      <div className="feedback-panel-head feedback-trend-head">
        <div className="feedback-trend-title">
          <h2 id="feedback-trend-title">Cost รายเดือน</h2>
          <p>แจกแจง Cost จากคอมเพลนตามเดือน · บาท</p>
        </div>
        <div className="feedback-trend-total">
          <div>
            <span>Cost รวมในช่วงที่เลือก</span>
            <strong>{bahtLabel(totalCost)}</strong>
          </div>
          <button type="button" className="text-button" onClick={onViewRecords} aria-haspopup="dialog">
            ดูรายการ ({costRecordCount})
          </button>
        </div>
      </div>
      {hasCost ? (
        <div className="feedback-chart-wrap">
          <svg className="feedback-chart" viewBox="0 0 600 184" role="img" aria-label={`กราฟแท่ง Cost รวมจากคอมเพลนรายเดือน${period.endsWith("-all") ? "ทั้งปี" : "ย้อนหลัง 6 เดือน"}`}>
            <defs>
              <pattern id="future-month-hatch" width="9" height="9" patternUnits="userSpaceOnUse">
                <rect width="9" height="9" fill="var(--ground)" />
                <path d="M-2 2L2-2M0 9L9 0M7 11L11 7" stroke="var(--line)" strokeWidth="3" />
              </pattern>
            </defs>
            {data.map((item, index) => item.month > currentMonth ? (
              <g key={`future-${item.month}`}>
                <rect
                  x={left + slotWidth * index + 2}
                  y={top}
                  width={Math.max(0, slotWidth - 4)}
                  height={bottom - top}
                  fill="url(#future-month-hatch)"
                >
                  <title>{monthTitle(item.month)} · ยังไม่ถึงเดือน</title>
                </rect>
              </g>
            ) : null)}
            {[0, 1, 2, 3, 4].map((step) => {
              const y = bottom - (step / 4) * (bottom - top);
              const label = chartCompactFormatter.format((step / 4) * roundedMax);
              return (
                <g key={step}>
                  <line x1={left} x2={right} y1={y} y2={y} className="chart-grid-line" />
                  <text x="28" y={y + 4} textAnchor="end" className="chart-axis-label">{label}</text>
                </g>
              );
            })}
            {data.map((item, index) => {
              const value = values[index];
              const x = left + slotWidth * index + (slotWidth - barWidth) / 2;
              const height = (value / roundedMax) * (bottom - top);
              const y = bottom - height;
              return (
                <g key={item.month}>
                  <rect x={x} y={y} width={barWidth} height={Math.max(0, height)} rx="3" className="chart-bar-cost">
                    <title>{monthTitle(item.month)} · {bahtLabel(value)}</title>
                  </rect>
                  {value > 0 && (
                    <text x={x + barWidth / 2} y={Math.max(top - 3, y - 5)} textAnchor="middle" className="chart-value-label">
                      {chartCompactFormatter.format(value)}
                    </text>
                  )}
                  <text x={left + slotWidth * index + slotWidth / 2} y="170" textAnchor="middle" className="chart-month-label">
                    {monthShort(item.month)}
                  </text>
                </g>
              );
            })}
          </svg>
          <div className="feedback-chart-legend" aria-label="คำอธิบายกราฟ">
            <span><i className="chart-legend-cost" aria-hidden="true" />Cost จากคอมเพลน</span>
            {hasFutureMonths && (
              <span>
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <rect width="12" height="12" fill="var(--ground)" />
                  <path d="M-2 3L3-2M0 12L12 0M9 14L14 9" stroke="var(--line)" strokeWidth="3" />
                </svg>
                ยังไม่ถึงเดือน
              </span>
            )}
            <span>เดือนที่ไม่มีงาน = ไม่มี Cost</span>
          </div>
        </div>
      ) : (
        <p className="feedback-empty compact">ยังไม่มี Cost จากคอมเพลนสำหรับแสดงกราฟ</p>
      )}
    </section>
  );
}

function CostFeedbackDialog({
  open,
  records,
  period,
  totalCost,
  onClose,
}: {
  open: boolean;
  records: FeedbackRecord[];
  period: string;
  totalCost: number | string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="cost-feedback-dialog"
      aria-labelledby="cost-feedback-dialog-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className="cost-feedback-dialog-inner">
        <header className="cost-feedback-dialog-head">
          <div>
            <h2 id="cost-feedback-dialog-title">รายการ Feedback ที่มี Cost</h2>
            <p>{period} · {records.length} รายการ</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="ปิดรายการ Cost"><X size={18} /></button>
        </header>
        <div className="cost-feedback-dialog-total">
          <span>Cost รวมในช่วงที่เลือก</span>
          <strong>{bahtLabel(totalCost)}</strong>
        </div>
        {records.length ? (
          <ul className="cost-feedback-list">
            {records.map((item) => {
              const houseNumber = item.house_number.trim()
                ? `บ้านเลขที่ ${item.house_number.trim()}`
                : "ไม่ระบุบ้านเลขที่";
              return (
                <li className="cost-feedback-record" key={item.id}>
                  <div className="cost-feedback-record-copy">
                    <strong>{houseNumber}</strong>
                    <small>
                      ลูกค้า {item.customer_name} · {dateLabel(item.received_date)}
                      {item.inspection_round && ` · ${roundLabel(item.inspection_round)}`}
                    </small>
                    <p>{item.content}</p>
                  </div>
                  <strong className="cost-feedback-record-amount">{bahtLabel(item.cost)}</strong>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="feedback-empty cost-feedback-empty">ไม่มีคอมเพลนที่บันทึก Cost ในช่วงเวลานี้</p>
        )}
      </div>
    </dialog>
  );
}

function BreakdownPanel({
  title,
  items,
  empty,
  className = "",
}: {
  title: string;
  items: Breakdown[];
  empty: string;
  className?: string;
}) {
  const max = Math.max(1, ...items.map((item) => item.compliments + item.complaints));
  return (
    <section className={`feedback-panel feedback-breakdown ${className}`}>
      <div className="feedback-panel-head">
        <h2>{title}</h2>
      </div>
      {items.length ? (
        <div
          className="breakdown-list"
          role="table"
          aria-label={`Feedback แยกตาม${title}`}
        >
          <div className="breakdown-row breakdown-row-heading" role="row">
            <span role="columnheader">
              {title === "พนักงาน" ? "ชื่อ" : title}
            </span>
            <span role="columnheader">สัดส่วน</span>
            <span role="columnheader" className="positive-number">คำชม</span>
            <span role="columnheader" className="negative-number">คอมเพลน</span>
          </div>
          {items.map((item) => (
            <div className="breakdown-row" role="row" key={item.label}>
              <span className="breakdown-label" role="rowheader" title={item.label}>{item.label}</span>
              <span className="breakdown-track" role="cell" aria-label={item.label + ": คำชม " + item.compliments + ", คอมเพลน " + item.complaints}>
                <i className="breakdown-positive" style={{ width: `${(item.compliments / max) * 100}%` }} />
                <i className="breakdown-negative" style={{ width: `${(item.complaints / max) * 100}%` }} />
              </span>
              <span className="breakdown-count positive-number" role="cell">{item.compliments}</span>
              <span className="breakdown-count negative-number" role="cell">{item.complaints}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="feedback-empty compact">{empty}</p>
      )}
    </section>
  );
}

function FeedbackCategoryChart({
  items,
  sentiment,
}: {
  items: Breakdown[];
  sentiment: "compliments" | "complaints";
}) {
  const isCompliment = sentiment === "compliments";
  const titleId = `feedback-category-${sentiment}-title`;
  const rows = items
    .filter((item) => item[sentiment] > 0)
    .sort((left, right) => right[sentiment] - left[sentiment] || left.label.localeCompare(right.label, "th"));
  const totalMentions = rows.reduce((sum, item) => sum + item[sentiment], 0);
  const max = Math.max(1, ...rows.map((item) => item[sentiment]));

  return (
    <section className={`feedback-category-chart ${isCompliment ? "compliment-category-chart" : "complaint-category-chart"}`} aria-labelledby={titleId}>
      <div className="feedback-panel-head feedback-chart-head">
        <div>
          <h3 id={titleId}>{isCompliment ? "หัวข้อที่ได้รับคำชม" : "หัวข้อที่โดนคอมเพลน"}</h3>
          <p>เรียงจากมากไปน้อย · 1 เรื่องติดได้หลายหัวข้อ</p>
        </div>
      </div>
      {rows.length ? (
        <ol className="complaint-category-list" aria-label={`${isCompliment ? "หัวข้อคำชม" : "หัวข้อคอมเพลน"} เรียงตามจำนวน`}>
          {rows.map((item) => {
            const count = item[sentiment];
            const percentage = Math.round((count / totalMentions) * 100);
            return (
              <li className="complaint-category-row" key={item.label}>
                <span className="complaint-category-label" title={item.label}>{item.label}</span>
                <span className="complaint-category-track" aria-hidden="true">
                  <i style={{ width: `${(count / max) * 100}%` }} />
                </span>
                <span className="complaint-category-value" aria-label={`${count} เรื่อง · ${percentage}% ของหัวข้อทั้งหมด`}>
                  {count} · {percentage}%
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="feedback-empty compact">{isCompliment ? "ยังไม่มีหัวข้อที่ได้รับคำชมในช่วงที่เลือก" : "ยังไม่มีหัวข้อคอมเพลนในช่วงที่เลือก"}</p>
      )}
    </section>
  );
}

function feedbackRoundColor(label: string, sentiment: "compliment" | "complaint") {
  if (label === "ไม่ระบุรอบ") return "var(--line)";
  const match = /^รอบ\s*(\d+)$/.exec(label);
  const colors = sentiment === "compliment"
    ? [
        "color-mix(in srgb, var(--positive) 70%, var(--ink))",
        "var(--positive)",
        "color-mix(in srgb, var(--positive) 83%, var(--ink))",
        "color-mix(in srgb, var(--positive) 90%, var(--ink))",
      ]
    : [
        "color-mix(in srgb, var(--red) 70%, var(--ink))",
        "var(--red)",
        "color-mix(in srgb, var(--red) 83%, var(--ink))",
        "color-mix(in srgb, var(--red) 90%, var(--ink))",
      ];
  if (!match) return sentiment === "compliment" ? "var(--positive)" : "var(--red)";
  return colors[(Number(match[1]) - 1) % colors.length];
}

function FeedbackRoundChart({
  records,
  sentiment,
}: {
  records: FeedbackRecord[];
  sentiment: "compliment" | "complaint";
}) {
  const isCompliment = sentiment === "compliment";
  const titleId = `feedback-round-${sentiment}-title`;
  const rows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const record of records) {
      if (record.sentiment !== sentiment) continue;
      const label = complaintRoundName(record.inspection_round);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    const sorted = [...counts].sort(([left], [right]) => {
      const leftNumber = /^รอบ\s*(\d+)$/.exec(left);
      const rightNumber = /^รอบ\s*(\d+)$/.exec(right);
      if (leftNumber && rightNumber) return Number(leftNumber[1]) - Number(rightNumber[1]);
      if (leftNumber) return -1;
      if (rightNumber) return 1;
      if (left === "ไม่ระบุรอบ") return 1;
      if (right === "ไม่ระบุรอบ") return -1;
      return left.localeCompare(right, "th");
    });
    const total = sorted.reduce((sum, [, count]) => sum + count, 0);
    const segments = sorted.map(([label, count]) => {
      const percentage = total ? (count / total) * 100 : 0;
      return {
        label,
        count,
        percentage,
        percentageLabel: percentage < 0.5 ? "<1%" : `${Math.round(percentage)}%`,
        color: feedbackRoundColor(label, sentiment),
      };
    });
    return { total, segments, unspecifiedCount: counts.get("ไม่ระบุรอบ") ?? 0 };
  }, [records, sentiment]);

  return (
    <section className="feedback-round-chart" aria-labelledby={titleId}>
      <div className="feedback-panel-head feedback-chart-head">
        <div>
          <h3 id={titleId}>{isCompliment ? "สัดส่วนรอบตรวจที่ได้รับคำชม" : "รอบตรวจที่โดนคอมเพลน"}</h3>
          <p>{rows.total} เรื่องในช่วงที่เลือก</p>
        </div>
      </div>
      {rows.segments.length ? (
        <div className="complaint-round-summary">
          <div
            className="complaint-round-bar"
            role="img"
            aria-label={`สัดส่วน${isCompliment ? "คำชม" : "คอมเพลน"}ตามรอบ: ${rows.segments.map(({ label, count, percentageLabel }) => `${label} ${percentageLabel} (${count} เรื่อง)`).join(" · ")}`}
          >
            {rows.segments.map((segment) => (
              <span
                className={`complaint-round-segment${segment.label === "ไม่ระบุรอบ" ? " unspecified" : ""}`}
                key={segment.label}
                style={{ width: `${segment.percentage}%`, backgroundColor: segment.color }}
                title={`${segment.label}: ${segment.percentageLabel} (${segment.count} เรื่อง)`}
              >
                {segment.percentage >= 8 ? segment.percentageLabel : ""}
              </span>
            ))}
          </div>
          <div className="complaint-round-legend" aria-label={`รายละเอียด${isCompliment ? "คำชม" : "คอมเพลน"}แยกตามรอบ`}>
            {rows.segments.map(({ label, count, percentageLabel, color }) => (
              <div className="complaint-round-row" key={label}>
                <i style={{ backgroundColor: color }} aria-hidden="true" />
                <span>{label}</span>
                <strong>{count} เรื่อง · {percentageLabel}</strong>
              </div>
            ))}
          </div>
          {!isCompliment && rows.unspecifiedCount > 0 && (
            <p className="complaint-round-warning" role="status">
              ไม่ระบุรอบ {rows.unspecifiedCount} เรื่อง · ควรบังคับเลือกรอบตอนบันทึกฟีดแบค
            </p>
          )}
        </div>
      ) : (
        <p className="feedback-empty compact">{isCompliment ? "ยังไม่มีคำชมในช่วงที่เลือก" : "ยังไม่มีคอมเพลนในช่วงที่เลือก"}</p>
      )}
    </section>
  );
}

function ComplimentAnalysis({
  items,
  records,
  complimentCount,
  period,
}: {
  items: Breakdown[];
  records: FeedbackRecord[];
  complimentCount: number;
  period: string;
}) {
  return (
    <section className="feedback-panel feedback-compliment-analysis" aria-labelledby="feedback-compliment-analysis-title">
      <header className="feedback-analysis-head">
        <h2 id="feedback-compliment-analysis-title">วิเคราะห์คำชม</h2>
        <span>คำชม {complimentCount} เรื่อง · {period}</span>
      </header>
      <div className="feedback-compliment-analysis-grid">
        <FeedbackCategoryChart items={items} sentiment="compliments" />
        <FeedbackRoundChart records={records} sentiment="compliment" />
      </div>
    </section>
  );
}

function ComplaintAnalysis({
  items,
  records,
  complaintCount,
  period,
}: {
  items: Breakdown[];
  records: FeedbackRecord[];
  complaintCount: number;
  period: string;
}) {
  return (
    <section className="feedback-complaint-analysis" aria-labelledby="feedback-complaint-analysis-title">
      <header className="feedback-analysis-head">
        <h2 id="feedback-complaint-analysis-title">วิเคราะห์คอมเพลน</h2>
        <span>คอมเพลน {complaintCount} เรื่อง · {period}</span>
      </header>
      <div className="feedback-complaint-analysis-grid">
        <section className="feedback-panel complaint-analysis-card">
          <FeedbackCategoryChart items={items} sentiment="complaints" />
        </section>
        <section className="feedback-panel complaint-analysis-card">
          <FeedbackRoundChart records={records} sentiment="complaint" />
        </section>
      </div>
    </section>
  );
}

function MultiSelectDropdown({
  options,
  value,
  onChange,
  hiddenName,
  separator,
  accessibleLabel,
  menuLabel,
  placeholder,
  unit,
  optionGroupLabel,
  emptyText,
  hint,
  invalid = false,
  describedBy,
}: {
  options: { value: string; label: string; historical?: boolean }[];
  value: string[];
  onChange: (value: string[]) => void;
  hiddenName: string;
  separator: string;
  accessibleLabel: string;
  menuLabel: string;
  placeholder: string;
  unit: string;
  optionGroupLabel: string;
  emptyText: string;
  hint: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionsId = `feedback-options-${useId()}`;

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

  const toggle = (option: string) => {
    onChange(value.includes(option) ? value.filter((item) => item !== option) : [...value, option]);
  };

  return (
    <div className="feedback-multi-select" ref={rootRef}>
      <button
        ref={triggerRef}
        className="feedback-multi-select-trigger"
        type="button"
        aria-label={accessibleLabel}
        aria-expanded={open}
        aria-controls={optionsId}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={value.length ? "has-selection" : "placeholder"}>
          {value.length
            ? value.length === 1
              ? value[0]
              : `เลือกแล้ว ${value.length} ${unit}`
            : placeholder}
        </span>
        <ChevronDown size={17} aria-hidden="true" />
      </button>
      <div className="feedback-multi-select-menu" id={optionsId} hidden={!open}>
          <div className="feedback-multi-select-menu-heading">
            <span>{menuLabel}</span>
            <button type="button" onClick={() => onChange([])} disabled={!value.length}>
              ล้างที่เลือก
            </button>
          </div>
          <div className="feedback-multi-select-options" role="group" aria-label={optionGroupLabel}>
            {options.length ? options.map((option) => (
              <label key={option.value} className="feedback-multi-select-option">
                <input type="checkbox" checked={value.includes(option.value)} onChange={() => toggle(option.value)} />
                <span>{option.label}</span>
                {option.historical && <small>ข้อมูลเดิม</small>}
              </label>
            )) : <p className="feedback-multi-select-empty">{emptyText}</p>}
          </div>
          <p className="feedback-multi-select-hint">{hint}</p>
      </div>
      <input type="hidden" name={hiddenName} value={value.join(separator)} />
    </div>
  );
}

function FeedbackFieldError({
  field,
  message,
}: {
  field: FeedbackValidationField;
  message?: string;
}) {
  return message ? (
    <small id={`feedback-error-${field}`} className="feedback-field-error">
      {message}
    </small>
  ) : null;
}

function FeedbackForm({
  record,
  employees,
  categories,
  channels,
  internalOnly = false,
  onSave,
  onCancel,
  busy,
  error,
  serverFieldErrors,
  onClearServerFieldError,
  onClearServerFieldErrors,
}: {
  record: FeedbackRecord | null;
  employees: Employee[];
  categories: string[];
  channels: string[];
  internalOnly?: boolean;
  onSave: (
    form: HTMLFormElement,
    images: File[],
    removeImageIds: string[],
  ) => void;
  onCancel: () => void;
  busy: boolean;
  error: string;
  serverFieldErrors: FeedbackValidationErrors;
  onClearServerFieldError: (field: FeedbackValidationField) => void;
  onClearServerFieldErrors: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const channelOptions = Array.from(
    new Set([
      "LINE OA",
      "โทรศัพท์",
      "ทำประเมิน",
      "อีเมล",
      ...channels.map(feedbackChannelLabel),
      ...(record ? [feedbackChannelLabel(record.channel)] : []),
    ]),
  );
  const categoryOptions = Array.from(
    new Set([
      ...FEEDBACK_CATEGORIES,
      ...categories,
      ...(record && record.sentiment !== "late" ? splitCategories(record.category) : []),
    ]),
  );
  const storedRound = record?.inspection_round ?? "";
  const initialRoundChoice = roundChoiceFromValue(storedRound);
  const [inspectionRoundChoice, setInspectionRoundChoice] = useState(initialRoundChoice);
  const [inspectionRoundOther, setInspectionRoundOther] = useState(() => roundOtherValue(storedRound));
  const [sentiment, setSentiment] = useState<Sentiment>(internalOnly ? "late" : record?.sentiment ?? "compliment");
  const [otherType, setOtherType] = useState<OtherFeedbackType>(record?.other_type ?? "late");
  const [otherReportContent, setOtherReportContent] = useState(() =>
    record?.sentiment === "late" && record.other_type === "wrong_report" ? record.content : "",
  );
  const [followUpStatus, setFollowUpStatus] = useState<FollowUp>(record?.follow_up_status ?? "open");
  const [channelChoice, setChannelChoice] = useState(record ? feedbackChannelLabel(record.channel) : "LINE OA");
  const [otherChannel, setOtherChannel] = useState("");
  const [selectedCategories, setSelectedCategories] = useState(() =>
    record?.sentiment === "late" ? [] : record ? splitCategories(record.category) : [FEEDBACK_CATEGORIES[0]],
  );
  const [validationErrors, setValidationErrors] = useState<FeedbackValidationErrors>({});
  const fieldErrors = { ...serverFieldErrors, ...validationErrors };
  const visibleFieldErrors = (Object.entries(fieldErrors) as [FeedbackValidationField, string][])
    .filter(([, message]) => Boolean(message));
  const clearFieldError = (field: FeedbackValidationField) => {
    setValidationErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    onClearServerFieldError(field);
  };
  const focusInvalidField = (
    form: HTMLFormElement | null,
    field: FeedbackValidationField,
  ) => {
    if (!form) return;
    const wrapper = form.querySelector<HTMLElement>(`[data-feedback-field="${field}"]`);
    const roundChoice = form.querySelector<HTMLSelectElement>('[name="inspectionRound"]');
    let target: HTMLElement | null | undefined;
    if (field === "category" || field === "employeeNames") {
      target = wrapper?.querySelector<HTMLElement>(".feedback-multi-select-trigger");
    } else if (field === "inspectionRound" && roundChoice?.value === "other") {
      target = form.querySelector<HTMLElement>('[name="inspectionRoundOther"]');
    } else if (field === "receivedDate") {
      target = wrapper?.querySelector<HTMLElement>(".date-entry-text");
    } else {
      target = form.querySelector<HTMLElement>(`[name="${field}"]:not([type="hidden"])`);
    }
    target?.focus();
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const [employeeNames, setEmployeeNames] = useState(() =>
    (record?.employee_name ?? "").split(",").map((name) => name.trim()).filter(Boolean),
  );
  const [severity, setSeverity] = useState<ComplaintSeverity>(record?.severity ?? "medium");
  const [resolution, setResolution] = useState(record?.resolution ?? "");
  const [cost, setCost] = useState(String(record?.cost ?? 0));
  const [selectedImages, setSelectedImages] = useState<PendingFeedbackImage[]>([]);
  const selectedImagesRef = useRef<PendingFeedbackImage[]>([]);
  const [removedImageIds, setRemovedImageIds] = useState<string[]>([]);
  const [imageError, setImageError] = useState("");
  const imageInputRef = useRef<HTMLInputElement>(null);
  const recordImages = record?.images ?? [];
  const remainingImageSlots = Math.max(
    0,
    MAX_FEEDBACK_IMAGES - recordImages.length + removedImageIds.length - selectedImages.length,
  );
  const employeeOptions = Array.from(new Set([
    ...employees.map((employee) => employee.name),
    ...employeeNames.filter((name) => !employees.some((employee) => employee.name === name)),
  ])).map((name) => ({
    value: name,
    label: name,
    historical: !employees.some((employee) => employee.name === name),
  }));
  const teamDropdown = (
    <MultiSelectDropdown
      options={employeeOptions}
      value={employeeNames}
      onChange={(next) => {
        setEmployeeNames(next);
        if (next.length) clearFieldError("employeeNames");
      }}
      hiddenName="employeeNames"
      separator=", "
      accessibleLabel="เลือกช่างหรือพนักงานที่เกี่ยวข้อง"
      menuLabel="เลือกทีมช่าง / พนักงาน"
      placeholder="เลือกพนักงานได้หลายคน"
      unit="คน"
      optionGroupLabel="รายชื่อช่างและพนักงาน"
      emptyText="ยังไม่มีรายชื่อพนักงาน"
      hint="เลือกได้มากกว่าหนึ่งคน"
      invalid={Boolean(fieldErrors.employeeNames)}
      describedBy={fieldErrors.employeeNames ? "feedback-error-employeeNames" : undefined}
    />
  );

  useEffect(
    () => () => {
      for (const image of selectedImagesRef.current)
        URL.revokeObjectURL(image.previewUrl);
    },
    [],
  );

  function addImages(files: File[]) {
    if (!files.length) return;
    const supportedTypes: readonly string[] = FEEDBACK_IMAGE_MIME_TYPES;
    const unsupported = files.find(
      (file) =>
        (file.type && !supportedTypes.includes(file.type)) ||
        (!file.type && !/\.(jpe?g|png|webp|gif|avif)$/i.test(file.name)),
    );
    if (unsupported) {
      setImageError("รองรับรูป JPG, PNG, WebP, GIF และ AVIF เท่านั้น");
      return;
    }
    const oversized = files.find((file) => file.size > MAX_FEEDBACK_IMAGE_SIZE);
    if (oversized) {
      setImageError(`รูป ${oversized.name} มีขนาดเกิน 5 MB`);
      return;
    }
    const uniqueFiles = files.filter(
      (file, index) =>
        files.findIndex(
          (candidate) =>
            candidate.name === file.name &&
            candidate.size === file.size &&
            candidate.lastModified === file.lastModified,
        ) === index &&
        !selectedImages.some(
          (selected) =>
            selected.file.name === file.name &&
            selected.file.size === file.size &&
            selected.file.lastModified === file.lastModified,
        ),
    );
    if (uniqueFiles.length > remainingImageSlots) {
      setImageError(`แนบรูปภาพได้ไม่เกิน ${MAX_FEEDBACK_IMAGES} รูป`);
      return;
    }

    const nextImages = [
      ...selectedImages,
      ...uniqueFiles.map((file) => ({ file, previewUrl: URL.createObjectURL(file) })),
    ];
    selectedImagesRef.current = nextImages;
    setSelectedImages(nextImages);
    setImageError("");
  }

  function removeSelectedImage(previewUrl: string) {
    URL.revokeObjectURL(previewUrl);
    const nextImages = selectedImages.filter((image) => image.previewUrl !== previewUrl);
    selectedImagesRef.current = nextImages;
    setSelectedImages(nextImages);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="feedback-dialog"
      aria-labelledby="feedback-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <form
        ref={formRef}
        className="feedback-editor"
        key={record?.id ?? "new-feedback"}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const values = new FormData(form);
          const inspectionRoundChoice = String(values.get("inspectionRound") ?? "");
          const inspectionRoundOther = String(values.get("inspectionRoundOther") ?? "");
          const nextErrors = validateFeedbackSubmission({
            sentiment,
            otherType,
            receivedDate: String(values.get("receivedDate") ?? ""),
            customerName: String(values.get("customerName") ?? ""),
            houseNumber: String(values.get("houseNumber") ?? ""),
            inspectionRound: inspectionRoundChoice === "other"
              ? inspectionRoundOther
              : inspectionRoundChoice,
            inspectionRoundChoice,
            inspectionRoundOther,
            employeeCount: employeeNames.length,
            channel: channelChoice,
            channelOther: otherChannel,
            categoryCount: selectedCategories.length,
            content: String(values.get("content") ?? ""),
            cost: String(values.get("cost") ?? "0"),
          });
          setValidationErrors(nextErrors);
          const firstInvalidField = Object.keys(nextErrors)[0] as FeedbackValidationField | undefined;
          if (firstInvalidField) {
            requestAnimationFrame(() => focusInvalidField(form, firstInvalidField));
            return;
          }
          setValidationErrors({});
          onSave(
            form,
            selectedImages.map((image) => image.file),
            removedImageIds,
          );
        }}
      >
        <header className="feedback-editor-heading">
          <h2 id="feedback-dialog-title">{internalOnly
            ? record ? "แก้ไขความผิดพลาดภายใน" : "บันทึกความผิดพลาดภายใน"
            : record ? "แก้ไขฟีดแบคลูกค้า" : "บันทึกฟีดแบคลูกค้า"}</h2>
          <button type="button" className="icon-button" onClick={onCancel} aria-label="ปิดแบบฟอร์ม" disabled={busy}>
            <X size={19} />
          </button>
        </header>
        <div className="feedback-dialog-body">
          <ErrorNote message={error} />
          {visibleFieldErrors.length > 0 && (
            <div className="feedback-validation-summary" role="alert">
              <strong>ยังบันทึกไม่ได้ กรุณาแก้ไขข้อมูลต่อไปนี้</strong>
              <ul>
                {visibleFieldErrors.map(([field, message]) => (
                  <li key={field}>
                    <button
                      type="button"
                      onClick={() => focusInvalidField(formRef.current, field)}
                    >
                      <span>{feedbackValidationFieldLabels[field]}</span>
                      <span>{message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <fieldset className="feedback-editor-fieldset" disabled={busy}>
          {internalOnly && (
            <div className="feedback-internal-form-type">
              <CircleAlert size={17} aria-hidden="true" />
              <span>รายการความผิดพลาดภายใน</span>
            </div>
          )}
          <fieldset className="feedback-sentiment-choice" hidden={internalOnly}>
            <legend>ประเภท Feedback</legend>
            <div className="feedback-sentiment-options">
              <label className={`feedback-sentiment-option ${sentiment === "compliment" ? "selected" : ""}`}>
                <input type="radio" name="sentiment-choice" value="compliment" checked={sentiment === "compliment"} onChange={() => { setSentiment("compliment"); setFollowUpStatus("none"); setSelectedCategories((current) => current.length ? current : [FEEDBACK_CATEGORIES[0]]); setValidationErrors({}); onClearServerFieldErrors(); }} />
                <ThumbsUp size={19} aria-hidden="true" />
                <span>คำชม</span>
              </label>
              <label className={`feedback-sentiment-option ${sentiment === "complaint" ? "selected complaint" : ""}`}>
                <input type="radio" name="sentiment-choice" value="complaint" checked={sentiment === "complaint"} onChange={() => { setSentiment("complaint"); if (followUpStatus === "none") setFollowUpStatus("open"); setSelectedCategories((current) => current.length ? current : [FEEDBACK_CATEGORIES[0]]); setValidationErrors({}); onClearServerFieldErrors(); }} />
                <ThumbsDown size={19} aria-hidden="true" />
                <span>คอมเพลน</span>
              </label>
              <label className={`feedback-sentiment-option ${sentiment === "late" ? "selected late" : ""}`}>
                <input type="radio" name="sentiment-choice" value="other" checked={sentiment === "late"} onChange={() => { setSentiment("late"); setValidationErrors({}); onClearServerFieldErrors(); }} />
                <CircleAlert size={19} aria-hidden="true" />
                <span>อื่นๆ</span>
              </label>
            </div>
          </fieldset>
          <input type="hidden" name="sentiment" value={sentiment} />
          {sentiment === "late" && (
            <label className="feedback-field feedback-other-type-field">
              <span>{internalOnly ? "ประเภทความผิดพลาด" : "ประเภทอื่นๆ"}</span>
              <select
                name="otherType"
                value={otherType}
                onChange={(event) => {
                  setOtherType(event.target.value as OtherFeedbackType);
                  clearFieldError("content");
                }}
              >
                <option value="late">เข้าหน้างานสาย</option>
                <option value="wrong_report">ส่งรายงานผิด</option>
              </select>
            </label>
          )}

          {sentiment === "complaint" && (
            <label className="feedback-field feedback-cost-field" data-feedback-field="cost">
              <span>Cost (บาท)</span>
              <input
                type="number"
                name="cost"
                min="0"
                max="9999999999.99"
                step="0.01"
                inputMode="decimal"
                value={cost}
                onChange={(event) => { setCost(event.target.value); clearFieldError("cost"); }}
                placeholder="0.00"
                aria-invalid={Boolean(fieldErrors.cost)}
                aria-describedby={fieldErrors.cost ? "feedback-error-cost" : undefined}
              />
              <FeedbackFieldError field="cost" message={fieldErrors.cost} />
            </label>
          )}

          <div className="feedback-form-grid">
            <label className="feedback-field" data-feedback-field="receivedDate">
              <span>{internalOnly ? "วันที่เกิดเหตุ" : "วันที่ได้รับ"}</span>
              <DateInput
                name="receivedDate"
                required
                value={record?.received_date.slice(0, 10) ?? todayInBangkok()}
                ariaInvalid={Boolean(fieldErrors.receivedDate)}
                ariaDescribedBy={fieldErrors.receivedDate ? "feedback-error-receivedDate" : undefined}
                onChange={(value) => { if (value) clearFieldError("receivedDate"); }}
              />
              <FeedbackFieldError field="receivedDate" message={fieldErrors.receivedDate} />
            </label>
            {sentiment === "late" ? (
              <>
                <label className="feedback-field" data-feedback-field="houseNumber">
                  <span>บ้านเลขที่</span>
                  <input name="houseNumber" required maxLength={100} defaultValue={record?.house_number ?? ""} placeholder="เช่น 88/1" aria-invalid={Boolean(fieldErrors.houseNumber)} aria-describedby={fieldErrors.houseNumber ? "feedback-error-houseNumber" : undefined} onChange={(event) => { if (event.currentTarget.value.trim()) clearFieldError("houseNumber"); }} />
                  <FeedbackFieldError field="houseNumber" message={fieldErrors.houseNumber} />
                </label>
                <label className="feedback-field" data-feedback-field="inspectionRound">
                  <span>รอบตรวจ</span>
                  <input name="inspectionRound" required maxLength={200} defaultValue={record?.inspection_round ?? ""} placeholder="เช่น รอบเช้า / รอบที่ 2" aria-invalid={Boolean(fieldErrors.inspectionRound)} aria-describedby={fieldErrors.inspectionRound ? "feedback-error-inspectionRound" : undefined} onChange={(event) => { if (event.currentTarget.value.trim()) clearFieldError("inspectionRound"); }} />
                  <FeedbackFieldError field="inspectionRound" message={fieldErrors.inspectionRound} />
                </label>
                <div className="feedback-field feedback-field-wide" data-feedback-field="employeeNames">
                  <span>{otherType === "wrong_report" ? "ช่าง / พนักงานที่เกี่ยวข้อง" : "ทีมที่ไปตรวจ (ช่าง / พนักงาน)"}</span>
                  {teamDropdown}
                  <FeedbackFieldError field="employeeNames" message={fieldErrors.employeeNames} />
                </div>
                {otherType === "wrong_report" && (
                  <label className="feedback-field feedback-field-wide" data-feedback-field="content">
                    <span>รายละเอียดรายงานที่ส่งผิด</span>
                    <textarea
                      name="content"
                      required
                      maxLength={10000}
                      rows={4}
                      value={otherReportContent}
                      placeholder="ระบุรายละเอียดของรายงานที่ส่งผิด"
                      aria-invalid={Boolean(fieldErrors.content)}
                      aria-describedby={fieldErrors.content ? "feedback-error-content" : undefined}
                      onChange={(event) => {
                        setOtherReportContent(event.currentTarget.value);
                        if (event.currentTarget.value.trim()) clearFieldError("content");
                      }}
                    />
                    <FeedbackFieldError field="content" message={fieldErrors.content} />
                  </label>
                )}
              </>
            ) : (
              <>
                <label className="feedback-field" data-feedback-field="inspectionRound">
                  <span>รอบตรวจ</span>
                  <select
                    name="inspectionRound"
                    value={inspectionRoundChoice}
                    aria-invalid={Boolean(fieldErrors.inspectionRound)}
                    aria-describedby={fieldErrors.inspectionRound ? "feedback-error-inspectionRound" : undefined}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setInspectionRoundChoice(value);
                      const round = Number(inspectionRoundOther);
                      if (value !== "other" || (Number.isSafeInteger(round) && round >= 4))
                        clearFieldError("inspectionRound");
                    }}
                  >
                    <option value="">ไม่เลือกรอบ</option>
                    <option value="1">รอบ 1</option>
                    <option value="2">รอบ 2</option>
                    <option value="3">รอบ 3</option>
                    <option value="other">รอบอื่น ๆ ระบุเพิ่ม</option>
                  </select>
                  {inspectionRoundChoice === "other" && (
                    <input
                      name="inspectionRoundOther"
                      type="number"
                      min="4"
                      step="1"
                      inputMode="numeric"
                      required
                      value={inspectionRoundOther}
                      placeholder="ระบุเลขรอบตั้งแต่ 4 ขึ้นไป"
                      aria-label="ระบุเลขรอบตรวจอื่น ๆ"
                      aria-invalid={Boolean(fieldErrors.inspectionRound)}
                      aria-describedby={fieldErrors.inspectionRound ? "feedback-error-inspectionRound" : undefined}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setInspectionRoundOther(value);
                        if (Number.isSafeInteger(Number(value)) && Number(value) >= 4)
                          clearFieldError("inspectionRound");
                      }}
                    />
                  )}
                  <FeedbackFieldError field="inspectionRound" message={fieldErrors.inspectionRound} />
                </label>
                <label className="feedback-field" data-feedback-field={channelChoice === "__other" ? "channelOther" : "channel"}>
                  <span>ช่องทาง</span>
                  <select name="channel" value={channelChoice} aria-invalid={Boolean(fieldErrors.channel)} aria-describedby={fieldErrors.channel ? "feedback-error-channel" : undefined} onChange={(event) => { setChannelChoice(event.target.value); clearFieldError("channel"); clearFieldError("channelOther"); }} required>
                    {channelOptions.map((channel) => <option key={channel} value={channel}>{channel}</option>)}
                    <option value="__other">อื่น ๆ</option>
                  </select>
                  {channelChoice === "__other" && <input name="channelOther" required maxLength={100} value={otherChannel} aria-invalid={Boolean(fieldErrors.channelOther)} aria-describedby={fieldErrors.channelOther ? "feedback-error-channelOther" : undefined} onChange={(event) => { setOtherChannel(event.target.value); if (event.target.value.trim()) clearFieldError("channelOther"); }} placeholder="ระบุช่องทาง" />}
                  <FeedbackFieldError field="channel" message={fieldErrors.channel} />
                  <FeedbackFieldError field="channelOther" message={fieldErrors.channelOther} />
                </label>
                <label className="feedback-field" data-feedback-field="customerName">
                  <span>ชื่อลูกค้า</span>
                  <input name="customerName" required maxLength={200} defaultValue={record?.customer_name ?? ""} placeholder="ชื่อลูกค้า" aria-invalid={Boolean(fieldErrors.customerName)} aria-describedby={fieldErrors.customerName ? "feedback-error-customerName" : undefined} onChange={(event) => { if (event.currentTarget.value.trim()) clearFieldError("customerName"); }} />
                  <FeedbackFieldError field="customerName" message={fieldErrors.customerName} />
                </label>
                <label className="feedback-field">
                  <span>บ้านเลขที่</span>
                  <input name="houseNumber" maxLength={100} defaultValue={record?.house_number ?? ""} placeholder="เช่น 88/1" />
                </label>
                <div className="feedback-field" data-feedback-field="category">
                  <span>หมวด</span>
                  <MultiSelectDropdown
                    options={categoryOptions.map((category) => ({
                      value: category,
                      label: category,
                      historical: !FEEDBACK_CATEGORIES.includes(category),
                    }))}
                    value={selectedCategories}
                    onChange={(next) => {
                      setSelectedCategories(next);
                      if (next.length) clearFieldError("category");
                    }}
                    hiddenName="category"
                    separator={CATEGORY_SEPARATOR}
                    accessibleLabel="เลือกหมวดที่เกี่ยวข้อง"
                    menuLabel="เลือกหมวดที่เกี่ยวข้อง"
                    placeholder="เลือกหมวดได้หลายข้อ"
                    unit="หมวด"
                    optionGroupLabel="หมวด Feedback"
                    emptyText="ยังไม่มีหมวดให้เลือก"
                    hint="เลือกได้มากกว่าหนึ่งหมวด"
                    invalid={Boolean(fieldErrors.category)}
                    describedBy={fieldErrors.category ? "feedback-error-category" : undefined}
                  />
                  <FeedbackFieldError field="category" message={fieldErrors.category} />
                </div>
                <div className="feedback-field feedback-field-wide">
                  <span>ช่าง / พนักงานที่เกี่ยวข้อง</span>
                  {teamDropdown}
                </div>
                <label className="feedback-field feedback-field-wide" data-feedback-field="content">
                  <span>ลูกค้าแจ้งว่า</span>
                  <textarea name="content" required maxLength={10000} rows={4} defaultValue={record?.content ?? ""} placeholder="บันทึกสิ่งที่ลูกค้าสะท้อนมา" aria-invalid={Boolean(fieldErrors.content)} aria-describedby={fieldErrors.content ? "feedback-error-content" : undefined} onChange={(event) => { if (event.currentTarget.value.trim()) clearFieldError("content"); }} />
                  <FeedbackFieldError field="content" message={fieldErrors.content} />
                </label>
              </>
            )}
            <div className="feedback-field feedback-field-wide feedback-images-field">
              <span>{sentiment === "late" ? otherType === "wrong_report" ? "หลักฐานรายงานที่ส่งผิด" : "รูปแชทที่เกี่ยวข้อง" : "รูปภาพประกอบ"}</span>
              <div className="feedback-image-upload">
                <button
                  type="button"
                  className="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={busy || remainingImageSlots === 0}
                >
                  <ImagePlus size={16} />
                  {sentiment === "late" ? otherType === "wrong_report" ? "แนบหลักฐาน" : "แนบรูปแชท" : "เลือกรูปภาพ"}
                </button>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept={FEEDBACK_IMAGE_ACCEPT}
                  multiple
                  hidden
                  onChange={(event) => {
                    addImages(Array.from(event.currentTarget.files ?? []));
                    event.currentTarget.value = "";
                  }}
                  aria-label={sentiment === "late" ? otherType === "wrong_report" ? "แนบหลักฐานรายงานที่ส่งผิด" : "แนบรูปแชท" : "เลือกรูปภาพประกอบ"}
                />
                <small>
                  แนบได้อีก {remainingImageSlots} รูป · JPG, PNG, WebP, GIF หรือ AVIF · ไม่เกิน 5 MB ต่อรูป
                </small>
              </div>
              {imageError && <small className="feedback-field-error" role="alert">{imageError}</small>}
              {(recordImages.length > 0 || selectedImages.length > 0) && (
                <div className="feedback-image-grid" aria-label={sentiment === "late" ? otherType === "wrong_report" ? "หลักฐานรายงานที่ส่งผิดที่แนบ" : "รูปแชทที่แนบ" : "รูปภาพประกอบที่เลือก"}>
                  {recordImages.map((image) => {
                    const removed = removedImageIds.includes(image.id);
                    const imageUrl = `/api/meeting/app/feedback/${record?.id}/images/${image.id}`;
                    return (
                      <div className={`feedback-image-item ${removed ? "removed" : ""}`} key={image.id}>
                        <a href={imageUrl} target="_blank" rel="noreferrer" aria-label={`เปิดรูป ${image.fileName}`}>
                          <Image src={imageUrl} alt={image.fileName} width={84} height={84} unoptimized />
                        </a>
                        <span className="feedback-image-name" title={image.fileName}>{image.fileName}</span>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => {
                            setRemovedImageIds((current) =>
                              removed
                                ? current.filter((id) => id !== image.id)
                                : [...current, image.id],
                            );
                            setImageError("");
                          }}
                          disabled={busy}
                        >
                          {removed ? "ยกเลิก" : "เอาออก"}
                        </button>
                      </div>
                    );
                  })}
                  {selectedImages.map((image) => (
                    <div className="feedback-image-item" key={image.previewUrl}>
                      <Image src={image.previewUrl} alt={image.file.name} width={84} height={84} unoptimized />
                      <span className="feedback-image-name" title={image.file.name}>{image.file.name}</span>
                      <button
                        type="button"
                        className="text-button danger"
                        onClick={() => removeSelectedImage(image.previewUrl)}
                        disabled={busy}
                      >
                        เอาออก
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {sentiment === "complaint" ? (
              <>
                <label className="feedback-field">
                  <span>ความรุนแรง</span>
                  <select name="severity" value={severity} onChange={(event) => setSeverity(event.target.value as ComplaintSeverity)}>
                    <option value="low">ต่ำ</option>
                    <option value="medium">ปานกลาง</option>
                    <option value="high">สูง</option>
                  </select>
                </label>
                <label className="feedback-field">
                  <span>สถานะการแก้ไข</span>
                  <select name="followUpStatus" value={followUpStatus} onChange={(event) => setFollowUpStatus(event.target.value as FollowUp)}>
                    <option value="open">รอดำเนินการ</option>
                    <option value="closed">แก้ไขแล้ว</option>
                    <option value="none">ไม่ต้องติดตาม</option>
                  </select>
                </label>
                <label className="feedback-field feedback-field-wide">
                  <span>การแก้ไข / ผู้รับผิดชอบ</span>
                  <textarea name="resolution" maxLength={10000} rows={3} value={resolution} onChange={(event) => setResolution(event.target.value)} placeholder="ระบุแนวทางแก้ไขหรือผู้รับผิดชอบ" />
                </label>
              </>
            ) : <input type="hidden" name="followUpStatus" value="none" />}
            {sentiment !== "complaint" && <input type="hidden" name="severity" value="" />}
            {sentiment !== "complaint" && <input type="hidden" name="resolution" value="" />}
            {sentiment !== "complaint" && <input type="hidden" name="cost" value="0" />}
          </div>
          </fieldset>
        </div>
        <footer className="feedback-form-actions">
          <button type="button" className="button" onClick={onCancel} disabled={busy}>ยกเลิก</button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
            {busy ? "กำลังบันทึก…" : "บันทึก"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function FeedbackDashboard({
  canEdit = false,
  meetingToken,
  mode = "customer",
}: {
  canEdit?: boolean;
  meetingToken?: string;
  mode?: "customer" | "internal";
}) {
  const isInternal = mode === "internal";
  const [period, setPeriod] = useState(() => `${monthKey(new Date()).slice(0, 4)}-all`);
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("all");
  const [internalTypeFilter, setInternalTypeFilter] = useState<InternalErrorFilter>("all");
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [costDetailsOpen, setCostDetailsOpen] = useState(false);
  const [editing, setEditing] = useState<FeedbackRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<FeedbackRecord | null>(null);
  const [actionError, setActionError] = useState("");
  const [actionFieldErrors, setActionFieldErrors] = useState<FeedbackValidationErrors>({});
  const [toast, setToast] = useState("");
  const [toastMonth, setToastMonth] = useState<string | null>(null);
  const saveLock = useRef(false);
  const feedbackUrl = meetingToken
    ? "/api/meeting/app/feedback/meeting/" + encodeURIComponent(meetingToken) + "?month=" + encodeURIComponent(period)
    : "/api/meeting/app/feedback?month=" + encodeURIComponent(period) + (isInternal ? "&scope=internal" : "");
  const { data, error, isLoading, mutate } = useSWR<FeedbackData>(
    feedbackUrl,
    fetcher,
    { refreshInterval: 15000 },
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase("th-TH");
    return (data?.feedback ?? []).filter((item) => {
      const matchesType = isInternal
        ? internalTypeFilter === "all" || item.other_type === internalTypeFilter
        : item.sentiment !== "late" && (sentimentFilter === "all" || item.sentiment === sentimentFilter);
      const text = [item.customer_name, item.house_number, item.inspection_round, feedbackChannelLabel(item.channel), item.category, item.employee_name, item.content, item.resolution].join(" ").toLocaleLowerCase("th-TH");
      return matchesType && (!needle || text.includes(needle));
    });
  }, [data?.feedback, search, sentimentFilter, internalTypeFilter, isInternal]);

  const costFeedback = useMemo(
    () => (data?.feedback ?? []).filter((item) => item.sentiment === "complaint" && Number(item.cost) > 0),
    [data?.feedback],
  );

  const saveFeedback = async (
    form: HTMLFormElement,
    images: File[],
    removeImageIds: string[],
  ) => {
    if (!canEdit) return;
    if (saveLock.current) return;
    saveLock.current = true;
    setPending(true);
    setActionError("");
    setActionFieldErrors({});
    const values = new FormData(form);
    const receivedDate = String(values.get("receivedDate") ?? "");
    const selectedChannel = String(values.get("channel") ?? "");
    const selectedRound = String(values.get("inspectionRound") ?? "");
    const body = {
      customerName: String(values.get("customerName") ?? ""),
      houseNumber: String(values.get("houseNumber") ?? ""),
      inspectionRound: selectedRound === "other"
        ? String(values.get("inspectionRoundOther") ?? "")
        : selectedRound,
      receivedDate,
      channel: selectedChannel === "__other" ? String(values.get("channelOther") ?? "") : selectedChannel,
      category: String(values.get("category") ?? ""),
      employeeNames: String(values.get("employeeNames") ?? ""),
      sentiment: String(values.get("sentiment") ?? "compliment"),
      otherType: String(values.get("otherType") ?? "late"),
      content: String(values.get("content") ?? ""),
      followUpStatus: String(values.get("followUpStatus") ?? "none"),
      severity: String(values.get("severity") ?? "") || null,
      resolution: String(values.get("resolution") ?? ""),
      cost: Number(values.get("cost") ?? 0),
    };
    try {
      const mutationUrl = (editing ? "/api/meeting/app/feedback/" + editing.id : "/api/meeting/app/feedback")
        + (isInternal ? "?scope=internal" : "");
      // Preferred path (serverless-safe at any size): upload each image
      // straight to Cloudinary via the signed-upload flow, then submit JSON
      // referencing the URLs — binaries never pass through the serverless
      // request body (4.5 MB platform cap). Any failure falls back to the
      // multipart path with aggressive client compression (<=800 KB/file).
      let directImages: { url: string; fileName: string; mimeType: string; size: number }[] | null = null;
      try {
        directImages = [];
        for (const image of images) {
          const prepared = await optimizeImageFile(image).catch(() => image);
          const url = await uploadImage(prepared, { scope: "feedback" });
          directImages.push({
            url,
            fileName: prepared.name || image.name,
            mimeType: prepared.type || image.type,
            size: prepared.size,
          });
        }
      } catch {
        directImages = null;
      }
      if (directImages) {
        await api(
          mutationUrl,
          { ...body, images: directImages, removeImageIds },
          editing ? "PATCH" : "POST",
        );
      } else {
        const payload = new FormData();
        for (const [key, value] of Object.entries(body))
          payload.set(key, value === null ? "" : String(value));
        for (const image of images) {
          const optimized = await optimizeImageFile(image, {
            maxBytes: 800 * 1024,
            maxDimension: 1920,
          }).catch(() => image);
          payload.append("images", optimized, optimized.name);
        }
        for (const imageId of removeImageIds) payload.append("removeImageIds", imageId);
        await apiFormData(
          mutationUrl,
          payload,
          editing ? "PATCH" : "POST",
        );
      }
      const targetMonth = receivedDate.slice(0, 7);
      const savedOutsidePeriod = period.endsWith("-all")
        ? targetMonth.slice(0, 4) !== period.slice(0, 4)
        : targetMonth !== period;
      const savedMessage = editing
        ? isInternal ? "แก้ไขความผิดพลาดแล้ว" : "แก้ไข Feedback แล้ว"
        : isInternal ? "บันทึกความผิดพลาดแล้ว" : "บันทึก Feedback แล้ว";
      const savedDateLabel = isInternal ? "วันที่เกิดเหตุ" : "วันที่รับ";
      if (editing || !savedOutsidePeriod) await mutate();
      setFormOpen(false);
      setEditing(null);
      setToastMonth(savedOutsidePeriod ? targetMonth : null);
      setToast(savedOutsidePeriod
        ? `${savedMessage} · ${savedDateLabel}อยู่ใน${monthTitle(targetMonth)}`
        : savedMessage);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "บันทึก Feedback ไม่สำเร็จ");
      if (cause instanceof ApiRequestError) {
        const nextFieldErrors: FeedbackValidationErrors = {};
        for (const [field, message] of Object.entries(cause.fieldErrors)) {
          if (Object.hasOwn(feedbackValidationFieldLabels, field))
            nextFieldErrors[field as FeedbackValidationField] = message;
        }
        setActionFieldErrors(nextFieldErrors);
      }
    } finally {
      saveLock.current = false;
      setPending(false);
    }
  };

  const removeFeedback = (record: FeedbackRecord) => {
    if (!canEdit) return;
    setPendingDelete(record);
  };

  const executeRemoveFeedback = async () => {
    const record = pendingDelete;
    if (!record) return;
    setPendingDelete(null);
    setPending(true);
    setActionError("");
    try {
      await api(`/api/meeting/app/feedback/${record.id}`, {}, "DELETE");
      await mutate();
      setToastMonth(null);
      setToast(isInternal ? "ลบความผิดพลาดแล้ว" : "ลบ Feedback แล้ว");
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "ลบ Feedback ไม่สำเร็จ");
    } finally {
      setPending(false);
    }
  };

  const summary = data?.summary;
  const totalSentiment = (summary?.compliments ?? 0) + (summary?.complaints ?? 0);
  const complimentShare = totalSentiment ? (summary!.compliments / totalSentiment) * 100 : 0;
  const [selectedYear, selectedMonth] = period.split("-");
  const currentYear = monthKey(new Date()).slice(0, 4);
  const availableYears = Array.from(new Set([
    currentYear,
    selectedYear,
    ...(data?.years ?? []).map(String),
  ])).sort((a, b) => Number(b) - Number(a));

  if (meetingToken && error) {
    return (
      <section className="feedback-page" aria-labelledby="feedback-unavailable-title">
        <div className="feedback-heading">
          <h1 id="feedback-unavailable-title">ไม่สามารถโหลดฟีดแบคได้</h1>
          <p>กรุณาลองอีกครั้ง หรือติดต่อหัวหน้าหากยังไม่สามารถเปิดข้อมูลได้</p>
        </div>
        <ErrorNote message={error.message} />
      </section>
    );
  }

  if (isInternal) {
    const internalRecords = data?.feedback ?? [];
    const internalSummary = data?.internalSummary;
    const internalTrend = data?.internalTrend ?? [];
    const maxTrendCount = Math.max(1, ...internalTrend.flatMap((item) => [item.lateArrivals, item.wrongReports]));
    const chartLeft = 42;
    const chartRight = 720;
    const chartTop = 16;
    const chartBottom = 158;
    const chartX = (index: number) => chartLeft + (index / Math.max(1, internalTrend.length - 1)) * (chartRight - chartLeft);
    const chartY = (value: number) => chartBottom - (value / maxTrendCount) * (chartBottom - chartTop);
    const chartPoints = (key: "lateArrivals" | "wrongReports") =>
      internalTrend.map((item, index) => chartX(index) + "," + chartY(item[key])).join(" ");
    const hasTrend = internalTrend.some((item) => item.lateArrivals || item.wrongReports);

    return (
      <section className="feedback-page internal-errors-page" aria-labelledby="internal-errors-title">
        <header className="feedback-page-header">
          <div className="feedback-heading">
            <h1 id="internal-errors-title">ความผิดพลาดภายใน</h1>
            <p>{canEdit
              ? "แยกบันทึกเข้างานสายและส่งรายงานผิดออกจากฟีดแบคลูกค้า"
              : "โหมดดูอย่างเดียว · บันทึก แก้ไข หรือลบได้เฉพาะหัวหน้าทีมและแอดมิน"}</p>
          </div>
          <div className="feedback-header-controls">
            <div className="feedback-period-controls">
              <label className="feedback-period-field">
                <span>เดือน</span>
                <span className="select-wrap">
                  <select aria-label="เลือกเดือน" value={selectedMonth} onChange={(event) => setPeriod(selectedYear + "-" + event.target.value)}>
                    {monthOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <ChevronDown size={15} aria-hidden="true" />
                </span>
              </label>
              <label className="feedback-period-field">
                <span>ปี</span>
                <span className="select-wrap">
                  <select aria-label="เลือกปี" value={selectedYear} onChange={(event) => setPeriod(event.target.value + "-" + selectedMonth)}>
                    {availableYears.map((year) => <option key={year} value={year}>{yearTitle(year)}</option>)}
                  </select>
                  <ChevronDown size={15} aria-hidden="true" />
                </span>
              </label>
            </div>
            {canEdit && (
              <div className="feedback-actions">
                <button className="button primary" onClick={() => { setEditing(null); setActionError(""); setActionFieldErrors({}); setFormOpen(true); }} disabled={!data || pending}>
                  <Plus size={16} />
                  บันทึกความผิดพลาด
                </button>
              </div>
            )}
          </div>
        </header>

        {toast && (
          <div className="feedback-toast" role="status">
            <CheckCircle2 size={17} />
            <span>{toast}</span>
            {toastMonth && <button type="button" className="feedback-toast-link" onClick={() => { setPeriod(toastMonth); setToastMonth(null); }}>ดูรายการเดือน{monthTitle(toastMonth)}</button>}
            <button className="icon-button" onClick={() => { setToast(""); setToastMonth(null); }} aria-label="ปิดข้อความ"><X size={15} /></button>
          </div>
        )}
        <ErrorNote message={error?.message || (!formOpen ? actionError : "")} />

        {canEdit && formOpen && data && (
          <FeedbackForm
            key={editing?.id ?? "new-internal-error"}
            record={editing}
            employees={data.employees}
            categories={[]}
            channels={[]}
            internalOnly
            onSave={saveFeedback}
            onCancel={() => { setFormOpen(false); setEditing(null); setActionError(""); setActionFieldErrors({}); }}
            busy={pending}
            error={actionError}
            serverFieldErrors={actionFieldErrors}
            onClearServerFieldError={(field) => {
              if (actionFieldErrors[field]) setActionError("");
              setActionFieldErrors((current) => {
                if (!current[field]) return current;
                const next = { ...current };
                delete next[field];
                return next;
              });
            }}
            onClearServerFieldErrors={() => { setActionFieldErrors({}); setActionError(""); }}
          />
        )}

        <div className="feedback-section-title">
          <h2>สรุปความผิดพลาดภายใน</h2>
          <span>{periodTitle(period)}</span>
        </div>
        <section className="feedback-metrics internal-metrics" aria-label="สรุปความผิดพลาดภายใน">
          <article className="feedback-metric">
            <span>รายการทั้งหมด</span>
            <strong>{isLoading ? "—" : internalSummary?.total ?? 0}</strong>
            <small>{periodTitle(period)}</small>
          </article>
          <article className="feedback-metric metric-late">
            <span>เข้างานสาย</span>
            <strong>{isLoading ? "—" : internalSummary?.lateArrivals ?? 0}</strong>
            <small>บันทึกในช่วงที่เลือก</small>
          </article>
          <article className="feedback-metric metric-negative">
            <span>ส่งรายงานผิด</span>
            <strong>{isLoading ? "—" : internalSummary?.wrongReports ?? 0}</strong>
            <small>บันทึกในช่วงที่เลือก</small>
          </article>
          <article className="feedback-metric internal-metric-pending" aria-label="ค่าเฉลี่ยเวลาที่สายยังไม่มีข้อมูล">
            <span>เฉลี่ยสายกี่นาที</span>
            <strong>—</strong>
            <small>ต้องเก็บเวลานัดและเวลาถึงจริง</small>
          </article>
        </section>

        <div className="internal-errors-grid">
          <section className="feedback-panel internal-duration-panel" aria-labelledby="internal-duration-title">
            <div className="feedback-panel-head">
              <div><h2 id="internal-duration-title">ช่วงเวลาที่สาย</h2><p>แบ่งช่วงเวลาที่มาสาย</p></div>
            </div>
            <div className="internal-duration-chart" aria-hidden="true">
              {["< 15 นาที", "15–30", "30–60", "> 60"].map((label) => (
                <div className="internal-duration-bucket" key={label}><div className="internal-duration-placeholder" /><span>{label}</span></div>
              ))}
            </div>
            <p className="internal-data-note">ยังต้องเก็บเวลานัดและเวลาถึงจริง เพื่อแจกแจงช่วงเวลาที่สาย</p>
          </section>

          <section className="feedback-panel internal-trend-panel" aria-labelledby="internal-trend-title">
            <div className="feedback-panel-head internal-trend-head">
              <div><h2 id="internal-trend-title">แนวโน้มรายเดือน</h2><p>เข้างานสายและส่งรายงานผิดในปี {yearTitle(selectedYear)}</p></div>
              <div className="internal-trend-legend" aria-label="คำอธิบายกราฟ">
                <span><i className="internal-legend-late" />เข้างานสาย</span>
                <span><i className="internal-legend-report" />ส่งรายงานผิด</span>
              </div>
            </div>
            {isLoading ? <div className="feedback-skeleton-line" /> : hasTrend ? (
              <svg className="internal-trend-chart" viewBox="0 0 740 202" role="img" aria-label="กราฟแนวโน้มเข้างานสายและส่งรายงานผิดรายเดือน">
                {[0, 1, 2, 3].map((step) => {
                  const y = chartTop + (step / 3) * (chartBottom - chartTop);
                  const value = Math.round(maxTrendCount * (1 - step / 3));
                  return <g key={step}><line x1={chartLeft} x2={chartRight} y1={y} y2={y} className="internal-chart-grid" /><text x="28" y={y + 4} textAnchor="end" className="internal-chart-axis">{value}</text></g>;
                })}
                <polyline points={chartPoints("lateArrivals")} className="internal-trend-line-late" />
                <polyline points={chartPoints("wrongReports")} className="internal-trend-line-report" />
                {internalTrend.map((item, index) => (
                  <g key={item.month}>
                    <circle cx={chartX(index)} cy={chartY(item.lateArrivals)} r="3.5" className="internal-trend-dot-late"><title>{monthTitle(item.month) + " · เข้างานสาย " + item.lateArrivals + " รายการ"}</title></circle>
                    <circle cx={chartX(index)} cy={chartY(item.wrongReports)} r="3.5" className="internal-trend-dot-report"><title>{monthTitle(item.month) + " · ส่งรายงานผิด " + item.wrongReports + " รายการ"}</title></circle>
                    <text x={chartX(index)} y="187" textAnchor="middle" className="internal-chart-month">{monthShort(item.month)}</text>
                  </g>
                ))}
              </svg>
            ) : <div className="internal-trend-empty">ยังไม่มีรายการความผิดพลาดภายในในปีนี้</div>}
          </section>
        </div>

        <section className="feedback-panel feedback-records internal-records">
          <div className="feedback-panel-head records-heading">
            <div><h2>รายการความผิดพลาดภายใน</h2><p>{filtered.length} รายการ · {periodTitle(period)}</p></div>
          </div>
          <div className="feedback-list-controls">
            <div className="feedback-filter-tabs" role="group" aria-label="กรองประเภทความผิดพลาด">
              {([["all", "ทั้งหมด"], ["late", "เข้างานสาย"], ["wrong_report", "ส่งรายงานผิด"]] as const).map(([value, label]) => (
                <button key={value} className={internalTypeFilter === value ? "selected" : ""} onClick={() => setInternalTypeFilter(value)}>{label}</button>
              ))}
            </div>
            <label className="feedback-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ค้นหาบ้านเลขที่ รอบตรวจ หรือผู้เกี่ยวข้อง" aria-label="ค้นหาความผิดพลาดภายใน" /></label>
          </div>
          {isLoading ? (
            <div className="feedback-list-loading"><LoaderCircle className="spin" size={18} />กำลังโหลดรายการ…</div>
          ) : filtered.length ? (
            <div className="feedback-list">
              {filtered.map((item) => {
                const typeLabel = item.other_type === "wrong_report" ? "ส่งรายงานผิด" : "เข้างานสาย";
                const location = item.house_number.trim()
                  ? `บ้านเลขที่ ${item.house_number.trim()}`
                  : "ไม่ระบุบ้านเลขที่";
                return (
                  <details className="feedback-record internal-error-record" key={item.id}>
                    <summary className="feedback-record-toggle">
                      <span className="sentiment-tag late">ภายใน</span>
                      <span className={`feedback-other-type-tag ${item.other_type === "wrong_report" ? "wrong-report" : ""}`}>{typeLabel}</span>
                      <strong>{location}</strong>
                      <time dateTime={item.received_date.slice(0, 10)}>{dateLabel(item.received_date)}</time>
                      <ChevronDown className="feedback-record-chevron" size={15} aria-hidden="true" />
                    </summary>
                    <div className="feedback-record-details">
                      <div className="feedback-record-details-head">
                        <strong>{typeLabel}</strong>
                        {canEdit && <div className="feedback-record-actions">
                          <button type="button" className="text-button" onClick={() => { setEditing(item); setActionError(""); setActionFieldErrors({}); setFormOpen(true); }}>แก้ไข</button>
                          <button type="button" className="text-button danger" onClick={() => removeFeedback(item)} disabled={pending}>ลบ</button>
                        </div>}
                      </div>
                      <div className="feedback-record-meta">
                        <time dateTime={item.received_date.slice(0, 10)}>{dateLabel(item.received_date)}</time>
                        {item.inspection_round && <span>รอบตรวจ: {item.inspection_round}</span>}
                        {item.employee_name && <span>{item.employee_name}</span>}
                      </div>
                      {item.other_type === "wrong_report" && item.content && <p className="feedback-record-content">{item.content}</p>}
                      {item.images.length > 0 && (
                        <div className="feedback-record-images" aria-label={item.other_type === "wrong_report" ? "หลักฐานรายงานที่ส่งผิด" : "รูปแชทที่เกี่ยวข้อง"}>
                          {item.images.map((image) => {
                            const imageUrl = "/api/meeting/app/feedback/" + item.id + "/images/" + image.id;
                            return <a className="feedback-record-image" href={imageUrl} target="_blank" rel="noreferrer" key={image.id} aria-label={"เปิดรูป " + image.fileName}><Image src={imageUrl} alt={image.fileName} width={72} height={72} unoptimized loading="lazy" /></a>;
                          })}
                        </div>
                      )}
                    </div>
                  </details>
                );
              })}
            </div>
          ) : (
            <div className="feedback-empty feedback-record-empty">
              <CircleAlert size={23} />
              <strong>{search ? "ไม่พบรายการที่ค้นหา" : "ยังไม่มีความผิดพลาดภายในในช่วงเวลานี้"}</strong>
              <span>{search ? "ลองค้นหาด้วยคำอื่น" : "บันทึกเข้างานสายหรือส่งรายงานผิด เพื่อเริ่มดูภาพรวม"}</span>
              {canEdit && !search && <button className="button primary" onClick={() => { setEditing(null); setActionError(""); setFormOpen(true); }}><Plus size={15} />บันทึกความผิดพลาด</button>}
            </div>
          )}
        </section>
      </section>
    );
  }

  return (
    <section className="feedback-page" aria-labelledby="feedback-title">
      <header className="feedback-page-header">
        <div className="feedback-heading">
          <h1 id="feedback-title">ฟีดแบคลูกค้า</h1>
          <p>{meetingToken || !canEdit
            ? "โหมดดูอย่างเดียว · บันทึก แก้ไข หรือลบได้เฉพาะหัวหน้าทีมและแอดมิน"
            : "รวมคำชมและคอมเพลนจากลูกค้า"}</p>
        </div>
        <div className="feedback-header-controls">
          <div className="feedback-period-controls">
            <label className="feedback-period-field">
              <span>เดือน</span>
              <span className="select-wrap">
                <select aria-label="เลือกเดือน" value={selectedMonth} onChange={(event) => setPeriod(`${selectedYear}-${event.target.value}`)}>
                  {monthOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </span>
            </label>
            <label className="feedback-period-field">
              <span>ปี</span>
              <span className="select-wrap">
                <select aria-label="เลือกปี" value={selectedYear} onChange={(event) => setPeriod(`${event.target.value}-${selectedMonth}`)}>
                  {availableYears.map((year) => <option key={year} value={year}>{yearTitle(year)}</option>)}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </span>
            </label>
          </div>
          {canEdit && <div className="feedback-actions">
              <button className="button primary" onClick={() => { setEditing(null); setActionError(""); setActionFieldErrors({}); setFormOpen(!formOpen); }} disabled={!data || pending}>
                <Plus size={16} />
                บันทึกฟีดแบคลูกค้า
              </button>
          </div>}
        </div>
      </header>

      {toast && <div className="feedback-toast" role="status">
        <CheckCircle2 size={17} />
        <span>{toast}</span>
        {toastMonth && <button
          type="button"
          className="feedback-toast-link"
          onClick={() => { setPeriod(toastMonth); setToastMonth(null); }}
        >ดูรายการเดือน{monthTitle(toastMonth)}</button>}
        <button className="icon-button" onClick={() => { setToast(""); setToastMonth(null); }} aria-label="ปิดข้อความ"><X size={15} /></button>
      </div>}
      <ErrorNote message={error?.message || (!formOpen ? actionError : "")} />

      <CostFeedbackDialog
        open={costDetailsOpen}
        records={costFeedback}
        period={periodTitle(period)}
        totalCost={summary?.complaintCost ?? 0}
        onClose={() => setCostDetailsOpen(false)}
      />

      {canEdit && formOpen && data && (
        <FeedbackForm
          key={editing?.id ?? "new-feedback"}
          record={editing}
          employees={data.employees}
          categories={data.categories.map((item) => item.label)}
          channels={data.channels.map((item) => item.label)}
          onSave={saveFeedback}
          onCancel={() => { setFormOpen(false); setEditing(null); setActionError(""); setActionFieldErrors({}); }}
          busy={pending}
          error={actionError}
          serverFieldErrors={actionFieldErrors}
          onClearServerFieldError={(field) => {
            if (actionFieldErrors[field]) setActionError("");
            setActionFieldErrors((current) => {
              if (!current[field]) return current;
              const next = { ...current };
              delete next[field];
              return next;
            });
          }}
          onClearServerFieldErrors={() => { setActionFieldErrors({}); setActionError(""); }}
        />
      )}

      <div className="feedback-section-title">
        <h2>สรุปฟีดแบคลูกค้า</h2>
        <span>{periodTitle(period)}</span>
      </div>

      <section className="feedback-metrics" aria-label="สรุปฟีดแบคลูกค้า">
        <article className="feedback-metric">
          <span>ฟีดแบคทั้งหมด</span>
          <strong>{isLoading ? "—" : summary?.total ?? 0}</strong>
          <small>{periodTitle(period)}</small>
        </article>
        <article className="feedback-metric metric-positive">
          <span>คำชม</span>
          <strong>{isLoading ? "—" : summary?.compliments ?? 0}</strong>
          <small>จาก Feedback ทั้งหมด</small>
        </article>
        <article className="feedback-metric metric-negative">
          <span>คอมเพลน</span>
          <strong>{isLoading ? "—" : summary?.complaints ?? 0}</strong>
          <small>จาก Feedback ทั้งหมด</small>
        </article>
        <article className="feedback-metric">
          <span>คอมเพลนยังไม่ปิด</span>
          <strong>{isLoading ? "—" : summary?.openComplaints ?? 0}</strong>
          <small>เรื่องที่ต้องติดตาม</small>
        </article>
      </section>

      <div className="feedback-ratio" aria-label={`คำชม ${Math.round(complimentShare)} เปอร์เซ็นต์, คอมเพลน ${Math.round(100 - complimentShare)} เปอร์เซ็นต์`}>
        <span className="ratio-positive" style={{ width: `${complimentShare}%` }} />
        <span className="ratio-negative" style={{ width: `${totalSentiment ? 100 - complimentShare : 0}%` }} />
      </div>
      <div className="feedback-ratio-labels"><span>คำชม {Math.round(complimentShare)}%</span><span>คอมเพลน {Math.round(totalSentiment ? 100 - complimentShare : 0)}%</span></div>

      <div className="feedback-dashboard-grid">
        {isLoading ? (
          <div className="feedback-skeleton feedback-panel" aria-label="กำลังโหลดข้อมูล" />
        ) : (
          <ChartPanel
            data={data?.trend ?? []}
            period={period}
            totalCost={summary?.complaintCost ?? 0}
            costRecordCount={costFeedback.length}
            onViewRecords={() => setCostDetailsOpen(true)}
          />
        )}
        {isLoading ? (
          <>
            <div className="feedback-skeleton feedback-panel feedback-compliment-analysis-skeleton" aria-label="กำลังโหลดการวิเคราะห์คำชม" />
            <div className="feedback-skeleton feedback-panel feedback-complaint-analysis-skeleton" aria-label="กำลังโหลดการวิเคราะห์คอมเพลน" />
          </>
        ) : (
          <>
            <ComplimentAnalysis
              items={data?.categories ?? []}
              records={data?.feedback ?? []}
              complimentCount={summary?.compliments ?? 0}
              period={periodTitle(period)}
            />
            <ComplaintAnalysis
              items={data?.categories ?? []}
              records={data?.feedback ?? []}
              complaintCount={summary?.complaints ?? 0}
              period={periodTitle(period)}
            />
          </>
        )}
        <section className="feedback-followups" aria-labelledby="feedback-followups-title">
          <div className="feedback-panel-head feedback-followups-head">
            <h2 id="feedback-followups-title">คอมเพลนที่ต้องติดตาม</h2>
            <span className="feedback-count">{isLoading ? "—" : summary?.openComplaints ?? 0} เรื่อง · เรียงตามค้างนานที่สุด</span>
          </div>
          {isLoading ? <div className="feedback-skeleton-line" /> : data?.followUps.length ? (
            <div className="feedback-followup-list">
              {data.followUps.map((item) => {
                const houseNumber = item.house_number.trim()
                  ? `บ้านเลขที่ ${item.house_number.trim()}`
                  : "ไม่ระบุบ้านเลขที่";
                const inspectionRound = roundLabel(item.inspection_round) || "ไม่ระบุรอบ";
                return (
                  <article className="feedback-followup-item" key={item.id}>
                    <CircleAlert size={16} aria-hidden="true" />
                    <div className="feedback-followup-copy">
                      <div className="feedback-followup-title">
                        <strong>{item.customer_name || "ไม่ระบุลูกค้า"} · {houseNumber}</strong>
                        <span className="feedback-followup-age">ค้าง {daysSinceBangkokDate(item.received_date)} วัน</span>
                      </div>
                      <p>{item.content}</p>
                      <small>
                        {dateLabel(item.received_date)} · {inspectionRound}
                      </small>
                    </div>
                    {canEdit && <button type="button" className="feedback-followup-open" onClick={() => { setEditing(item); setActionError(""); setActionFieldErrors({}); setFormOpen(true); }} aria-label={`เปิดเคส: ${item.customer_name || "ไม่ระบุลูกค้า"}`}>เปิดเคส</button>}
                  </article>
                );
              })}
            </div>
          ) : <p className="feedback-empty">ไม่มีคอมเพลนค้างติดตาม</p>}
        </section>
        <BreakdownPanel className="feedback-employees" title="พนักงาน" items={data?.employeesReport ?? []} empty="ยังไม่มี Feedback ที่ผูกกับพนักงาน" />
        <BreakdownPanel title="ช่องทาง" items={data?.channels ?? []} empty="ยังไม่มีข้อมูลช่องทาง" className="feedback-channels" />
      </div>

      <section className="feedback-panel feedback-records">
        <div className="feedback-panel-head records-heading">
          <div><h2>รายการฟีดแบค</h2><p>{filtered.length} รายการ · {periodTitle(period)}</p></div>
        </div>
        <div className="feedback-list-controls">
          <div className="feedback-filter-tabs" role="group" aria-label="กรองตามประเภท Feedback">
            {([["all", "ทั้งหมด"], ["compliment", "คำชม"], ["complaint", "คอมเพลน"]] as const).map(([value, label]) => (
              <button key={value} className={sentimentFilter === value ? "selected" : ""} onClick={() => setSentimentFilter(value)}>{label}</button>
            ))}
          </div>
          <label className="feedback-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ค้นหาลูกค้า บ้านเลขที่ รอบตรวจ ช่าง หรือข้อความ" aria-label="ค้นหา Feedback" /></label>
        </div>
        {isLoading ? (
          <div className="feedback-list-loading"><LoaderCircle className="spin" size={18} />กำลังโหลดรายการ…</div>
        ) : filtered.length ? (
          <div className="feedback-list">
            {filtered.map((item) => {
              const locationTitle = item.house_number.trim()
                ? `บ้านเลขที่ ${item.house_number.trim()}`
                : "ไม่ระบุบ้านเลขที่";
              const categories = splitCategories(item.category);

              const sentimentLabel = item.sentiment === "compliment"
                ? "คำชม"
                : item.sentiment === "complaint"
                  ? "คอมเพลน"
                  : "อื่นๆ";
              const otherTypeLabel = item.other_type === "wrong_report" ? "ส่งรายงานผิด" : "เข้าหน้างานสาย";
              const severityLabel = item.severity === "high"
                ? "สูง"
                : item.severity === "medium"
                  ? "ปานกลาง"
                  : item.severity === "low"
                    ? "ต่ำ"
                    : null;
              const showSummaryCost = item.sentiment === "complaint" && Number(item.cost) > 0;
              const itemRoundLabel = item.sentiment === "late"
                ? ""
                : roundLabel(item.inspection_round);

              return (
                <details className="feedback-record" key={item.id}>
                  <summary className="feedback-record-toggle">
                    <span className={`sentiment-tag ${item.sentiment}`}>{sentimentLabel}</span>
                    {item.sentiment === "late" && <span className="feedback-other-type-tag">{otherTypeLabel}</span>}
                    <strong>{locationTitle}</strong>
                    {item.sentiment === "complaint" && item.severity && severityLabel && (
                      <span
                        className={`severity-tag severity-${item.severity}`}
                        aria-label={`ระดับความรุนแรง: ${severityLabel}`}
                      >
                        {severityLabel}
                      </span>
                    )}
                    {showSummaryCost && (
                      <span className="feedback-cost-tag">
                        <span>Cost</span>
                        <strong>{bahtLabel(item.cost)}</strong>
                      </span>
                    )}
                    {itemRoundLabel && (
                      <span className="feedback-round-tag">{itemRoundLabel}</span>
                    )}
                    <ChevronDown className="feedback-record-chevron" size={15} aria-hidden="true" />
                  </summary>
                  <div className="feedback-record-details">
                    <div className="feedback-record-details-head">
                      {item.sentiment !== "late" && <div className="feedback-record-customer">
                        <span>ลูกค้า</span>
                        <strong>{item.customer_name}</strong>
                      </div>}
                      {canEdit && <div className="feedback-record-actions">
                        <button type="button" className="text-button" onClick={() => { setEditing(item); setActionError(""); setActionFieldErrors({}); setFormOpen(true); }}>แก้ไข</button>
                        <button type="button" className="text-button danger" onClick={() => removeFeedback(item)} disabled={pending}>ลบ</button>
                      </div>}
                    </div>
                    <div className="feedback-record-meta">
                      <time dateTime={item.received_date.slice(0, 10)}>{dateLabel(item.received_date)}</time>
                      {item.sentiment === "late"
                        ? item.inspection_round && <span>รอบตรวจ: {item.inspection_round}</span>
                        : <span>{feedbackChannelLabel(item.channel)}</span>}
                      {item.employee_name && <span>{item.employee_name}</span>}
                    </div>
                    {item.sentiment !== "late" && <div className="feedback-record-categories" role="group" aria-label={`หมวดหมู่: ${categories.join(", ") || "ไม่ระบุ"}`}>
                      <span className="feedback-record-category-label">หมวด</span>
                      <div className="feedback-record-category-list">
                        {categories.length ? categories.map((category, index) => (
                          <span className="feedback-record-category" key={`${category}-${index}`}>{category}</span>
                        )) : <span className="feedback-record-category">ไม่ระบุหมวด</span>}
                      </div>
                    </div>}
                    {(item.sentiment !== "late" || item.other_type === "wrong_report") && <p className="feedback-record-content">{item.content}</p>}
                    {item.images.length > 0 && (
                      <div className="feedback-record-images" aria-label={item.sentiment === "late" ? item.other_type === "wrong_report" ? "หลักฐานรายงานที่ส่งผิด" : "รูปแชท" : "รูปภาพประกอบ"}>
                        {item.images.map((image) => {
                          const imageUrl = meetingToken
                            ? `/api/meeting/app/feedback/meeting/${encodeURIComponent(meetingToken)}/images/${item.id}/${image.id}`
                            : `/api/meeting/app/feedback/${item.id}/images/${image.id}`;
                          return (
                            <a
                              className="feedback-record-image"
                              href={imageUrl}
                              target="_blank"
                              rel="noreferrer"
                              key={image.id}
                              aria-label={`เปิดรูป ${image.fileName}`}
                            >
                              <Image
                                src={imageUrl}
                                alt={image.fileName}
                                width={72}
                                height={72}
                                unoptimized
                                loading="lazy"
                              />
                            </a>
                          );
                        })}
                      </div>
                    )}
                    {item.sentiment === "complaint" && (
                      <div className="feedback-record-resolution">
                        <p>
                          <strong>การแก้ไข:</strong>{" "}
                          <span>{item.resolution.trim() || "ยังไม่ได้บันทึกการแก้ไข"}</span>{" "}
                          <span className="feedback-cost-tag">
                            <span>Cost</span>
                            <strong>{bahtLabel(item.cost)}</strong>
                          </span>
                        </p>
                      </div>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <div className="feedback-empty feedback-record-empty">
            <MessageSquareText size={23} />
            <strong>{search ? "ไม่พบ Feedback ที่ค้นหา" : "ยังไม่มี Feedback ในช่วงเวลานี้"}</strong>
            <span>{search ? "ลองค้นหาด้วยคำอื่น" : "บันทึกคำชมและคอมเพลนที่ได้รับ เพื่อเริ่มดูภาพรวม"}</span>
            {canEdit && !search && <button className="button primary" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={15} />บันทึกฟีดแบค</button>}
          </div>
        )}
      </section>
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => { if (!open) setPendingDelete(null); }}
        title="ลบรายการนี้?"
        description={
          pendingDelete
            ? `ลบรายการ ${pendingDelete.sentiment === "late" ? (pendingDelete.house_number && `บ้านเลขที่ ${pendingDelete.house_number}`) : pendingDelete.customer_name || "Feedback นี้"} อย่างถาวร รายการนี้จะไม่ปรากฏในรายงานอีก`
            : undefined
        }
        confirmLabel="ลบรายการ"
        pending={pending}
        onConfirm={() => void executeRemoveFeedback()}
      />
    </section>
  );
}

export function InternalErrorsDashboard({ canEdit = false }: { canEdit?: boolean }) {
  return <FeedbackDashboard canEdit={canEdit} mode="internal" />;
}
