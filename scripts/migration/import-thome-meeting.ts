import postgres, { type Sql, type TransactionSql } from "postgres";
import { resolvePostgresOptions, sanitizePostgresUrl } from "@/lib/db/connection";

type SourceUserRow = {
  id: string;
  name: string;
  email: string;
};

type SourceEmployeeRow = {
  id: string;
  name: string;
  position: string;
  department: string;
  active: boolean;
};

type SourceMeetingRow = {
  id: string;
  title: string;
  notes: string;
  next_meeting_note: string;
  starts_at: Date;
  location: string;
  chair: string;
  owner_id: string;
  state: string;
  registration_open: boolean;
  share_token: string;
  share_version: number;
  demo: boolean;
  created_at: Date;
};

type SourceParticipantRow = {
  id: string;
  meeting_id: string;
  employee_id: string;
  name: string;
  position: string;
  checked_in_at: Date | null;
};

type SourceTopicRow = {
  id: string;
  meeting_id: string;
  participant_id: string;
  title: string;
  details: string;
  resolution: string;
  status: string;
  source: string;
  request_id: string;
  created_at: Date;
};

type SourceSuggestionRow = {
  id: string;
  meeting_id: string;
  participant_id: string;
  topic_id: string | null;
  content: string;
  request_id: string;
  created_at: Date;
};

type SourceEvaluationRow = {
  id: string;
  participant_id: string;
  score: number;
  preparation: number | null;
  participation: number | null;
  quality: number | null;
  punctuality: number | null;
  comment: string;
  evaluator_id: string;
  updated_at: Date;
};

type SourceCustomerFeedbackRow = {
  id: string;
  customer_name: string;
  house_number: string;
  inspection_round: string;
  received_date: string;
  channel: string;
  category: string;
  employee_id: string | null;
  employee_name: string;
  sentiment: string;
  other_type: string | null;
  content: string;
  follow_up_status: string;
  severity: string | null;
  resolution: string;
  cost: string | number;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
};

type SourceCustomerFeedbackImageRow = {
  id: string;
  feedback_id: string;
  file_name: string;
  mime_type: string;
  size: number;
  storage_path: string;
  created_at: Date;
};

type SourceFeedbackSettingsRow = {
  id: boolean;
  enabled: boolean;
  updated_by: string | null;
  updated_at: Date;
};

type TargetUserRow = {
  id: string;
  email: string;
};

type TargetEmployeeRow = {
  id: string;
  first_name: string;
  last_name: string;
  deleted_at: Date | null;
};

type MappedUser = {
  targetUserId: string | null;
  name: string;
  email: string;
};

type MappedEmployee = {
  targetEmployeeId: string | null;
  name: string;
  position: string;
  department: string;
  active: boolean;
};

type TableStats = {
  source: number;
  inserted: number;
  skipped: number;
  skippedConflict: number;
  skippedDependency: number;
};

type MigrationSummary = {
  dryRun: boolean;
  sourceUsers: { total: number; matched: number; unmatched: number };
  sourceEmployees: { total: number; matched: number; unmatched: number };
  unmatchedEmployeeNames: string[];
  skippedParticipantEmployeeNames: string[];
  nulledSuggestionTopicRefs: number;
  tables: {
    meetings: TableStats;
    participants: TableStats;
    topics: TableStats;
    suggestions: TableStats;
    evaluations: TableStats;
    customer_feedback: TableStats;
    customer_feedback_images: TableStats;
    feedback_settings: TableStats;
  };
};

class DryRunRollbackError extends Error {
  constructor() {
    super("Dry-run transaction rollback");
    this.name = "DryRunRollbackError";
  }
}

const INSERT_BATCH_SIZE = 200;

