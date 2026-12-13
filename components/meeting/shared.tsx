"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  CalendarDays,
  CheckCircle2,
  LoaderCircle,
  AlertCircle,
} from "lucide-react";
import { initials, statuses, states } from "@/lib/meeting/domain";
export function Brand() {
  return (
    <div className="brand">
      <Image
        className="brand-logo"
        src="/images/thome-inspector-logo.jpg"
        alt="โลโก้ T. HOME Inspector"
        width={1280}
        height={1280}
      />
      <span>
        T.HOME <strong>MEETING</strong>
      </span>
    </div>
  );
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {initials(name)}
    </span>
  );
}
export function Badge({ status }: { status: string }) {
  return (
    <span className={`badge ${status}`}>
      {statuses[status as keyof typeof statuses] ??
        states[status as keyof typeof states] ??
        status}
    </span>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <CalendarDays size={30} strokeWidth={1.5} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}
export function ErrorNote({ message }: { message?: string }) {
  return message ? (
    <p className="error-note" role="alert">
      <AlertCircle size={16} />
      {message}
    </p>
  ) : null;
}
export function ActionForm({
  children,
  submit,
  label = "บันทึก",
  className = "",
  onDone,
}: {
  children: ReactNode;
  submit: (data: Record<string, FormDataEntryValue>) => Promise<unknown>;
  label?: string;
  className?: string;
  onDone?: () => void;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  return (
    <form
      className={`action-form ${className}`}
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setPending(true);
        setError("");
        setSaved(false);
        try {
          await submit(Object.fromEntries(new FormData(form)));
          setSaved(true);
          onDone?.();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setPending(false);
        }
      }}
    >
      <fieldset disabled={pending}>
        {children}
        <ErrorNote message={error} />
        <div className="form-footer">
          <button className="button primary" type="submit">
            {pending ? <LoaderCircle className="spin" size={16} /> : null}
            {pending ? "กำลังบันทึก…" : label}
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
  );
}
export function Field({
  label,
  name,
  type = "text",
  required = true,
  value,
  placeholder,
  children,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  value?: string | number;
  placeholder?: string;
  children?: ReactNode;
}) {
  return (
    <label className="field">
      <span>
        {label}
        {required && <span className="required"> *</span>}
      </span>
      {children ??
        (type === "textarea" ? (
          <textarea
            name={name}
            required={required}
            defaultValue={value}
            placeholder={placeholder}
            rows={3}
            maxLength={10000}
          />
        ) : type === "datetime-local" ? (
          <DateTimeControl name={name} value={String(value ?? "")} required={required} />
        ) : (
          <input
            name={name}
            type={type}
            required={required}
            defaultValue={value}
            placeholder={placeholder}
            maxLength={type === "password" ? undefined : 200}
          />
        ))}
    </label>
  );
}

function parseDateText(text: string) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (!match) return "";
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) return "";
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dateTextFromIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

function DateParts({
  value,
  onChange,
  required,
  ariaInvalid,
  ariaDescribedBy,
}: {
  value: string;
  onChange: (value: string) => void;
  required: boolean;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
}) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const emittedValue = useRef(value);
  const [text, setText] = useState(() => dateTextFromIso(value));
  useEffect(() => {
    if (value !== emittedValue.current) {
      emittedValue.current = value;
      setText(dateTextFromIso(value));
    }
  }, [value]);

  const updateText = (nextText: string, input: HTMLInputElement) => {
    setText(nextText);
    const nextValue = parseDateText(nextText);
    emittedValue.current = nextValue;
    input.setCustomValidity(
      nextText && !nextValue ? "กรุณากรอกวันที่เป็นรูปแบบ dd/mm/yyyy" : "",
    );
    onChange(nextValue);
  };

  const updateDateFromPicker = (nextValue: string) => {
    emittedValue.current = nextValue;
    setText(dateTextFromIso(nextValue));
    textRef.current?.setCustomValidity("");
    onChange(nextValue);
  };

  return (
    <div className="date-entry-control">
      <input
        ref={textRef}
        className="date-entry-text"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/yyyy"
        aria-label="วันที่ (dd/mm/yyyy)"
        aria-invalid={Boolean(ariaInvalid || (text && !parseDateText(text)))}
        aria-describedby={ariaDescribedBy}
        required={required}
        value={text}
        onChange={(event) => updateText(event.currentTarget.value, event.currentTarget)}
        onBlur={(event) => {
          const parsed = parseDateText(event.currentTarget.value);
          if (parsed) {
            const formatted = dateTextFromIso(parsed);
            setText(formatted);
            event.currentTarget.setCustomValidity("");
          }
        }}
      />
      <button
        className="date-entry-calendar"
        type="button"
        aria-label="เลือกวันที่จากปฏิทิน"
        onClick={() => {
          const picker = pickerRef.current;
          if (!picker) return;
          try {
            picker.showPicker();
          } catch {
            picker.focus();
            picker.click();
          }
        }}
      >
        <CalendarDays size={17} aria-hidden="true" />
      </button>
      <input
        ref={pickerRef}
        className="date-entry-native"
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        onChange={(event) => updateDateFromPicker(event.currentTarget.value)}
      />
    </div>
  );
}

export function DateInput({
  name,
  value = "",
  required = true,
  ariaInvalid,
  ariaDescribedBy,
  onChange,
}: {
  name: string;
  value?: string;
  required?: boolean;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  onChange?: (value: string) => void;
}) {
  const [date, setDate] = useState(value);
  const updateDate = (nextDate: string) => {
    setDate(nextDate);
    onChange?.(nextDate);
  };
  return (
    <>
      <DateParts
        value={date}
        onChange={updateDate}
        required={required}
        ariaInvalid={ariaInvalid}
        ariaDescribedBy={ariaDescribedBy}
      />
      <input type="hidden" name={name} value={date} />
    </>
  );
}

function DateTimeControl({
  name,
  value,
  required,
}: {
  name: string;
  value: string;
  required: boolean;
}) {
  const [date, setDate] = useState(value.slice(0, 10));
  const [time, setTime] = useState(value.slice(11, 16) || "09:00");
  return (
    <div className="date-time-entry">
      <div className="date-time-part">
        <span>วันที่</span>
        <DateParts value={date} onChange={setDate} required={required} />
      </div>
      <div className="date-time-part">
        <span>เวลา</span>
        <input
          className="date-time-clock"
          type="time"
          aria-label="เวลา"
          required={required}
          value={time}
          onChange={(event) => setTime(event.currentTarget.value)}
        />
      </div>
      <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ""} />
    </div>
  );
}
