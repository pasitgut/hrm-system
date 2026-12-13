// Single source of truth for the HRM Drizzle schema (Phase 5 follow-up:
// packages migration). Monolith lib/db/schema.ts and services re-export or
// import from here — never copy this file again. Type-only imports of
// monolith domain types are erased at runtime, so Elysia services can
// bundle this package standalone on Vercel.
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  bigint,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { WorkTrackingRecordStatus, WorkTrackingSession, WorkTrackingSubStatus } from "../../../lib/work-tracking/types";
import type { EmployeePayrollData } from "../../../lib/employees/payroll-data";
import type { Role } from "@hrm/auth";
import type {
  PayrollEmployeeOverride,
  PayrollPeriodSettings,
  PayrollRow,
  PayrollRunStatus,
} from "../../../lib/payroll/types";

// Operational bot data stays separate from the HRM's employee and leave records.
export const lineBotStates = pgTable("line_bot_states", {
  lineUid: varchar("line_uid", { length: 64 }).primaryKey(),
  step: text("step").notNull().default("idle"),
  data: jsonb("data").$type<Record<string, string>>().notNull().default({}),
  lastEventAt: bigint("last_event_at", { mode: "number" }).notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull().defaultNow(),
  linkAttempts: integer("link_attempts").notNull().default(0),
  linkWindowAt: timestamp("link_window_at", { withTimezone: true }).notNull().defaultNow(),
});