function maskDatabaseUrl(url: string): string {
  return url.replace(/:\/\/([^:@/]+):[^@/]+@/, "://$1:***@");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeEmployeeName(name: string): string {
  return name.trim().toLocaleLowerCase("th-TH").replace(/\s+/g, " ");
}

function normalizeDatabaseIdentity(rawUrl: string): string {
  const sanitized = sanitizePostgresUrl(rawUrl);
  try {
    const parsed = new URL(sanitized);
    const protocol = parsed.protocol === "postgresql:" ? "postgres:" : parsed.protocol;
    const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const port = parsed.port || "5432";
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/postgres";
    const user = decodeURIComponent(parsed.username);
    return `${protocol}//${user}@${host}:${port}${pathname}`;
  } catch {
    return sanitized;
  }
}

function isSameDatabaseUrl(sourceUrl: string, targetUrl: string): boolean {
  const sanitizedSource = sanitizePostgresUrl(sourceUrl);
  const sanitizedTarget = sanitizePostgresUrl(targetUrl);
  if (sanitizedSource === sanitizedTarget) return true;
  return normalizeDatabaseIdentity(sourceUrl) === normalizeDatabaseIdentity(targetUrl);
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function printUsage(): void {
  console.log(`Usage:
  npx tsx --env-file-if-exists=.env scripts/migration/import-thome-meeting.ts [--dry-run]

Required environment variables:
  THOME_MEETING_DATABASE_URL   Source PostgreSQL URL for thome-meeting (read-only)
  DIRECT_DATABASE_URL          Target PostgreSQL URL for hrm-system (preferred if set)
  DATABASE_URL                 Target PostgreSQL URL for hrm-system (fallback)

Options:
  --dry-run                    Run the entire migration inside a transaction and roll it back at the end
  --help, -h                   Show this help message`);
}

function parseCliArgs(argv: string[]): { dryRun: boolean; help: boolean } {
  let dryRun = false;
  let help = false;
  const unknown: string[] = [];

  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else {
      unknown.push(arg);
    }
  }

  if (unknown.length > 0) {
    console.error(`Unknown argument(s): ${unknown.join(", ")}\n`);
    printUsage();
    process.exit(1);
  }

  return { dryRun, help };
}

function createClient(connectionString: string): Sql {
  const { prepare, ssl } = resolvePostgresOptions(connectionString, { isServerless: false });
  return postgres(sanitizePostgresUrl(connectionString), {
    max: 1,
    prepare,
    ssl,
    connect_timeout: 15,
    idle_timeout: 20,
  });
}

async function fetchSourceSnapshot(sourceSql: Sql) {
  return sourceSql.begin("read only", async (tx) => {
    const [
      users,
      employees,
      meetings,
      participants,
      topics,
      suggestions,
      evaluations,
      customerFeedback,
      customerFeedbackImages,
      feedbackSettings,
    ] = await Promise.all([
      tx<SourceUserRow[]>`
        SELECT id, name, email
        FROM "user"
        ORDER BY id ASC
      `,
      tx<SourceEmployeeRow[]>`
        SELECT id, name, position, department, active
        FROM employees
        ORDER BY id ASC
      `,
      tx<SourceMeetingRow[]>`
        SELECT
          id,
          title,
          notes,
          next_meeting_note,
          starts_at,
          location,
          chair,
          owner_id,
          state,
          registration_open,
          share_token,
          share_version,
          demo,
          created_at
        FROM meetings
        ORDER BY created_at ASC, id ASC
      `,
      tx<SourceParticipantRow[]>`
        SELECT
          id,
          meeting_id,
          employee_id,
          name,
          position,
          checked_in_at
        FROM participants
        ORDER BY id ASC
      `,
      tx<SourceTopicRow[]>`
        SELECT
          id,
          meeting_id,
          participant_id,
          title,
          details,
          resolution,
          status,
          source,
          request_id,
          created_at
        FROM topics
        ORDER BY created_at ASC, id ASC
      `,
      tx<SourceSuggestionRow[]>`
        SELECT
          id,
          meeting_id,
          participant_id,
          topic_id,
          content,
          request_id,
          created_at
        FROM suggestions
        ORDER BY created_at ASC, id ASC
      `,
      tx<SourceEvaluationRow[]>`
        SELECT
          id,
          participant_id,
          score,
          preparation,
          participation,
          quality,
          punctuality,
          comment,
          evaluator_id,
          updated_at
        FROM evaluations
        ORDER BY updated_at ASC, id ASC
      `,
      tx<SourceCustomerFeedbackRow[]>`
        SELECT
          id,
          customer_name,
          house_number,
          inspection_round,
          received_date::text AS received_date,
          channel,
          category,
          employee_id,
          employee_name,
          sentiment,
          other_type,
          content,
          follow_up_status,
          severity,
          resolution,
          cost,
          created_by,
          created_at,
          updated_at
        FROM customer_feedback
        ORDER BY created_at ASC, id ASC
      `,
      tx<SourceCustomerFeedbackImageRow[]>`
        SELECT
          id,
          feedback_id,
          file_name,
          mime_type,
          size,
          storage_path,
          created_at
        FROM customer_feedback_images
        ORDER BY created_at ASC, id ASC
      `,
      tx<SourceFeedbackSettingsRow[]>`
        SELECT
          id,
          enabled,
          updated_by,
          updated_at
        FROM feedback_settings
        ORDER BY id ASC
      `,
    ]);

    return {
      users,
      employees,
      meetings,
      participants,
      topics,
      suggestions,
      evaluations,
      customerFeedback,
      customerFeedbackImages,
      feedbackSettings,
    };
  });
}

async function fetchTargetIdSet(tx: TransactionSql, tableName: string): Promise<Set<string>> {
  const rows = await tx<{ id: string }[]>`
    SELECT id FROM ${tx(tableName)}
  `;
  return new Set(rows.map((row) => row.id));
}

function buildStats(source: number, inserted: number, skippedDependency: number): TableStats {
  const eligible = source - skippedDependency;
  const skippedConflict = Math.max(0, eligible - inserted);
  return {
    source,
    inserted,
    skipped: skippedDependency + skippedConflict,
    skippedConflict,
    skippedDependency,
  };
}

function printSummary(summary: MigrationSummary): void {
  const prefix = summary.dryRun ? "[DRY RUN] " : "";
  console.log(`\n${prefix}=== thome-meeting -> hrm-system Migration Summary ===`);
  console.log(
    `${prefix}Users mapped:      ${summary.sourceUsers.matched}/${summary.sourceUsers.total} matched (${summary.sourceUsers.unmatched} unmatched -> user FK set to NULL, display name preserved)`,
  );
  console.log(
    `${prefix}Employees mapped:  ${summary.sourceEmployees.matched}/${summary.sourceEmployees.total} matched (${summary.sourceEmployees.unmatched} unmatched)`,
  );

  console.log(`\n${prefix}Table breakdown (participant_sessions intentionally skipped):`);
  const entries = Object.entries(summary.tables) as [keyof MigrationSummary["tables"], TableStats][];
  for (const [table, stats] of entries) {
    const details: string[] = [];
    if (stats.skippedConflict > 0) details.push(`${stats.skippedConflict} conflict/existing`);
    if (stats.skippedDependency > 0) details.push(`${stats.skippedDependency} unmatched/missing FK`);
    const detailSuffix = details.length > 0 ? ` (${details.join(", ")})` : "";
    console.log(
      `  ${table.padEnd(26)} source=${String(stats.source).padStart(5)}  inserted=${String(stats.inserted).padStart(5)}  skipped=${String(stats.skipped).padStart(5)}${detailSuffix}`,
    );
  }

  if (summary.nulledSuggestionTopicRefs > 0) {
    console.log(
      `\n${prefix}Suggestions with topic_id set to NULL (topic not imported): ${summary.nulledSuggestionTopicRefs}`,
    );
  }

  if (summary.unmatchedEmployeeNames.length > 0) {
    console.log(`\n${prefix}Unmatched source employees (${summary.unmatchedEmployeeNames.length}):`);
    for (const name of summary.unmatchedEmployeeNames) {
      console.log(`  - ${name}`);
    }
  } else {
    console.log(`\n${prefix}Unmatched source employees: none`);
  }

  if (summary.skippedParticipantEmployeeNames.length > 0) {
    console.log(
      `\n${prefix}Skipped participants due to unmatched employees (${summary.skippedParticipantEmployeeNames.length} unique names):`,
    );
    for (const name of summary.skippedParticipantEmployeeNames) {
      console.log(`  - ${name}`);
    }
  }

  if (summary.dryRun) {
    console.log(`\n[DRY RUN] Transaction was rolled back. No changes were committed to the target database.`);
  } else {
    console.log(`\nMigration committed successfully.`);
  }
}

async function main(): Promise<void> {
  const { dryRun, help } = parseCliArgs(process.argv.slice(2));
  if (help) {
    printUsage();
    return;
  }

  const sourceUrl = process.env.THOME_MEETING_DATABASE_URL?.trim() ?? "";
  const targetEnvVar = process.env.DIRECT_DATABASE_URL?.trim()
    ? "DIRECT_DATABASE_URL"
    : process.env.DATABASE_URL?.trim()
      ? "DATABASE_URL"
      : "";
  const targetUrl = process.env.DIRECT_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim() || "";

  if (!sourceUrl || !targetUrl) {
    const missing: string[] = [];
    if (!sourceUrl) missing.push("THOME_MEETING_DATABASE_URL");
    if (!targetUrl) missing.push("DATABASE_URL (or DIRECT_DATABASE_URL)");
    console.error(`Error: Missing required database URL(s): ${missing.join(", ")}\n`);
    printUsage();
    process.exit(1);
  }

  if (isSameDatabaseUrl(sourceUrl, targetUrl)) {
    console.error(
      "Error: Refusing to run self-migration because THOME_MEETING_DATABASE_URL and target database URL point to the same database.",
    );
    console.error(`  Source: ${maskDatabaseUrl(sourceUrl)}`);
    console.error(`  Target (${targetEnvVar}): ${maskDatabaseUrl(targetUrl)}`);
    process.exit(1);
  }

  console.log(`${dryRun ? "[DRY RUN] " : ""}Starting historical migration from thome-meeting -> hrm-system`);
  console.log(`  Source (read-only): THOME_MEETING_DATABASE_URL = ${maskDatabaseUrl(sourceUrl)}`);
  console.log(`  Target:             ${targetEnvVar} = ${maskDatabaseUrl(targetUrl)}`);

  let sourceSql: Sql | null = null;
  let targetSql: Sql | null = null;

  try {
    sourceSql = createClient(sourceUrl);
    targetSql = createClient(targetUrl);

    console.log("\nReading source snapshot from thome-meeting (read-only transaction)...");
    const source = await fetchSourceSnapshot(sourceSql);
    console.log(
      `Loaded source rows: users=${source.users.length}, employees=${source.employees.length}, meetings=${source.meetings.length}, participants=${source.participants.length}, topics=${source.topics.length}, suggestions=${source.suggestions.length}, evaluations=${source.evaluations.length}, customer_feedback=${source.customerFeedback.length}, customer_feedback_images=${source.customerFeedbackImages.length}, feedback_settings=${source.feedbackSettings.length}`,
    );

    let summary: MigrationSummary | null = null;

    try {
      await targetSql.begin(async (tx) => {
        // 1. Load target users -> map lowercased email -> user.id
        const targetUsers = await tx<TargetUserRow[]>`
          SELECT id, email
          FROM users
          ORDER BY id ASC
        `;
        const targetUserByEmail = new Map<string, string>();
        for (const row of targetUsers) {
          const emailKey = normalizeEmail(row.email);
          if (emailKey && !targetUserByEmail.has(emailKey)) {
            targetUserByEmail.set(emailKey, row.id);
          }
        }

        // 2. Load target employees -> map normalized full name -> employee.id
        //    Prefer active (deleted_at IS NULL) when duplicate full names exist.
        const targetEmployees = await tx<TargetEmployeeRow[]>`
          SELECT id, first_name, last_name, deleted_at
          FROM employees
          ORDER BY (deleted_at IS NOT NULL) ASC, created_at ASC, id ASC
        `;
        const targetEmployeeByName = new Map<string, { id: string; isActive: boolean }>();
        for (const row of targetEmployees) {
          const fullName = [row.first_name, row.last_name]
            .map((part) => (part ?? "").trim())
            .filter(Boolean)
            .join(" ");
          const key = normalizeEmployeeName(fullName);
          if (!key) continue;

          const isActive = row.deleted_at === null;
          const existing = targetEmployeeByName.get(key);
          if (!existing || (!existing.isActive && isActive)) {
            targetEmployeeByName.set(key, { id: row.id, isActive });
          }
        }

        // 3. Map source users
        const sourceUserMap = new Map<string, MappedUser>();
        let matchedUsers = 0;
        let unmatchedUsers = 0;
        for (const u of source.users) {
          const targetUserId = targetUserByEmail.get(normalizeEmail(u.email)) ?? null;
          if (targetUserId) {
            matchedUsers++;
          } else {
            unmatchedUsers++;
          }
          sourceUserMap.set(u.id, {
            targetUserId,
            name: u.name,
            email: u.email,
          });
        }

        // 4. Map source employees & warn for unmatched employees
        const sourceEmployeeMap = new Map<string, MappedEmployee>();
        const unmatchedEmployeeNames: string[] = [];
        let matchedEmployees = 0;
        let unmatchedEmployees = 0;
        for (const emp of source.employees) {
          const matched = targetEmployeeByName.get(normalizeEmployeeName(emp.name));
          const targetEmployeeId = matched?.id ?? null;
          if (targetEmployeeId) {
            matchedEmployees++;
          } else {
            unmatchedEmployees++;
            unmatchedEmployeeNames.push(emp.name);
            console.warn(
              `[WARN] Unmatched source employee: "${emp.name}" (source id=${emp.id}, position="${emp.position}", department="${emp.department}", active=${emp.active})`,
            );
          }
          sourceEmployeeMap.set(emp.id, {
            targetEmployeeId,
            name: emp.name,
            position: emp.position,
            department: emp.department,
            active: emp.active,
          });
        }

        // 5. Insert meetings
        let meetingsInserted = 0;
        const meetingRows = source.meetings.map((m) => {
          const owner = sourceUserMap.get(m.owner_id);
          return {
            id: m.id,
            title: m.title,
            notes: m.notes,
            next_meeting_note: m.next_meeting_note,
            starts_at: m.starts_at,
            location: m.location,
            chair: m.chair,
            owner_user_id: owner?.targetUserId ?? null,
            owner_name: owner?.name ?? "",
            state: m.state,
            registration_open: m.registration_open,
            share_token: m.share_token,
            share_version: m.share_version,
            demo: m.demo,
            created_at: m.created_at,
          };
        });

        for (const chunk of chunkArray(meetingRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: string }[]>`
            INSERT INTO meetings ${tx(
              chunk,
              "id",
              "title",
              "notes",
              "next_meeting_note",
              "starts_at",
              "location",
              "chair",
              "owner_user_id",
              "owner_name",
              "state",
              "registration_open",
              "share_token",
              "share_version",
              "demo",
              "created_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          meetingsInserted += inserted.length;
        }
        const validMeetingIds = await fetchTargetIdSet(tx, "meetings");

        // 6. Insert participants
        let participantsInserted = 0;
        let participantsSkippedDependency = 0;
        const skippedParticipantEmployeeNameSet = new Set<string>();
        const eligibleParticipantRows: {
          id: string;
          meeting_id: string;
          employee_id: string;
          name: string;
          position: string;
          checked_in_at: Date | null;
        }[] = [];

        for (const p of source.participants) {
          if (!validMeetingIds.has(p.meeting_id)) {
            participantsSkippedDependency++;
            continue;
          }
          const mappedEmployee = sourceEmployeeMap.get(p.employee_id);
          if (!mappedEmployee?.targetEmployeeId) {
            participantsSkippedDependency++;
            skippedParticipantEmployeeNameSet.add(mappedEmployee?.name || p.name);
            continue;
          }
          eligibleParticipantRows.push({
            id: p.id,
            meeting_id: p.meeting_id,
            employee_id: mappedEmployee.targetEmployeeId,
            name: p.name,
            position: p.position,
            checked_in_at: p.checked_in_at,
          });
        }

        for (const chunk of chunkArray(eligibleParticipantRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: string }[]>`
            INSERT INTO participants ${tx(
              chunk,
              "id",
              "meeting_id",
              "employee_id",
              "name",
              "position",
              "checked_in_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          participantsInserted += inserted.length;
        }
        const validParticipantIds = await fetchTargetIdSet(tx, "participants");

        // 7. Insert topics (only for existing/inserted participants & meetings)
        let topicsInserted = 0;
        let topicsSkippedDependency = 0;
        const eligibleTopicRows: {
          id: string;
          meeting_id: string;
          participant_id: string;
          title: string;
          details: string;
          resolution: string;
          status: string;
          source: string;
          request_id: string;
          created_at: Date;
        }[] = [];

        for (const t of source.topics) {
          if (!validMeetingIds.has(t.meeting_id) || !validParticipantIds.has(t.participant_id)) {
            topicsSkippedDependency++;
            continue;
          }
          eligibleTopicRows.push({
            id: t.id,
            meeting_id: t.meeting_id,
            participant_id: t.participant_id,
            title: t.title,
            details: t.details,
            resolution: t.resolution,
            status: t.status,
            source: t.source,
            request_id: t.request_id,
            created_at: t.created_at,
          });
        }

        for (const chunk of chunkArray(eligibleTopicRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: string }[]>`
            INSERT INTO topics ${tx(
              chunk,
              "id",
              "meeting_id",
              "participant_id",
              "title",
              "details",
              "resolution",
              "status",
              "source",
              "request_id",
              "created_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          topicsInserted += inserted.length;
        }
        const validTopicIds = await fetchTargetIdSet(tx, "topics");

        // 8. Insert suggestions (null out topic_id if referenced topic wasn't imported)
        let suggestionsInserted = 0;
        let suggestionsSkippedDependency = 0;
        let nulledSuggestionTopicRefs = 0;
        const eligibleSuggestionRows: {
          id: string;
          meeting_id: string;
          participant_id: string;
          topic_id: string | null;
          content: string;
          request_id: string;
          created_at: Date;
        }[] = [];

        for (const s of source.suggestions) {
          if (!validMeetingIds.has(s.meeting_id) || !validParticipantIds.has(s.participant_id)) {
            suggestionsSkippedDependency++;
            continue;
          }
          let topicId: string | null = s.topic_id;
          if (topicId !== null && !validTopicIds.has(topicId)) {
            topicId = null;
            nulledSuggestionTopicRefs++;
          }
          eligibleSuggestionRows.push({
            id: s.id,
            meeting_id: s.meeting_id,
            participant_id: s.participant_id,
            topic_id: topicId,
            content: s.content,
            request_id: s.request_id,
            created_at: s.created_at,
          });
        }

        for (const chunk of chunkArray(eligibleSuggestionRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: string }[]>`
            INSERT INTO suggestions ${tx(
              chunk,
              "id",
              "meeting_id",
              "participant_id",
              "topic_id",
              "content",
              "request_id",
              "created_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          suggestionsInserted += inserted.length;
        }

        // 9. Insert evaluations
        let evaluationsInserted = 0;
        let evaluationsSkippedDependency = 0;
        const eligibleEvaluationRows: {
          id: string;
          participant_id: string;
          score: number;
          preparation: number | null;
          participation: number | null;
          quality: number | null;
          punctuality: number | null;
          comment: string;
          evaluator_user_id: string | null;
          evaluator_name: string;
          updated_at: Date;
        }[] = [];

        for (const ev of source.evaluations) {
          if (!validParticipantIds.has(ev.participant_id)) {
            evaluationsSkippedDependency++;
            continue;
          }
          const evaluator = sourceUserMap.get(ev.evaluator_id);
          eligibleEvaluationRows.push({
            id: ev.id,
            participant_id: ev.participant_id,
            score: ev.score,
            preparation: ev.preparation,
            participation: ev.participation,
            quality: ev.quality,
            punctuality: ev.punctuality,
            comment: ev.comment,
            evaluator_user_id: evaluator?.targetUserId ?? null,
            evaluator_name: evaluator?.name ?? "",
            updated_at: ev.updated_at,
          });
        }

        for (const chunk of chunkArray(eligibleEvaluationRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: string }[]>`
            INSERT INTO evaluations ${tx(
              chunk,
              "id",
              "participant_id",
              "score",
              "preparation",
              "participation",
              "quality",
              "punctuality",
              "comment",
              "evaluator_user_id",
              "evaluator_name",
              "updated_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          evaluationsInserted += inserted.length;
        }

        // 10. Insert customer_feedback (ALWAYS preserving employee_name text)
        let feedbackInserted = 0;
        const feedbackRows = source.customerFeedback.map((cf) => {
          const mappedEmployee = cf.employee_id ? sourceEmployeeMap.get(cf.employee_id) : undefined;
          const createdBy = cf.created_by ? sourceUserMap.get(cf.created_by) : undefined;
          return {
            id: cf.id,
            customer_name: cf.customer_name,
            house_number: cf.house_number,
            inspection_round: cf.inspection_round,
            received_date: cf.received_date,
            channel: cf.channel,
            category: cf.category,
            employee_id: mappedEmployee?.targetEmployeeId ?? null,
            employee_name: cf.employee_name || mappedEmployee?.name || "",
            sentiment: cf.sentiment,
            other_type: cf.other_type,
            content: cf.content,
            follow_up_status: cf.follow_up_status,
            severity: cf.severity,
            resolution: cf.resolution,
            cost: cf.cost,
            created_by_user_id: createdBy?.targetUserId ?? null,
            created_at: cf.created_at,
            updated_at: cf.updated_at,
          };
        });

        for (const chunk of chunkArray(feedbackRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: string }[]>`
            INSERT INTO customer_feedback ${tx(
              chunk,
              "id",
              "customer_name",
              "house_number",
              "inspection_round",
              "received_date",
              "channel",
              "category",
              "employee_id",
              "employee_name",
              "sentiment",
              "other_type",
              "content",
              "follow_up_status",
              "severity",
              "resolution",
              "cost",
              "created_by_user_id",
              "created_at",
              "updated_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          feedbackInserted += inserted.length;
        }
        const validFeedbackIds = await fetchTargetIdSet(tx, "customer_feedback");

        // 11. Insert customer_feedback_images (preserving UUIDs so uploads/feedback/<feedbackId>/<imageId>.* still match)
        let feedbackImagesInserted = 0;
        let feedbackImagesSkippedDependency = 0;
        const eligibleImageRows: {
          id: string;
          feedback_id: string;
          file_name: string;
          mime_type: string;
          size: number;
          storage_path: string;
          created_at: Date;
        }[] = [];

        for (const img of source.customerFeedbackImages) {
          if (!validFeedbackIds.has(img.feedback_id)) {
            feedbackImagesSkippedDependency++;
            continue;
          }
          eligibleImageRows.push({
            id: img.id,
            feedback_id: img.feedback_id,
            file_name: img.file_name,
            mime_type: img.mime_type,
            size: img.size,
            storage_path: img.storage_path,
            created_at: img.created_at,
          });
        }

        for (const chunk of chunkArray(eligibleImageRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: string }[]>`
            INSERT INTO customer_feedback_images ${tx(
              chunk,
              "id",
              "feedback_id",
              "file_name",
              "mime_type",
              "size",
              "storage_path",
              "created_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          feedbackImagesInserted += inserted.length;
        }

        // 12. Insert feedback_settings
        let feedbackSettingsInserted = 0;
        const settingsRows = source.feedbackSettings.map((fs) => {
          const updatedBy = fs.updated_by ? sourceUserMap.get(fs.updated_by) : undefined;
          return {
            id: fs.id,
            enabled: fs.enabled,
            updated_by_user_id: updatedBy?.targetUserId ?? null,
            updated_at: fs.updated_at,
          };
        });

        for (const chunk of chunkArray(settingsRows, INSERT_BATCH_SIZE)) {
          const inserted = await tx<{ id: boolean }[]>`
            INSERT INTO feedback_settings ${tx(
              chunk,
              "id",
              "enabled",
              "updated_by_user_id",
              "updated_at",
            )}
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          feedbackSettingsInserted += inserted.length;
        }

        summary = {
          dryRun,
          sourceUsers: {
            total: source.users.length,
            matched: matchedUsers,
            unmatched: unmatchedUsers,
          },
          sourceEmployees: {
            total: source.employees.length,
            matched: matchedEmployees,
            unmatched: unmatchedEmployees,
          },
          unmatchedEmployeeNames,
          skippedParticipantEmployeeNames: [...skippedParticipantEmployeeNameSet].sort((a, b) =>
            a.localeCompare(b, "th-TH"),
          ),
          nulledSuggestionTopicRefs,
          tables: {
            meetings: buildStats(source.meetings.length, meetingsInserted, 0),
            participants: buildStats(
              source.participants.length,
              participantsInserted,
              participantsSkippedDependency,
            ),
            topics: buildStats(source.topics.length, topicsInserted, topicsSkippedDependency),
            suggestions: buildStats(
              source.suggestions.length,
              suggestionsInserted,
              suggestionsSkippedDependency,
            ),
            evaluations: buildStats(
              source.evaluations.length,
              evaluationsInserted,
              evaluationsSkippedDependency,
            ),
            customer_feedback: buildStats(source.customerFeedback.length, feedbackInserted, 0),
            customer_feedback_images: buildStats(
              source.customerFeedbackImages.length,
              feedbackImagesInserted,
              feedbackImagesSkippedDependency,
            ),
            feedback_settings: buildStats(
              source.feedbackSettings.length,
              feedbackSettingsInserted,
              0,
            ),
          },
        };

        if (dryRun) {
          throw new DryRunRollbackError();
        }
      });
    } catch (error) {
      if (!(error instanceof DryRunRollbackError)) {
        throw error;
      }
    }

    if (summary) {
      printSummary(summary);
    }
  } finally {
    await Promise.all([
      sourceSql?.end({ timeout: 5 }).catch(() => undefined),
      targetSql?.end({ timeout: 5 }).catch(() => undefined),
    ]);
  }
}

main().catch((error) => {
  console.error("Migration failed:", error);
  process.exit(1);
});