export const lineLinkCodes = pgTable("line_link_codes", {
  employeeId: uuid("employee_id").primaryKey().references(() => employees.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

// Phase 5: idempotency ledger for write commands arriving from
// line-bot-service (create/decide/cancel leave). Keyed by the bot's
// Idempotency-Key (webhook event id), storing the first successful response
// so LINE webhook retries never create duplicate leave requests.
export const lineBotCommandKeys = pgTable("line_bot_command_keys", {
  key: varchar("key", { length: 200 }).primaryKey(),
  leaveId: uuid("leave_id"),
  response: jsonb("response").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const lineIntegrationJobs = pgTable("line_integration_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  operationKey: text("operation_key").notNull().unique(),
  kind: text("kind").notNull(),
  payload: jsonb("payload").$type<Record<string, any>>().notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  leaseToken: uuid("lease_token"),
  retryKey: uuid("retry_key").notNull().defaultRandom(),
  errorCode: text("error_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("line_integration_jobs_pending_idx").on(t.status, t.nextAttemptAt)]);

export const lineCalendarEvents = pgTable("line_calendar_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  leaveRequestId: uuid("leave_request_id").unique().references(() => leaveRequests.id),
  title: text("title").notNull(),
  startAt: timestamp("start_at", { withTimezone: true }),
  endAt: timestamp("end_at", { withTimezone: true }),
  startOn: date("start_on"),
  endOn: date("end_on"),
  location: text("location"),
  googleEventId: text("google_event_id"),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------- lookup tables ----------

export const departments = pgTable("departments", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const positions = pgTable("positions", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const employmentStatuses = pgTable("employment_statuses", {
  id: smallint("id").generatedByDefaultAsIdentity().primaryKey(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
});

export const employmentTypes = pgTable("employment_types", {
  id: smallint("id").generatedByDefaultAsIdentity().primaryKey(),
  code: varchar("code", { length: 30 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
});

export const requestStatuses = pgTable("request_statuses", {
  code: varchar("code", { length: 20 }).primaryKey(),
  // Thai display text — the single source of truth for UI labels.
  // Application code must branch on `code`, never on `name`.
  name: varchar("name", { length: 100 }).notNull().unique(),
});

export const otRateSettings = pgTable("ot_rate_settings", {
  id: integer("id").primaryKey().default(1),
  weekdayMultiplier: numeric("weekday_multiplier", { precision: 5, scale: 2, mode: "number" }).notNull().default(1.5),
  holidayMultiplier: numeric("holiday_multiplier", { precision: 5, scale: 2, mode: "number" }).notNull().default(2),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("ot_rate_settings_single_row", sql`${t.id} = 1`),
  check("ot_rate_settings_weekday_multiplier_valid", sql`${t.weekdayMultiplier} > 0 AND ${t.weekdayMultiplier} <= 10`),
  check("ot_rate_settings_holiday_multiplier_valid", sql`${t.holidayMultiplier} > 0 AND ${t.holidayMultiplier} <= 10`),
]);

export const socialSecurityRates = pgTable("social_security_rates", {
  id: uuid("id").defaultRandom().primaryKey(),
  effectiveFrom: date("effective_from").notNull().unique(),
  label: varchar("label", { length: 120 }).notNull(),
  employeeRatePercent: numeric("employee_rate_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(5),
  employerRatePercent: numeric("employer_rate_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(5),
  minWageBase: numeric("min_wage_base", { precision: 12, scale: 2, mode: "number" }).notNull().default(1650),
  maxWageBase: numeric("max_wage_base", { precision: 12, scale: 2, mode: "number" }).notNull().default(17500),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("social_security_rates_employee_rate_valid", sql`${t.employeeRatePercent} >= 0 AND ${t.employeeRatePercent} <= 100`),
  check("social_security_rates_employer_rate_valid", sql`${t.employerRatePercent} >= 0 AND ${t.employerRatePercent} <= 100`),
  check("social_security_rates_wage_base_valid", sql`${t.minWageBase} >= 0 AND ${t.maxWageBase} >= ${t.minWageBase}`),
]);

export const leaveTypes = pgTable("leave_types", {
  code: varchar("code", { length: 30 }).primaryKey().default(sql`nextval('leave_type_code_seq')::text`),
  name: varchar("name", { length: 100 }).notNull().unique(),
  description: text("description"),
  // Annual entitlement in days; null = uncapped.
  annualQuotaDays: integer("annual_quota_days"),
  // "fixed": everyone gets annualQuotaDays. "tenure": annualQuotaDays is the maximum, pro-rated by
  // months of service until 12 completed months (see lib/leave/quota.ts).
  quotaBasis: varchar("quota_basis", { length: 20 }).notNull().default("fixed"),
  isActive: boolean("is_active").notNull().default(true),
}, (t) => [check("leave_types_quota_basis_valid", sql`${t.quotaBasis} IN ('fixed', 'tenure')`)]);

// ---------- employees ----------

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: varchar("code", { length: 4 }).unique(),
    prefix: varchar("prefix", { length: 20 }),
    firstName: varchar("first_name", { length: 255 }).notNull(),
    lastName: varchar("last_name", { length: 255 }).notNull(),
    baseSalary: numeric("base_salary", { precision: 12, scale: 2, mode: "number" }),
    payrollData: jsonb("payroll_data").$type<EmployeePayrollData>().notNull().default(sql`'{}'::jsonb`),
    otWeekdayMultiplier: numeric("ot_weekday_multiplier", { precision: 5, scale: 2, mode: "number" }).notNull().default(1.5),
    otHolidayMultiplier: numeric("ot_holiday_multiplier", { precision: 5, scale: 2, mode: "number" }).notNull().default(2),
    workHoursPerDay: numeric("work_hours_per_day", { precision: 5, scale: 2, mode: "number" }).notNull().default(8),
    weeklyHolidays: integer("weekly_holidays").array().notNull().default(sql`'{}'::integer[]`),
    nickname: varchar("nickname", { length: 100 }),
    citizenId: varchar("citizen_id", { length: 20 }).unique(),
    firstNameEn: varchar("first_name_en", { length: 255 }),
    lastNameEn: varchar("last_name_en", { length: 255 }),
    birthDate: date("birth_date"),
    email: varchar("email", { length: 255 }).unique(),
    phone: varchar("phone", { length: 30 }),
    avatarUrl: text("avatar_url"),
    lineUid: varchar("line_uid", { length: 64 }).unique(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    departmentId: integer("department_id").references(() => departments.id, { onDelete: "set null" }),
    positionId: integer("position_id").references(() => positions.id, { onDelete: "set null" }),
    employmentStatusId: smallint("employment_status_id").references(() => employmentStatuses.id, { onDelete: "set null" }),
    employmentTypeId: smallint("employment_type_id").references(() => employmentTypes.id, { onDelete: "set null" }),
    // Display/org-chart only — approval routing stays flat (any account with
    // approval permissions can decide any request), not wired into permission checks.
    managerId: uuid("manager_id").references((): AnyPgColumn => employees.id),
    // Soft delete (off-boarding): set instead of a hard DELETE so OT/leave
    // request history referencing this employee stays intact. Cascades to users.isActive.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("employees_code_length_valid", sql`${t.code} IS NULL OR char_length(${t.code}) = 4`),
    check("employees_date_order", sql`${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`),
    check("employees_base_salary_nonnegative", sql`${t.baseSalary} IS NULL OR ${t.baseSalary} >= 0`),
    check("employees_work_hours_positive", sql`${t.workHoursPerDay} > 0 AND ${t.workHoursPerDay} <= 24`),
    check(
      "employees_ot_multipliers_valid",
      sql`${t.otWeekdayMultiplier} > 0 AND ${t.otWeekdayMultiplier} <= 10 AND ${t.otHolidayMultiplier} > 0 AND ${t.otHolidayMultiplier} <= 10`,
    ),
    check("employees_weekly_holidays_valid", sql`${t.weeklyHolidays} <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::integer[]`),
    index("employees_department_id_idx").on(t.departmentId),
    index("employees_position_id_idx").on(t.positionId),
    index("employees_employment_status_id_idx").on(t.employmentStatusId),
    index("employees_employment_type_id_idx").on(t.employmentTypeId),
    index("employees_manager_id_idx").on(t.managerId),
  ],
);

// ---------- requests ----------

export const overtimeRequests = pgTable(
  "overtime_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    // start_at must be earlier than end_at (enforced by check constraint and application code).
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    reason: text("reason").notNull(),
    source: varchar("source", { length: 30 }).notNull().default("hrm"),
    lineDayKey: text("line_day_key"),
    lineRequestIds: text("line_request_ids").array().notNull().default(sql`'{}'::text[]`),
    statusCode: varchar("status_code", { length: 20 })
      .notNull()
      .default("pending")
      .references(() => requestStatuses.code),
    decidedByEmployeeId: uuid("decided_by_employee_id").references(() => employees.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    cancelledByEmployeeId: uuid("cancelled_by_employee_id").references(() => employees.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("overtime_requests_employee_id_start_at_idx").on(t.employeeId, t.startAt),
    index("overtime_requests_status_code_start_at_idx").on(t.statusCode, t.startAt),
    index("overtime_requests_decided_by_employee_id_idx").on(t.decidedByEmployeeId),
    index("overtime_requests_source_line_day_status_idx").on(t.source, t.lineDayKey, t.statusCode),
    check("overtime_requests_source_valid", sql`${t.source} IN ('hrm', 'line_bot')`),
    check("overtime_requests_time_order", sql`${t.endAt} > ${t.startAt}`),
  ],
);

export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    leaveTypeCode: varchar("leave_type_code", { length: 30 })
      .notNull()
      .references(() => leaveTypes.code),
    // start_on <= end_on; half-day sessions ('am'/'pm') require start_on = end_on.
    startOn: date("start_on").notNull(),
    endOn: date("end_on").notNull(),
    session: varchar("session", { length: 10 }).notNull().default("full"),
    reason: text("reason"),
    attachmentUrl: text("attachment_url"),
    statusCode: varchar("status_code", { length: 20 })
      .notNull()
      .default("pending")
      .references(() => requestStatuses.code),
    decidedByEmployeeId: uuid("decided_by_employee_id").references(() => employees.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    cancelledByEmployeeId: uuid("cancelled_by_employee_id").references(() => employees.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("leave_requests_employee_id_start_on_end_on_idx").on(t.employeeId, t.startOn, t.endOn),
    index("leave_requests_status_code_start_on_idx").on(t.statusCode, t.startOn),
    index("leave_requests_leave_type_code_idx").on(t.leaveTypeCode),
    index("leave_requests_decided_by_employee_id_idx").on(t.decidedByEmployeeId),
    check("leave_requests_date_order", sql`${t.endOn} >= ${t.startOn}`),
    check("leave_requests_session_valid", sql`${t.session} IN ('full', 'am', 'pm')`),
    check("leave_requests_half_day_single_day", sql`${t.session} = 'full' OR ${t.startOn} = ${t.endOn}`),
  ],
);

// ---------- auth ----------

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employeeId: uuid("employee_id")
      .notNull()
      .unique()
      .references(() => employees.id),
    email: varchar("email", { length: 255 }).notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    role: varchar("role", { length: 20 }).$type<Role>().notNull().default("employee"),
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("users_role_valid", sql`${t.role} IN ('employee', 'hr', 'executive')`)],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    role: varchar("role", { length: 20 }).$type<Role>().primaryKey(),
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("role_permissions_role_valid", sql`${t.role} IN ('employee', 'hr', 'executive')`),
    check("role_permissions_permissions_array", sql`jsonb_typeof(${t.permissions}) = 'array'`),
  ],
);

export const employeeDocuments = pgTable(
  "employee_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mimeType: varchar("mime_type", { length: 127 }).notNull(),
    fileSize: integer("file_size").notNull(),
    driveFileId: text("drive_file_id").notNull(),
    sharedWithUserIds: uuid("shared_with_user_ids").array().notNull().default(sql`'{}'::uuid[]`),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("employee_documents_employee_created_idx").on(t.employeeId, t.createdAt),
    uniqueIndex("employee_documents_drive_file_id_unique").on(t.driveFileId),
    check("employee_documents_file_size_valid", sql`${t.fileSize} > 0 and ${t.fileSize} <= 52428800`),
  ],
);

// ---------- asset borrowing requests (ported from asset-borrowing) ----------

export const assetRequestStatusEnum = pgEnum("asset_request_status", [
  "pending",
  "approved",
  "rejected",
  "return_pending",
  "returned",
  "unknown",
]);
export const assetAgreementStatusEnum = pgEnum("asset_agreement_status", [
  "waiting_handover",
  "waiting_employee",
  "waiting_admin",
  "completed",
]);
export const assetAgreementTypeEnum = pgEnum("asset_agreement_type", ["borrow", "asset_form"]);
export const assetAgreementParticipantEnum = pgEnum("asset_agreement_participant", ["employee", "handover", "admin"]);
export const assetSignerKindEnum = pgEnum("asset_signer_kind", ["employee", "admin", "other"]);
export const assetSignatureStatusEnum = pgEnum("asset_signature_status", ["pending", "signed", "locked"]);
export const assetReturnConditionEnum = pgEnum("asset_return_condition", ["original", "damaged", "lost"]);
export const assetAttachmentKindEnum = pgEnum("asset_attachment_kind", ["request", "additional", "return"]);

export const assetRequests = pgTable(
  "asset_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    agreementId: uuid("agreement_id").references(() => assetAgreements.id, { onDelete: "set null" }),
    legacySheetId: text("legacy_sheet_id"),
    borrowerEmployeeId: uuid("borrower_employee_id").notNull().references(() => employees.id, { onDelete: "restrict" }),
    // Snapshots preserve the form and agreement as submitted if employee details later change.
    borrowerEmployeeCode: varchar("borrower_employee_code", { length: 4 }).notNull().default(""),
    borrowerName: varchar("borrower_name", { length: 255 }).notNull(),
    borrowerDepartment: varchar("borrower_department", { length: 255 }).notNull().default(""),
    borrowerPosition: varchar("borrower_position", { length: 255 }).notNull().default(""),
    formDate: timestamp("form_date", { withTimezone: true }).notNull().defaultNow(),
    fromDate: date("from_date").notNull(),
    toDate: date("to_date"),
    reason: text("reason").notNull().default(""),
    remarks: text("remarks").notNull().default(""),
    status: assetRequestStatusEnum("status").notNull().default("pending"),
    approvedBorrowByEmployeeId: uuid("approved_borrow_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
    approvedBorrowByName: varchar("approved_borrow_by_name", { length: 255 }).notNull().default(""),
    approvedBorrowAt: timestamp("approved_borrow_at", { withTimezone: true }),
    borrowerSignatureData: text("borrower_signature_data").notNull().default(""),
    approvedBorrowSignatureData: text("approved_borrow_signature_data").notNull().default(""),
    returnInspectorEmployeeId: uuid("return_inspector_employee_id").references(() => employees.id, { onDelete: "set null" }),
    returnInspectorName: varchar("return_inspector_name", { length: 255 }).notNull().default(""),
    approvedReturnByEmployeeId: uuid("approved_return_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
    approvedReturnByName: varchar("approved_return_by_name", { length: 255 }).notNull().default(""),
    returnInspection: text("return_inspection"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedByEmployeeId: uuid("deleted_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
  },
  (t) => [
    index("asset_requests_borrower_created_idx").on(t.borrowerEmployeeId, t.createdAt),
    index("asset_requests_status_created_idx").on(t.status, t.createdAt),
    uniqueIndex("asset_requests_agreement_id_unique").on(t.agreementId),
    uniqueIndex("asset_requests_legacy_sheet_id_unique").on(t.legacySheetId),
    check("asset_requests_date_order", sql`${t.toDate} IS NULL OR ${t.toDate} >= ${t.fromDate}`),
    check("asset_requests_version_positive", sql`${t.version} > 0`),
    check("asset_requests_borrower_code_length_valid", sql`${t.borrowerEmployeeCode} = '' OR char_length(${t.borrowerEmployeeCode}) = 4`),
  ],
);

export const assetRequestItems = pgTable(
  "asset_request_items",
  {
    requestId: uuid("request_id").notNull().references(() => assetRequests.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    name: text("name").notNull(),
    quantity: integer("quantity").notNull().default(1),
    note: text("note").notNull().default(""),
    // Optional link to the asset inventory unit this line borrows.
    assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
  },
  (t) => [
    primaryKey({ columns: [t.requestId, t.position] }),
    check("asset_request_items_position_nonnegative", sql`${t.position} >= 0`),
    check("asset_request_items_quantity_positive", sql`${t.quantity} > 0`),
    check("asset_request_items_name_not_blank", sql`length(btrim(${t.name})) > 0`),
  ],
);

// Asset inventory master (migration 0039): categories + individual units
// that borrow requests can optionally reference per line item. Free-text
// lines remain supported for items not registered in inventory.
export const assetCategories = pgTable(
  "asset_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 120 }).notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("asset_categories_name_not_blank", sql`length(btrim(${t.name})) > 0`)],
);

export const assetStatusEnum = pgEnum("asset_status", ["available", "borrowed", "maintenance", "retired"]);

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 255 }).notNull(),
    categoryId: uuid("category_id").references(() => assetCategories.id, { onDelete: "set null" }),
    serialNumber: varchar("serial_number", { length: 120 }).unique(),
    status: assetStatusEnum("status").notNull().default("available"),
    currentRequestId: uuid("current_request_id").references(() => assetRequests.id, { onDelete: "set null" }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    index("assets_status_idx").on(t.status),
    index("assets_category_idx").on(t.categoryId),
    check("assets_name_not_blank", sql`length(btrim(${t.name})) > 0`),
    check("assets_version_positive", sql`${t.version} > 0`),
    check(
      "assets_borrowed_requires_request",
      sql`${t.status} <> 'borrowed' OR ${t.currentRequestId} IS NOT NULL`,
    ),
  ],
);

export const assetRequestAttachments = pgTable(
  "asset_request_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requestId: uuid("request_id").notNull().references(() => assetRequests.id, { onDelete: "cascade" }),
    kind: assetAttachmentKindEnum("kind").notNull(),
    position: smallint("position").notNull().default(0),
    url: text("url").notNull(),
    uploadedByEmployeeId: uuid("uploaded_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("asset_request_attachments_request_kind_idx").on(t.requestId, t.kind),
    unique("asset_request_attachments_request_kind_position_unique").on(t.requestId, t.kind, t.position),
    check("asset_request_attachments_position_nonnegative", sql`${t.position} >= 0`),
    check("asset_request_attachments_url_not_blank", sql`length(btrim(${t.url})) > 0`),
  ],
);

export const assetAgreementTemplates = pgTable("asset_agreement_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  type: assetAgreementTypeEnum("type").notNull().default("borrow"),
  title: text("title").notNull(),
  headerHtml: text("header_html").notNull().default(""),
  bodyHtml: text("body_html").notNull(),
  footerHtml: text("footer_html").notNull().default(""),
  isActive: boolean("is_active").notNull().default(true),
  createdByEmployeeId: uuid("created_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
  createdByName: varchar("created_by_name", { length: 255 }).notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  version: integer("version").notNull().default(1),
}, (t) => [
  index("asset_agreement_templates_active_type_idx").on(t.isActive, t.type),
  check("asset_agreement_templates_title_not_blank", sql`length(btrim(${t.title})) > 0`),
  check("asset_agreement_templates_body_not_blank", sql`length(btrim(${t.bodyHtml})) > 0`),
  check("asset_agreement_templates_version_positive", sql`${t.version} > 0`),
]);

export const assetAgreements = pgTable("asset_agreements", {
  id: uuid("id").defaultRandom().primaryKey(),
  templateId: uuid("template_id").references(() => assetAgreementTemplates.id, { onDelete: "set null" }),
  type: assetAgreementTypeEnum("type").notNull().default("borrow"),
  title: text("title").notNull(),
  headerHtml: text("header_html").notNull().default(""),
  bodyHtml: text("body_html").notNull(),
  footerHtml: text("footer_html").notNull().default(""),
  status: assetAgreementStatusEnum("status").notNull(),
  createdByEmployeeId: uuid("created_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
  createdByName: varchar("created_by_name", { length: 255 }).notNull().default(""),
  createdByEmployeeCode: varchar("created_by_employee_code", { length: 4 }).notNull().default(""),
  returnCondition: assetReturnConditionEnum("return_condition"),
  documentDate: date("document_date").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  version: integer("version").notNull().default(1),
}, (t) => [
  check("asset_agreements_version_positive", sql`${t.version} > 0`),
  check("asset_agreements_creator_code_length_valid", sql`${t.createdByEmployeeCode} = '' OR char_length(${t.createdByEmployeeCode}) = 4`),
]);

export const assetAgreementSigners = pgTable(
  "asset_agreement_signers",
  {
    agreementId: uuid("agreement_id").notNull().references(() => assetAgreements.id, { onDelete: "cascade" }),
    boxId: varchar("box_id", { length: 100 }).notNull(),
    position: smallint("position").notNull(),
    participant: assetAgreementParticipantEnum("participant").notNull(),
    label: varchar("label", { length: 255 }).notNull(),
    role: varchar("role", { length: 255 }).notNull(),
    signerKind: assetSignerKindEnum("signer_kind").notNull(),
    signerName: varchar("signer_name", { length: 255 }).notNull().default(""),
    layoutPosition: varchar("layout_position", { length: 30 }).notNull(),
    page: smallint("page"),
    xPercent: numeric("x_percent", { precision: 5, scale: 2 }),
    yPercent: numeric("y_percent", { precision: 5, scale: 2 }),
    signatureData: text("signature_data"),
    signatureStatus: assetSignatureStatusEnum("signature_status").notNull(),
    signedByEmployeeId: uuid("signed_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
    signedByName: varchar("signed_by_name", { length: 255 }).notNull().default(""),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    returnSignatureData: text("return_signature_data"),
    returnSignedByEmployeeId: uuid("return_signed_by_employee_id").references(() => employees.id, { onDelete: "set null" }),
    returnSignedByName: varchar("return_signed_by_name", { length: 255 }).notNull().default(""),
    returnSignedAt: timestamp("return_signed_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.agreementId, t.boxId] }),
    index("asset_agreement_signers_participant_idx").on(t.participant, t.agreementId),
    check("asset_agreement_signers_position_nonnegative", sql`${t.position} >= 0`),
    check("asset_agreement_signers_page_valid", sql`${t.page} IS NULL OR ${t.page} IN (2, 3)`),
    check("asset_agreement_signers_x_valid", sql`${t.xPercent} IS NULL OR ${t.xPercent} BETWEEN 0 AND 100`),
    check("asset_agreement_signers_y_valid", sql`${t.yPercent} IS NULL OR ${t.yPercent} BETWEEN 0 AND 100`),
  ],
);

export const assetRequestReads = pgTable(
  "asset_request_reads",
  {
    requestId: uuid("request_id").notNull().references(() => assetRequests.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.employeeId] })],
);

export const assetRequestEvents = pgTable(
  "asset_request_events",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    requestId: uuid("request_id").notNull().references(() => assetRequests.id, { onDelete: "restrict" }),
    actorEmployeeId: uuid("actor_employee_id").references(() => employees.id, { onDelete: "set null" }),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    fromStatus: assetRequestStatusEnum("from_status"),
    toStatus: assetRequestStatusEnum("to_status"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("asset_request_events_request_created_idx").on(t.requestId, t.createdAt),
    check("asset_request_events_details_object", sql`jsonb_typeof(${t.details}) = 'object'`),
  ],
);

export const workTrackingRecords = pgTable(
  "work_tracking_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    houseNo: varchar("house_no", { length: 120 }).notNull(),
    round: varchar("round", { length: 40 }).notNull(),
    eventDate: date("event_date").notNull(),
    projectText: text("project_text").notNull().default(""),
    detail: text("detail").notNull().default(""),
    status: varchar("status", { length: 20 }).$type<WorkTrackingRecordStatus>().notNull().default("in_progress"),
    deliveredDate: date("delivered_date"),
    reportStatuses: jsonb("report_statuses").$type<Record<string, string>>().notNull().default({}),
    subStatuses: jsonb("sub_statuses").$type<WorkTrackingSubStatus[]>().notNull().default([]),
    workers: jsonb("workers").$type<Record<string, WorkTrackingSession[]>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("work_tracking_records_house_round_date_unique").on(t.houseNo, t.round, t.eventDate),
    index("work_tracking_records_event_date_idx").on(t.eventDate),
    check("work_tracking_records_status_valid", sql`${t.status} IN ('in_progress', 'completed', 'delivered')`),
    check("work_tracking_records_report_statuses_object", sql`jsonb_typeof(${t.reportStatuses}) = 'object'`),
    check("work_tracking_records_sub_statuses_array", sql`jsonb_typeof(${t.subStatuses}) = 'array'`),
    check("work_tracking_records_workers_object", sql`jsonb_typeof(${t.workers}) = 'object'`),
  ],
);

// ---------- LINE work tracking integration ----------

export const lineWebhookEvents = pgTable(
  "line_webhook_events",
  {
    eventId: text("event_id").primaryKey(),
    sourceId: text("source_id"),
    status: text("status").notNull(),
    attempts: integer("attempts").notNull().default(1),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    sheetCommitted: boolean("sheet_committed").notNull().default(false),
    responsePayload: jsonb("response_payload"),
    errorCode: text("error_code"),
    pushRetryKey: uuid("push_retry_key").notNull().defaultRandom(),
    // Nullable so existing work-tracking receipts retain their original contract.
    requestPayload: jsonb("request_payload"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("line_webhook_events_status_lease_idx").on(t.status, t.leaseUntil),
    check(
      "line_webhook_events_status_valid",
      sql`${t.status} IN ('processing', 'committed', 'completed', 'failed_notified', 'failed_unnotified', 'ignored')`,
    ),
    check("line_webhook_events_attempts_positive", sql`${t.attempts} > 0`),
  ],
);

export const workTrackingRequests = pgTable(
  "work_tracking_requests",
  {
    requestId: text("request_id").primaryKey(),
    workTrackingRecordId: uuid("work_tracking_record_id").references(() => workTrackingRecords.id, { onDelete: "set null" }),
    eventDate: date("event_date").notNull(),
    workDate: date("work_date").notNull(),
    houseNo: varchar("house_no", { length: 120 }).notNull(),
    round: varchar("round", { length: 40 }).notNull(),
    inspectNo: varchar("inspect_no", { length: 64 }),
    projectShortName: text("project_short_name").notNull().default(""),
    developerNote: text("developer_note").notNull().default(""),
    latestStatus: varchar("latest_status", { length: 20 }).$type<WorkTrackingRecordStatus>().notNull().default("in_progress"),
    statusSource: varchar("status_source", { length: 20 }).notNull().default("default"),
    checkerRequestStatus: varchar("checker_request_status", { length: 20 }),
    latestEmployeeId: uuid("latest_employee_id").references(() => employees.id, { onDelete: "set null" }),
    latestEmployeeCode: varchar("latest_employee_code", { length: 4 }).notNull(),
    latestEmployeeName: varchar("latest_employee_name", { length: 255 }).notNull(),
    latestStartTime: varchar("latest_start_time", { length: 10 }).notNull(),
    latestEndTime: varchar("latest_end_time", { length: 10 }).notNull(),
    latestAction: text("latest_action").notNull().default(""),
    isOt: boolean("is_ot").notNull().default(false),
    lastEventId: text("last_event_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("work_tracking_requests_house_round_date_idx").on(t.houseNo, t.round, t.eventDate),
    index("work_tracking_requests_record_id_idx").on(t.workTrackingRecordId),
    index("work_tracking_requests_work_date_idx").on(t.workDate),
    check("work_tracking_requests_latest_status_valid", sql`${t.latestStatus} IN ('in_progress', 'completed', 'delivered')`),
    check("work_tracking_requests_status_source_valid", sql`${t.statusSource} IN ('checker', 'line', 'tracking', 'default', 'hrm')`),
    check("work_tracking_requests_employee_code_length_valid", sql`${t.latestEmployeeCode} = '' OR char_length(${t.latestEmployeeCode}) = 4`),
  ],
);

export const workTrackingActivities = pgTable(
  "work_tracking_activities",
  {
    activityId: text("activity_id").primaryKey(),
    requestId: text("request_id")
      .notNull()
      .references(() => workTrackingRequests.requestId, { onDelete: "cascade" }),
    workTrackingRecordId: uuid("work_tracking_record_id").references(() => workTrackingRecords.id, { onDelete: "set null" }),
    overtimeRequestId: uuid("overtime_request_id").references(() => overtimeRequests.id, { onDelete: "set null" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeCode: varchar("employee_code", { length: 4 }).notNull(),
    employeeName: varchar("employee_name", { length: 255 }).notNull(),
    eventDate: date("event_date").notNull(),
    workDate: date("work_date").notNull(),
    startTime: varchar("start_time", { length: 10 }).notNull(),
    endTime: varchar("end_time", { length: 10 }).notNull(),
    houseNo: varchar("house_no", { length: 120 }).notNull(),
    round: varchar("round", { length: 40 }).notNull(),
    inspectNo: varchar("inspect_no", { length: 64 }),
    projectShortName: text("project_short_name").notNull().default(""),
    developerNote: text("developer_note").notNull().default(""),
    action: text("action").notNull().default(""),
    status: varchar("status", { length: 20 }).$type<WorkTrackingRecordStatus>().notNull(),
    statusSource: varchar("status_source", { length: 20 }).notNull(),
    isOt: boolean("is_ot").notNull().default(false),
    eventId: text("event_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("work_tracking_activities_request_recorded_idx").on(t.requestId, t.recordedAt),
    index("work_tracking_activities_event_id_idx").on(t.eventId),
    index("work_tracking_activities_ot_request_id_idx").on(t.overtimeRequestId),
    index("work_tracking_activities_record_id_idx").on(t.workTrackingRecordId),
    check("work_tracking_activities_status_valid", sql`${t.status} IN ('in_progress', 'completed', 'delivered')`),
    check("work_tracking_activities_status_source_valid", sql`${t.statusSource} IN ('checker', 'line', 'tracking', 'default', 'hrm')`),
    check("work_tracking_activities_employee_code_length_valid", sql`${t.employeeCode} = '' OR char_length(${t.employeeCode}) = 4`),
  ],
);

// ---------- payroll runs ----------

export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    year: integer("year").notNull(),
    month: smallint("month").notNull(),
    status: varchar("status", { length: 30 }).$type<PayrollRunStatus>().notNull().default("review"),
    verifiedEmployeeIds: uuid("verified_employee_ids").array().notNull().default(sql`'{}'::uuid[]`),
    overrides: jsonb("overrides").$type<Record<string, PayrollEmployeeOverride>>().notNull().default(sql`'{}'::jsonb`),
    settings: jsonb("settings").$type<PayrollPeriodSettings>().notNull().default(sql`'{}'::jsonb`),
    snapshot: jsonb("snapshot").$type<PayrollRow[] | null>(),
    submittedByUserId: uuid("submitted_by_user_id").references(() => users.id, { onDelete: "set null" }),
    submittedByName: varchar("submitted_by_name", { length: 255 }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
    approvedByName: varchar("approved_by_name", { length: 255 }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    lockedByUserId: uuid("locked_by_user_id").references(() => users.id, { onDelete: "set null" }),
    lockedByName: varchar("locked_by_name", { length: 255 }),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    paidByUserId: uuid("paid_by_user_id").references(() => users.id, { onDelete: "set null" }),
    paidByName: varchar("paid_by_name", { length: 255 }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payroll_runs_year_month_unique").on(t.year, t.month),
    check("payroll_runs_year_valid", sql`${t.year} >= 1900 AND ${t.year} <= 2200`),
    check("payroll_runs_month_valid", sql`${t.month} >= 1 AND ${t.month} <= 12`),
    check(
      "payroll_runs_status_valid",
      sql`${t.status} IN ('review', 'pending_approval', 'approved', 'locked', 'paid')`,
    ),
  ],
);

// ---------- T.HOME Meeting & Customer Feedback ----------

export const meetings = pgTable(
  "meetings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    notes: text("notes").notNull().default(""),
    nextMeetingNote: text("next_meeting_note").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    location: text("location").notNull(),
    chair: text("chair").notNull(),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    ownerName: text("owner_name").notNull().default(""),
    state: text("state").notNull().default("scheduled"),
    registrationOpen: boolean("registration_open").notNull().default(false),
    shareToken: text("share_token").notNull().unique(),
    shareVersion: integer("share_version").notNull().default(1),
    demo: boolean("demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("meetings_owner_date_idx").on(t.ownerUserId, t.startsAt),
    index("meetings_starts_at_idx").on(t.startsAt),
    check("meeting_state_check", sql`${t.state} in ('scheduled','active','completed')`),
  ],
);

export const participants = pgTable(
  "participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    position: text("position").notNull(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("participants_meeting_employee_uq").on(t.meetingId, t.employeeId)],
);

export const topics = pgTable(
  "topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    details: text("details").notNull().default(""),
    resolution: text("resolution").notNull().default(""),
    status: text("status").notNull().default("pending"),
    source: text("source").notNull().default("manager"),
    requestId: uuid("request_id").notNull().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("topics_request_uq").on(t.meetingId, t.requestId),
    check("topic_status_check", sql`${t.status} in ('pending','approved','followup')`),
  ],
);

export const suggestions = pgTable(
  "suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id").references(() => topics.id, { onDelete: "set null" }),
    content: text("content").notNull(),
    requestId: uuid("request_id").notNull().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("suggestions_request_uq").on(t.meetingId, t.requestId)],
);

export const evaluations = pgTable(
  "evaluations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    participantId: uuid("participant_id")
      .notNull()
      .unique()
      .references(() => participants.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    preparation: integer("preparation"),
    participation: integer("participation"),
    quality: integer("quality"),
    punctuality: integer("punctuality"),
    comment: text("comment").notNull().default(""),
    evaluatorUserId: uuid("evaluator_user_id").references(() => users.id, { onDelete: "set null" }),
    evaluatorName: text("evaluator_name").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("evaluation_score_check", sql`${t.score} between 1 and 10`)],
);

export const participantSessions = pgTable("participant_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  participantId: uuid("participant_id")
    .notNull()
    .references(() => participants.id, { onDelete: "cascade" }),
  meetingId: uuid("meeting_id")
    .notNull()
    .references(() => meetings.id, { onDelete: "cascade" }),
  shareVersion: integer("share_version").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const customerFeedback = pgTable(
  "customer_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerName: text("customer_name").notNull(),
    houseNumber: text("house_number").notNull().default(""),
    inspectionRound: text("inspection_round").notNull().default(""),
    receivedDate: date("received_date", { mode: "string" })
      .notNull()
      .default(sql`CURRENT_DATE`),
    channel: text("channel").notNull(),
    category: text("category").notNull(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name").notNull().default(""),
    sentiment: text("sentiment").notNull(),
    otherType: text("other_type"),
    content: text("content").notNull(),
    followUpStatus: text("follow_up_status").notNull().default("none"),
    severity: text("severity"),
    resolution: text("resolution").notNull().default(""),
    cost: numeric("cost", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("customer_feedback_created_idx").on(t.createdAt),
    index("customer_feedback_received_idx").on(t.receivedDate),
    index("customer_feedback_sentiment_created_idx").on(t.sentiment, t.createdAt),
    index("customer_feedback_followup_created_idx").on(t.followUpStatus, t.createdAt),
    check("customer_feedback_sentiment_check", sql`${t.sentiment} in ('compliment','complaint','late')`),
    check(
      "customer_feedback_other_type_check",
      sql`(${t.sentiment} = 'late' and ${t.otherType} in ('late','wrong_report')) or (${t.sentiment} <> 'late' and ${t.otherType} is null)`,
    ),
    check("customer_feedback_followup_check", sql`${t.followUpStatus} in ('none','open','closed')`),
    check("customer_feedback_severity_check", sql`${t.severity} is null or ${t.severity} in ('low','medium','high')`),
    check("customer_feedback_cost_nonnegative_check", sql`${t.cost} >= 0`),
  ],
);

export const customerFeedbackImages = pgTable(
  "customer_feedback_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    feedbackId: uuid("feedback_id")
      .notNull()
      .references(() => customerFeedback.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    storagePath: text("storage_path").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("customer_feedback_images_feedback_idx").on(t.feedbackId),
    check(
      "customer_feedback_images_mime_check",
      sql`${t.mimeType} in ('image/jpeg','image/png','image/webp','image/gif','image/avif')`,
    ),
    check("customer_feedback_images_size_check", sql`${t.size} > 0 and ${t.size} <= 5242880`),
  ],
);

export const feedbackSettings = pgTable(
  "feedback_settings",
  {
    id: boolean("id").primaryKey().default(true),
    enabled: boolean("enabled").notNull().default(false),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("feedback_settings_singleton_check", sql`${t.id} = true`)],
);
