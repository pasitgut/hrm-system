import { NextRequest } from "next/server";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { isEvaluationExemptPosition } from "@hrm/meeting-domain";
import {
  findActiveHrmEmployeesByIds,
  listHrmEmployeesForMeeting,
  meetingDb,
  withMeetingTransaction,
  type QueryExecutor,
} from "../meeting/db";
import { MAX_FEEDBACK_IMAGES } from "@hrm/meeting-domain";
import {
  FeedbackImageError,
  parseRemoteFeedbackImages,
  prepareFeedbackImages,
  type PreparedFeedbackImage,
} from "@hrm/meeting-domain";
import {
  deleteFeedbackImageFiles,
  feedbackImageStoragePath,
  isRemoteFeedbackImage,
  resolveFeedbackImagePath,
  writeFeedbackImageFile,
} from "../meeting/feedback-image-storage";
import { feedbackPeriodRange } from "@hrm/meeting-domain";
import {
  ApiError,
  failed,
  meetingData,
  meetingManager,
  mutationGuard,
  ownedMeeting,
  respond,
} from "../meeting/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ path?: string[] }> };

const FEEDBACK_COLUMNS =
  "id, customer_name, house_number, inspection_round, received_date::text as received_date, channel, category, employee_id, employee_name, sentiment, other_type, content, follow_up_status, severity, resolution, cost, created_by_user_id, created_at, updated_at";

const name = z.string().trim().min(1, "กรุณากรอกชื่อ").max(200);
const text = z.string().trim().max(10000);
const info = z.object({
  title: name,
  notes: text.default(""),
  nextMeetingNote: text.default(""),
  startsAt: z.string().datetime(),
  location: name,
  chair: name,
});
const topic = z.object({
  participantId: z.string().uuid(),
  title: name,
  details: text.default(""),
  resolution: text.default(""),
  status: z.enum(["pending", "approved", "followup"]).default("pending"),
});
const suggestion = z.object({
  participantId: z.string().uuid(),
  topicId: z.string().uuid().nullable(),
  content: z.string().trim().min(1, "กรุณากรอกข้อเสนอแนะ").max(10000),
});
const evaluation = z.object({
  participantId: z.string().uuid(),
  score: z.number().int().min(1).max(10),
  comment: text.default(""),
});
const feedbackReceivedDate = z
  .string()
  .trim()
  .min(1, "กรุณาระบุวันที่ได้รับ")
  .refine(
    (value) => z.iso.date().safeParse(value).success,
    "วันที่ได้รับไม่ถูกต้อง",
  );
const feedback = z
  .object({
    customerName: z.string().trim().max(200).default(""),
    houseNumber: z.string().trim().max(100).default(""),
    inspectionRound: z.string().trim().max(200).default(""),
    receivedDate: feedbackReceivedDate,
    channel: z.string().trim().max(100).default(""),
    category: z.string().trim().max(1200).default(""),
    employeeId: z.string().uuid().nullable().default(null),
    employeeNames: z.string().trim().max(1000).default(""),
    sentiment: z.enum(["compliment", "complaint", "late"]),
    otherType: z.enum(["late", "wrong_report"]).default("late"),
    content: z.string().trim().max(10000).default(""),
    followUpStatus: z.enum(["none", "open", "closed"]).default("none"),
    severity: z.enum(["low", "medium", "high"]).nullable().default(null),
    resolution: text.default(""),
    cost: z.number().finite().min(0).max(9999999999.99).default(0),
  })
  .superRefine((value, context) => {
    if (value.sentiment === "late") {
      if (!value.houseNumber)
        context.addIssue({
          code: "custom",
          path: ["houseNumber"],
          message: "กรุณาระบุบ้านเลขที่",
        });
      if (!value.inspectionRound)
        context.addIssue({
          code: "custom",
          path: ["inspectionRound"],
          message: "กรุณาระบุรอบตรวจ",
        });
      if (!value.employeeNames && !value.employeeId)
        context.addIssue({
          code: "custom",
          path: ["employeeNames"],
          message: "กรุณาเลือกทีมที่ไปตรวจ",
        });
      if (value.otherType === "wrong_report" && !value.content)
        context.addIssue({
          code: "custom",
          path: ["content"],
          message: "กรุณาระบุรายละเอียดรายงานที่ส่งผิด",
        });
      return;
    }
    if (value.inspectionRound) {
      const roundNumber = Number(value.inspectionRound);
      if (!Number.isSafeInteger(roundNumber) || roundNumber < 1) {
        context.addIssue({
          code: "custom",
          path: ["inspectionRound"],
          message: "รอบตรวจต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป",
        });
      }
    }
    if (!value.customerName)
      context.addIssue({
        code: "custom",
        path: ["customerName"],
        message: "กรุณากรอกชื่อ",
      });
    if (!value.channel)
      context.addIssue({
        code: "custom",
        path: ["channel"],
        message: "กรุณาระบุช่องทาง",
      });
    if (!value.category)
      context.addIssue({
        code: "custom",
        path: ["category"],
        message: "กรุณาระบุหมวดหมู่",
      });
    if (!value.content)
      context.addIssue({
        code: "custom",
        path: ["content"],
        message: "กรุณากรอกรายละเอียด",
      });
  });

function feedbackForScope(req: NextRequest, input: unknown) {
  const value = feedback.parse(input);
  const internalScope = req.nextUrl.searchParams.get("scope") === "internal";
  if ((value.sentiment === "late") !== internalScope) {
    throw new ApiError(
      400,
      internalScope
        ? "หน้านี้รับเฉพาะรายการความผิดพลาดภายใน"
        : "กรุณาบันทึกเข้างานสายหรือส่งรายงานผิดในหน้าความผิดพลาดภายใน",
    );
  }
  return value;
}

const currentBangkokMonth = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());

function monthOffset(month: string, offset: number) {
  const [year, value] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, value - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function feedbackFields(input: z.infer<typeof feedback>) {
  const names = input.employeeNames
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const employeeName = names
    .filter((value) => {
      const key = value.toLocaleLowerCase("th-TH");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(", ");
  let legacyEmployeeName = "";
  if (!employeeName && input.employeeId) {
    const employee = (
      await findActiveHrmEmployeesByIds(meetingDb, [input.employeeId])
    )[0];
    if (!employee) throw new ApiError(400, "ไม่พบพนักงานที่เลือก");
    legacyEmployeeName = employee.name;
  }
  return {
    ...input,
    category:
      input.sentiment === "late"
        ? input.otherType === "wrong_report"
          ? "ส่งรายงานผิด"
          : "เข้าหน้างานสาย"
        : input.category,
    otherType: input.sentiment === "late" ? input.otherType : null,
    employeeName: employeeName || legacyEmployeeName,
    receivedDate: input.receivedDate,
    employeeId: employeeName ? null : input.employeeId,
    followUpStatus:
      input.sentiment === "complaint" ? input.followUpStatus : "none",
    severity:
      input.sentiment === "complaint" ? (input.severity ?? "medium") : null,
    resolution: input.sentiment === "complaint" ? input.resolution : "",
    cost: input.sentiment === "complaint" ? input.cost : 0,
  };
}

async function requireMeetingFeedbackToken(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token))
    throw new ApiError(404, "ไม่พบลิงก์ประชุม หรือยกเลิกลิงก์แล้ว");
  const result = await meetingDb.query(
    "select id from meetings where share_token=$1",
    [token],
  );
  if (!result.rowCount)
    throw new ApiError(404, "ไม่พบลิงก์ประชุม หรือยกเลิกลิงก์แล้ว");
}

async function feedbackMutation(req: NextRequest) {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    const body = (await req.json()) as Record<string, unknown>;
    return {
      body,
      images: parseRemoteFeedbackImages(body.images),
      removeImageIds: z.array(z.string().uuid()).parse(body.removeImageIds ?? []),
    };
  }

  const form = await req.formData();
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (key === "images" || key === "removeImageIds") continue;
    if (typeof value === "string") fields[key] = value;
  }

  const rawImages = form.getAll("images");
  if (rawImages.some((value) => typeof value === "string"))
    throw new FeedbackImageError("ข้อมูลรูปภาพไม่ถูกต้อง");
  const files = rawImages.filter((value): value is File => value instanceof File);
  const rawRemovedIds = form.getAll("removeImageIds");
  if (rawRemovedIds.some((value) => typeof value !== "string"))
    throw new FeedbackImageError("รายการรูปภาพที่นำออกไม่ถูกต้อง");

  return {
    body: {
      ...fields,
      receivedDate: fields.receivedDate ?? "",
      employeeId: fields.employeeId || null,
      severity: fields.severity || null,
      cost: Number(fields.cost || 0),
    },
    images: await prepareFeedbackImages(files),
    removeImageIds: z.array(z.string().uuid()).parse(rawRemovedIds),
  };
}

async function persistFeedbackImages(
  client: QueryExecutor,
  feedbackId: string,
  images: PreparedFeedbackImage[],
  removeImageIds: string[] = [],
) {
  const removed = removeImageIds.length
    ? await client.query<{ storage_path: string }>(
        `delete from customer_feedback_images
         where feedback_id=$1 and id=any($2::uuid[])
         returning storage_path`,
        [feedbackId, removeImageIds],
      )
    : { rows: [] as { storage_path: string }[], rowCount: 0 };

  const countResult = await client.query<{ count: number }>(
    "select count(*)::int as count from customer_feedback_images where feedback_id=$1",
    [feedbackId],
  );
  if (countResult.rows[0].count + images.length > MAX_FEEDBACK_IMAGES)
    throw new ApiError(400, `แนบรูปภาพได้ไม่เกิน ${MAX_FEEDBACK_IMAGES} รูป`);

  const createdPaths: string[] = [];
  try {
    for (const image of images) {
      const id = randomUUID();
      const storagePath = feedbackImageStoragePath(
        feedbackId,
        id,
        image.mimeType,
      );
      const storedPath = image.url ?? (await writeFeedbackImageFile(storagePath, image.data));
      createdPaths.push(storedPath);
      await client.query(
        `insert into customer_feedback_images(
           id,feedback_id,file_name,mime_type,size,storage_path
         ) values($1,$2,$3,$4,$5,$6)`,
        [
          id,
          feedbackId,
          image.fileName,
          image.mimeType,
          image.size,
          storedPath,
        ],
      );
    }
  } catch (error) {
    await deleteFeedbackImageFiles(createdPaths).catch((cleanupError) =>
      console.error("Could not remove an uncommitted feedback image", cleanupError),
    );
    throw error;
  }

  return {
    createdPaths,
    removedPaths: removed.rows.map((row) => row.storage_path),
  };
}

async function removeFeedbackFiles(storagePaths: string[]) {
  try {
    await deleteFeedbackImageFiles(storagePaths);
  } catch (error) {
    console.error("Could not remove deleted feedback image files", error);
  }
}

function failedFeedbackMutation(error: unknown) {
  return error instanceof FeedbackImageError
    ? respond({ error: error.message }, 400)
    : failed(error);
}

export async function GET(req: NextRequest, ctx: Context) {
  try {
    const path = (await ctx.params).path ?? [];
    const meetingFeedbackImage =
      path[0] === "feedback" &&
      path[1] === "meeting" &&
      path[2] &&
      path[3] === "images" &&
      path[4] &&
      path[5] &&
      path.length === 6;
    const meetingFeedback =
      path[0] === "feedback" &&
      path[1] === "meeting" &&
      path[2] &&
      path.length === 3;

    if (meetingFeedbackImage) {
      await requireMeetingFeedbackToken(path[2]!);
      const feedbackId = z.string().uuid().parse(path[4]);
      const imageId = z.string().uuid().parse(path[5]);
      const image = (
        await meetingDb.query<{ mime_type: string; storage_path: string }>(
          `select mime_type,storage_path from customer_feedback_images
           where feedback_id=$1 and id=$2`,
          [feedbackId, imageId],
        )
      ).rows[0];
      if (!image) throw new ApiError(404, "ไม่พบรูปภาพ");
      if (isRemoteFeedbackImage(image.storage_path)) {
        return Response.redirect(image.storage_path, 307);
      }
      const imageData = await readFile(
        resolveFeedbackImagePath(image.storage_path),
      );
      return new Response(new Uint8Array(imageData), {
        headers: {
          "Content-Type": image.mime_type,
          "Content-Length": String(imageData.byteLength),
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
        },
      });
    }

    if (meetingFeedback) await requireMeetingFeedbackToken(path[2]!);
    const u = meetingFeedback ? null : await meetingManager(req);

    if (
      path[0] === "feedback" &&
      path[1] &&
      path[2] === "images" &&
      path[3] &&
      path.length === 4
    ) {
      if (!u?.canViewFeedback)
        throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ดูข้อมูลนี้");
      const feedbackId = z.string().uuid().parse(path[1]);
      const imageId = z.string().uuid().parse(path[3]);
      const image = (
        await meetingDb.query<{ mime_type: string; storage_path: string }>(
          `select mime_type,storage_path from customer_feedback_images
           where feedback_id=$1 and id=$2`,
          [feedbackId, imageId],
        )
      ).rows[0];
      if (!image) throw new ApiError(404, "ไม่พบรูปภาพ");
      if (isRemoteFeedbackImage(image.storage_path)) {
        return Response.redirect(image.storage_path, 307);
      }
      const imageData = await readFile(
        resolveFeedbackImagePath(image.storage_path),
      );
      return new Response(new Uint8Array(imageData), {
        headers: {
          "Content-Type": image.mime_type,
          "Content-Length": String(imageData.byteLength),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
        },
      });
    }

    if ((path[0] === "feedback" && !path[1]) || meetingFeedback) {
      const currentMonth = currentBangkokMonth();
      const { key, start, end, annual } = feedbackPeriodRange(
        req.nextUrl.searchParams.get("month") ?? `${currentMonth.slice(0, 4)}-all`,
        currentMonth,
      );
      const trendStart = annual ? start : `${monthOffset(key, -5)}-01`;
      const internalScope =
        !meetingFeedback &&
        path[0] === "feedback" &&
        !path[1] &&
        req.nextUrl.searchParams.get("scope") === "internal";

      if (!meetingFeedback) {
        if (internalScope) {
          if (!u?.canViewFeedback || !u.canAccessInternalErrorsPage)
            throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ดูความผิดพลาดภายใน");
        } else if (!u?.canViewFeedback || !u.canAccessFeedbackPage) {
          throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ดูฟีดแบคลูกค้า");
        }
      }

      if (internalScope) {
        const year = key.slice(0, 4);
        const yearStart = `${year}-01-01`;
        const yearEnd = `${Number(year) + 1}-01-01`;
        const [employees, rows, internalSummary, trendRows, years] =
          await Promise.all([
            listHrmEmployeesForMeeting(meetingDb, { activeOnly: true }),
            meetingDb.query(
              `select ${FEEDBACK_COLUMNS} from customer_feedback
               where sentiment='late' and received_date >= $1::date and received_date < $2::date
               order by received_date desc,created_at desc`,
              [start, end],
            ),
            meetingDb.query(
              `select count(*)::int as total,
                count(*) filter (where other_type='late')::int as "lateArrivals",
                count(*) filter (where other_type='wrong_report')::int as "wrongReports"
               from customer_feedback where sentiment='late' and received_date >= $1::date and received_date < $2::date`,
              [start, end],
            ),
            meetingDb.query<{
              month: string;
              lateArrivals: number;
              wrongReports: number;
            }>(
              `select to_char(date_trunc('month', received_date::timestamp), 'YYYY-MM') as month,
                count(*) filter (where other_type='late')::int as "lateArrivals",
                count(*) filter (where other_type='wrong_report')::int as "wrongReports"
               from customer_feedback where sentiment='late' and received_date >= $1::date and received_date < $2::date
               group by 1 order by 1`,
              [yearStart, yearEnd],
            ),
            meetingDb.query<{ year: number }>(
              `select distinct extract(year from received_date)::int as year
               from customer_feedback where sentiment='late' order by year desc`,
            ),
          ]);
        const feedbackIds = rows.rows.map((item) => item.id as string);
        const imageRows = feedbackIds.length
          ? await meetingDb.query<{
              id: string;
              feedbackId: string;
              fileName: string;
              mimeType: string;
              size: number;
            }>(
              `select id,feedback_id as "feedbackId",file_name as "fileName",
                mime_type as "mimeType",size
               from customer_feedback_images
               where feedback_id=any($1::uuid[])
               order by created_at,id`,
              [feedbackIds],
            )
          : { rows: [], rowCount: 0 };
        const imagesByFeedback = new Map<string, typeof imageRows.rows>();
        for (const image of imageRows.rows) {
          const current = imagesByFeedback.get(image.feedbackId) ?? [];
          current.push(image);
          imagesByFeedback.set(image.feedbackId, current);
        }
        const withImages = (item: (typeof rows.rows)[number]) => ({
          ...item,
          images: imagesByFeedback.get(item.id) ?? [],
        });
        const monthly = new Map(trendRows.rows.map((row) => [row.month, row]));
        const internalTrend = Array.from({ length: 12 }, (_, index) => {
          const month = `${year}-${String(index + 1).padStart(2, "0")}`;
          const row = monthly.get(month);
          return {
            month,
            lateArrivals: row?.lateArrivals ?? 0,
            wrongReports: row?.wrongReports ?? 0,
          };
        });
        return respond({
          employees,
          feedback: rows.rows.map(withImages),
          followUps: [],
          summary: {
            total: 0,
            compliments: 0,
            complaints: 0,
            otherCount: 0,
            openComplaints: 0,
            complaintCost: 0,
          },
          internalSummary: internalSummary.rows[0],
          internalTrend,
          trend: [],
          categories: [],
          employeesReport: [],
          channels: [],
          years: years.rows.map((row) => row.year),
        });
      }

      const [
        employees,
        rows,
        followUps,
        summary,
        trendRows,
        categories,
        employeesReport,
        channels,
        years,
      ] = await Promise.all([
        !meetingFeedback
          ? listHrmEmployeesForMeeting(meetingDb, { activeOnly: true })
          : Promise.resolve([]),
        meetingDb.query(
          `select ${FEEDBACK_COLUMNS} from customer_feedback
           where sentiment <> 'late' and received_date >= $1::date and received_date < $2::date
           order by received_date desc,created_at desc`,
          [start, end],
        ),
        meetingDb.query(
          `select ${FEEDBACK_COLUMNS} from customer_feedback
           where sentiment='complaint' and follow_up_status='open'
           order by received_date asc,created_at asc limit 12`,
        ),
        meetingDb.query(
          `select count(*) filter (where sentiment in ('compliment','complaint'))::int as total,
            count(*) filter (where sentiment='compliment')::int as compliments,
            count(*) filter (where sentiment='complaint')::int as complaints,
            count(*) filter (where sentiment='late')::int as "otherCount",
            (select count(*)::int from customer_feedback where sentiment='complaint' and follow_up_status='open') as "openComplaints",
            coalesce(sum(cost) filter (where sentiment='complaint'),0) as "complaintCost"
           from customer_feedback where sentiment <> 'late' and received_date >= $1::date and received_date < $2::date`,
          [start, end],
        ),
        meetingDb.query<{ month: string; complaintCost: string | number }>(
          `select to_char(date_trunc('month', received_date::timestamp), 'YYYY-MM') as month,
            coalesce(sum(cost) filter (where sentiment='complaint'),0) as "complaintCost"
           from customer_feedback where received_date >= $1::date and received_date < $2::date
           group by 1 order by 1`,
          [trendStart, end],
        ),
        meetingDb.query(
          `select category.label,
            count(*) filter (where sentiment='compliment')::int as compliments,
            count(*) filter (where sentiment='complaint')::int as complaints,
            0::int as "otherCount"
           from customer_feedback f
           cross join lateral (
             select distinct btrim(value) as label
             from unnest(string_to_array(f.category, chr(31))) as selected(value)
             where btrim(value) <> ''
           ) as category
           where f.received_date >= $1::date and f.received_date < $2::date
             and f.sentiment <> 'late'
           group by category.label order by count(*) desc,category.label`,
          [start, end],
        ),
        meetingDb.query(
          `select btrim(person.name) as label,
            count(*) filter (where f.sentiment='compliment')::int as compliments,
            count(*) filter (where f.sentiment='complaint')::int as complaints,
            count(*) filter (where f.sentiment='late')::int as "otherCount"
           from customer_feedback f
           cross join lateral unnest(string_to_array(f.employee_name, ',')) as person(name)
           where f.received_date >= $1::date and f.received_date < $2::date
             and f.sentiment <> 'late'
             and btrim(person.name) <> ''
           group by btrim(person.name) order by count(*) desc,btrim(person.name) limit 12`,
          [start, end],
        ),
        meetingDb.query(
          `select case when channel='หน้างาน' then 'ทำประเมิน' else channel end as label,
            count(*) filter (where sentiment='compliment')::int as compliments,
            count(*) filter (where sentiment='complaint')::int as complaints,
            0::int as "otherCount"
           from customer_feedback where received_date >= $1::date and received_date < $2::date
             and sentiment <> 'late'
           group by 1 order by count(*) desc,1 limit 8`,
          [start, end],
        ),
        meetingDb.query<{ year: number }>(
          `select distinct extract(year from received_date)::int as year
           from customer_feedback where sentiment <> 'late' order by year desc`,
        ),
      ]);
      const feedbackIds = Array.from(
        new Set([...rows.rows, ...followUps.rows].map((item) => item.id as string)),
      );
      const imageRows = feedbackIds.length
        ? await meetingDb.query<{
            id: string;
            feedbackId: string;
            fileName: string;
            mimeType: string;
            size: number;
          }>(
            `select id,feedback_id as "feedbackId",file_name as "fileName",
              mime_type as "mimeType",size
             from customer_feedback_images
             where feedback_id=any($1::uuid[])
             order by created_at,id`,
            [feedbackIds],
          )
        : { rows: [], rowCount: 0 };
      const imagesByFeedback = new Map<string, typeof imageRows.rows>();
      for (const image of imageRows.rows) {
        const current = imagesByFeedback.get(image.feedbackId) ?? [];
        current.push(image);
        imagesByFeedback.set(image.feedbackId, current);
      }
      const withImages = (item: (typeof rows.rows)[number]) => ({
        ...item,
        images: imagesByFeedback.get(item.id) ?? [],
      });
      const monthly = new Map(
        trendRows.rows.map((row) => [row.month, row]),
      );
      const trend = Array.from({ length: annual ? 12 : 6 }, (_, index) => {
        const month = monthOffset(key, annual ? index : index - 5);
        const row = monthly.get(month);
        return {
          month,
          complaintCost: row?.complaintCost ?? 0,
        };
      });
      return respond({
        employees,
        feedback: rows.rows.map(withImages),
        followUps: followUps.rows.map(withImages),
        summary: summary.rows[0],
        trend,
        categories: categories.rows,
        employeesReport: employeesReport.rows,
        channels: channels.rows,
        years: years.rows.map((row) => row.year),
      });
    }

    if (!u) throw new ApiError(401, "กรุณาเข้าสู่ระบบ");

    if (path[0] === "me" && path.length === 1) {
      return respond({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        isSystemAdmin: u.isSystemAdmin,
        canViewMeetings: u.canViewMeetings,
        canManageMeetings: u.canManageMeetings,
        canEvaluate: u.canEvaluate,
        canViewFeedback: u.canViewFeedback,
        canManageFeedback: u.canManageFeedback,
        canViewEmployees: u.canViewEmployees,
        canManageUsers: u.canManageUsers,
        baseUrl: process.env.APP_BASE_URL?.trim() || new URL(req.url).origin,
      });
    }

    if (path[0] === "employees" && path.length === 1) {
      return respond(await listHrmEmployeesForMeeting(meetingDb));
    }

    if (path[0] === "meetings" && path[1] && path.length === 2) {
      if (!u.canViewMeetings)
        throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ดูข้อมูลการประชุม");
      const id = z.string().uuid().parse(path[1]);
      await ownedMeeting(id);
      return respond(await meetingData(id, u.canEvaluate));
    }

    if (path[0] === "meetings" && !path[1]) {
      if (!u.canViewMeetings)
        throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ดูข้อมูลการประชุม");
      const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
      return respond(
        (
          await meetingDb.query(
            `SELECT m.*,
              COALESCE(
                NULLIF(btrim(concat_ws(' ', NULLIF(btrim(oe.first_name), ''), NULLIF(btrim(oe.last_name), ''))), ''),
                NULLIF(btrim(m.owner_name), ''),
                ''
              ) AS owner_name,
              (SELECT count(*)::int FROM participants p WHERE p.meeting_id = m.id) AS participant_count,
              (SELECT count(*)::int FROM participants p WHERE p.meeting_id = m.id AND p.checked_in_at IS NOT NULL) AS attended_count,
              (SELECT count(*)::int FROM topics t WHERE t.meeting_id = m.id) AS topic_count
             FROM meetings m
             LEFT JOIN users u ON u.id = m.owner_user_id
             LEFT JOIN employees oe ON oe.id = u.employee_id
             WHERE ($1 = '' OR m.title ILIKE $2 OR EXISTS (SELECT 1 FROM participants p WHERE p.meeting_id = m.id AND p.name ILIKE $2))
             ORDER BY m.starts_at DESC, m.created_at DESC`,
            [q, `%${q}%`],
          )
        ).rows,
      );
    }

    throw new ApiError(404, "ไม่พบรายการ");
  } catch (e) {
    return failed(e);
  }
}

export async function POST(req: NextRequest, ctx: Context) {
  try {
    const path = (await ctx.params).path ?? [];
    mutationGuard(req, { allowMultipart: path[0] === "feedback" });
    const u = await meetingManager(req);

    if (path[0] === "feedback" && !path[1]) {
      const internalScope = req.nextUrl.searchParams.get("scope") === "internal";
      if (
        !u.canManageFeedback ||
        (internalScope
          ? !u.canAccessInternalErrorsPage
          : !u.canAccessFeedbackPage)
      ) {
        throw new ApiError(403, "สิทธิ์นี้ดูข้อมูลได้ แต่บันทึกหรือแก้ไขงานไม่ได้");
      }
      const { body, images } = await feedbackMutation(req);
      const values = await feedbackFields(feedbackForScope(req, body));
      let createdImagePaths: string[] = [];
      let created: { id: string } | null = null;
      try {
        created = await withMeetingTransaction(async (tx) => {
          const createdRow = (
            await tx.query<{ id: string }>(
              `insert into customer_feedback(
                 customer_name,house_number,inspection_round,received_date,channel,category,employee_id,employee_name,
                 sentiment,other_type,content,follow_up_status,severity,resolution,cost,created_by_user_id
               ) values($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,
              [
                values.customerName,
                values.houseNumber,
                values.inspectionRound,
                values.receivedDate,
                values.channel,
                values.category,
                values.employeeId,
                values.employeeName,
                values.sentiment,
                values.otherType,
                values.content,
                values.followUpStatus,
                values.severity,
                values.resolution,
                values.cost,
                u.ownerUserId,
              ],
            )
          ).rows[0];
          const imageFiles = await persistFeedbackImages(
            tx,
            createdRow.id,
            images,
          );
          createdImagePaths = imageFiles.createdPaths;
          return createdRow;
        });
      } catch (error) {
        await removeFeedbackFiles(createdImagePaths);
        throw error;
      }
      if (!created) throw new Error("Feedback insert returned no row");
      return respond(created, 201);
    }

    if (path[0] === "meetings" && !path[1]) {
      if (!u.canManageMeetings)
        throw new ApiError(403, "สิทธิ์นี้ดูข้อมูลได้ แต่บันทึกหรือแก้ไขงานไม่ได้");
      const body = await req.json();
      const a = info
        .omit({ chair: true })
        .extend({
          employeeIds: z
            .array(z.string().uuid())
            .min(1, "กรุณาเลือกผู้เข้าประชุม")
            .max(500),
          chairEmployeeIds: z
            .array(z.string().uuid())
            .min(1, "กรุณาเลือกประธานอย่างน้อย 1 คน")
            .max(100),
        })
        .parse(body);
      const ids = [...new Set(a.employeeIds)];
      const chairIds = [...new Set(a.chairEmployeeIds)];
      const employeeIds = [...new Set([...ids, ...chairIds])];
      const created = await withMeetingTransaction(async (tx) => {
        const es = await findActiveHrmEmployeesByIds(tx, employeeIds);
        const employeeById = new Map(es.map((employee) => [employee.id, employee]));
        if (chairIds.some((id) => !employeeById.has(id)))
          throw new ApiError(400, "รายชื่อประธานไม่ถูกต้องหรือไม่ได้ใช้งานแล้ว");
        if (ids.some((id) => !employeeById.has(id)))
          throw new ApiError(400, "รายชื่อผู้เข้าประชุมไม่ถูกต้อง");
        const chair = chairIds
          .map((id) => employeeById.get(id)!.name)
          .join(", ");
        const m = (
          await tx.query<{ id: string }>(
            `insert into meetings(title,notes,next_meeting_note,starts_at,location,chair,owner_user_id,owner_name,share_token)
             values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
            [
              a.title,
              a.notes,
              a.nextMeetingNote,
              a.startsAt,
              a.location,
              chair,
              u.ownerUserId,
              u.name,
              randomBytes(32).toString("hex"),
            ],
          )
        ).rows[0];
        for (const empId of ids) {
          const e = employeeById.get(empId)!;
          await tx.query(
            "insert into participants(meeting_id,employee_id,name,position) values($1,$2,$3,$4)",
            [m.id, e.id, e.name, e.position],
          );
        }
        return m;
      });
      return respond(created, 201);
    }

    if (path[0] === "meetings" && path[1] && path[2] === "actions" && path.length === 3) {
      const id = z.string().uuid().parse(path[1]);
      const body = await req.json();
      const isEvaluation =
        body?.kind === "evaluation" || body?.kind === "evaluations";
      if (isEvaluation ? !u.canEvaluate : !u.canManageMeetings)
        throw new ApiError(
          403,
          isEvaluation
            ? "สิทธิ์นี้ไม่สามารถทำแบบประเมินได้"
            : "สิทธิ์นี้ดูข้อมูลได้ แต่บันทึกหรือแก้ไขงานไม่ได้",
        );
      await ownedMeeting(id);
      await withMeetingTransaction(async (tx) => {
        const m = (
          await tx.query("select * from meetings where id=$1 for update", [id])
        ).rows[0];
        if (!m) throw new ApiError(404, "ไม่พบการประชุมหรือไม่มีสิทธิ์เข้าถึง");
        const participantCheck = async (pid: string) => {
          const p = await tx.query(
            "select id from participants where id=$1 and meeting_id=$2",
            [pid, id],
          );
          if (!p.rowCount)
            throw new ApiError(400, "ผู้เข้าประชุมไม่ได้อยู่ในการประชุมนี้");
        };
        if (body.kind === "registration") {
          const open = z.boolean().parse(body.open);
          if (m.state === "completed")
            throw new ApiError(409, "การประชุมนี้ปิดแล้ว");
          await tx.query(
            "update meetings set registration_open=$2,state=case when $2 then 'active' else state end where id=$1",
            [id, open],
          );
        } else if (body.kind === "complete") {
          await tx.query(
            "update meetings set state='completed',registration_open=false where id=$1",
            [id],
          );
        } else if (body.kind === "rotate") {
          await tx.query(
            "update meetings set share_token=$2,share_version=share_version+1 where id=$1",
            [id, randomBytes(32).toString("hex")],
          );
          await tx.query(
            "delete from participant_sessions where meeting_id=$1",
            [id],
          );
        } else if (body.kind === "info") {
          const a = info.parse(body);
          await tx.query(
            "update meetings set title=$2,notes=$3,next_meeting_note=$4,starts_at=$5,location=$6,chair=$7 where id=$1",
            [
              id,
              a.title,
              a.notes,
              a.nextMeetingNote,
              a.startsAt,
              a.location,
              a.chair,
            ],
          );
        } else if (body.kind === "participant") {
          if (m.state === "completed")
            throw new ApiError(409, "การประชุมนี้ปิดแล้ว");
          const eid = z.string().uuid().parse(body.employeeId);
          const e = (await findActiveHrmEmployeesByIds(tx, [eid]))[0];
          if (!e) throw new ApiError(400, "ไม่พบพนักงาน");
          await tx.query(
            "insert into participants(meeting_id,employee_id,name,position) values($1,$2,$3,$4)",
            [id, e.id, e.name, e.position],
          );
        } else if (body.kind === "topic") {
          const a = topic.parse(body);
          await participantCheck(a.participantId);
          if (body.id) {
            const tid = z.string().uuid().parse(body.id);
            const result = await tx.query(
              "update topics set participant_id=$3,title=$4,details=$5,resolution=$6,status=$7 where id=$1 and meeting_id=$2",
              [
                tid,
                id,
                a.participantId,
                a.title,
                a.details,
                a.resolution,
                a.status,
              ],
            );
            if (!result.rowCount) throw new ApiError(404, "ไม่พบหัวข้อ");
          } else {
            await tx.query(
              "insert into topics(meeting_id,participant_id,title,details,resolution,status) values($1,$2,$3,$4,$5,$6)",
              [id, a.participantId, a.title, a.details, a.resolution, a.status],
            );
          }
        } else if (body.kind === "suggestion") {
          const a = suggestion.parse(body);
          await participantCheck(a.participantId);
          if (
            a.topicId &&
            !(
              await tx.query(
                "select id from topics where id=$1 and meeting_id=$2",
                [a.topicId, id],
              )
            ).rowCount
          )
            throw new ApiError(400, "หัวข้อไม่ได้อยู่ในการประชุมนี้");
          await tx.query(
            "insert into suggestions(meeting_id,participant_id,topic_id,content) values($1,$2,$3,$4)",
            [id, a.participantId, a.topicId, a.content],
          );
        } else if (body.kind === "evaluation" || body.kind === "evaluations") {
          const entries =
            body.kind === "evaluation"
              ? [evaluation.parse(body)]
              : z.array(evaluation).min(1).max(500).parse(body.evaluations);
          const participantIds = entries.map((entry) => entry.participantId);
          if (new Set(participantIds).size !== participantIds.length)
            throw new ApiError(400, "มีรายชื่อพนักงานซ้ำในผลประเมิน");
          const participants = await tx.query<{
            id: string;
            position: string;
            attended: boolean;
          }>(
            `select id,position,checked_in_at is not null as attended
             from participants where meeting_id=$1 and id=any($2::uuid[])`,
            [id, participantIds],
          );
          if (participants.rows.length !== entries.length)
            throw new ApiError(400, "ผู้เข้าประชุมไม่ได้อยู่ในการประชุมนี้");
          const participantById = new Map(
            participants.rows.map((participant) => [
              participant.id,
              participant,
            ]),
          );
          for (const entry of entries) {
            const participant = participantById.get(entry.participantId)!;
            if (!participant.attended)
              throw new ApiError(400, "ประเมินได้เฉพาะผู้ที่ลงชื่อเข้าร่วมประชุม");
            if (isEvaluationExemptPosition(participant.position))
              throw new ApiError(400, "ตำแหน่ง CEO ไม่อยู่ในกลุ่มประเมิน");
          }
          const placeholders = entries
            .map((_, index) => {
              const offset = index * 5;
              return `($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4},$${offset + 5})`;
            })
            .join(",");
          await tx.query(
            `insert into evaluations(participant_id,score,comment,evaluator_user_id,evaluator_name) values ${placeholders}
             on conflict(participant_id) do update set
               score=excluded.score,
               comment=excluded.comment,
               evaluator_user_id=excluded.evaluator_user_id,
               evaluator_name=excluded.evaluator_name,
               updated_at=now()`,
            entries.flatMap((entry) => [
              entry.participantId,
              entry.score,
              entry.comment,
              u.ownerUserId,
              u.name,
            ]),
          );
        } else if (["delete-topic", "delete-suggestion"].includes(body.kind)) {
          const item = z.string().uuid().parse(body.id);
          const table =
            body.kind === "delete-topic" ? "topics" : "suggestions";
          await tx.query(`delete from ${table} where id=$1 and meeting_id=$2`, [
            item,
            id,
          ]);
        } else {
          throw new ApiError(400, "คำสั่งไม่ถูกต้อง");
        }
      });
      return respond({ ok: true });
    }

    throw new ApiError(404, "ไม่พบรายการ");
  } catch (e) {
    return failedFeedbackMutation(e);
  }
}

export async function PATCH(req: NextRequest, ctx: Context) {
  try {
    const path = (await ctx.params).path ?? [];
    mutationGuard(req, { allowMultipart: path[0] === "feedback" });
    const u = await meetingManager(req);

    if (path[0] === "feedback" && path[1] && path.length === 2) {
      const internalScope = req.nextUrl.searchParams.get("scope") === "internal";
      if (
        !u.canManageFeedback ||
        (internalScope
          ? !u.canAccessInternalErrorsPage
          : !u.canAccessFeedbackPage)
      ) {
        throw new ApiError(403, "สิทธิ์นี้ดูข้อมูลได้ แต่บันทึกหรือแก้ไขงานไม่ได้");
      }
      const { body, images, removeImageIds } = await feedbackMutation(req);
      const id = z.string().uuid().parse(path[1]);
      const values = await feedbackFields(feedbackForScope(req, body));
      let createdImagePaths: string[] = [];
      let removedImagePaths: string[] = [];
      try {
        await withMeetingTransaction(async (tx) => {
          const updated = await tx.query(
            `update customer_feedback set customer_name=$2,house_number=$3,
              inspection_round=$4,received_date=$5::date,channel=$6,category=$7,employee_id=$8,
              employee_name=$9,sentiment=$10,other_type=$11,content=$12,
              follow_up_status=$13,severity=$14,resolution=$15,cost=$16,updated_at=now()
             where id=$1 and (sentiment = 'late') = $17 returning id`,
            [
              id,
              values.customerName,
              values.houseNumber,
              values.inspectionRound,
              values.receivedDate,
              values.channel,
              values.category,
              values.employeeId,
              values.employeeName,
              values.sentiment,
              values.otherType,
              values.content,
              values.followUpStatus,
              values.severity,
              values.resolution,
              values.cost,
              internalScope,
            ],
          );
          if (!updated.rowCount) throw new ApiError(404, "ไม่พบ Feedback");
          const imageFiles = await persistFeedbackImages(
            tx,
            id,
            images,
            removeImageIds,
          );
          createdImagePaths = imageFiles.createdPaths;
          removedImagePaths = imageFiles.removedPaths;
        });
      } catch (error) {
        await removeFeedbackFiles(createdImagePaths);
        throw error;
      }
      await removeFeedbackFiles(removedImagePaths);
      return respond({ ok: true });
    }

    throw new ApiError(404, "ไม่พบรายการ");
  } catch (e) {
    return failedFeedbackMutation(e);
  }
}

export async function DELETE(req: NextRequest, ctx: Context) {
  try {
    mutationGuard(req);
    const u = await meetingManager(req);
    const path = (await ctx.params).path ?? [];

    if (path[0] === "meetings" && path[1] && path.length === 2) {
      if (!u.canManageMeetings)
        throw new ApiError(403, "สิทธิ์นี้ดูข้อมูลได้ แต่ลบงานไม่ได้");
      const id = z.string().uuid().parse(path[1]);
      const deleted = await meetingDb.query(
        "delete from meetings where id=$1 returning id",
        [id],
      );
      if (!deleted.rowCount)
        throw new ApiError(404, "ไม่พบการประชุมหรือไม่มีสิทธิ์ลบรายการนี้");
      return respond({ ok: true });
    }

    if (path[0] === "feedback" && path[1] && path.length === 2) {
      if (!u.canManageFeedback)
        throw new ApiError(403, "สิทธิ์นี้ดูข้อมูลได้ แต่ลบงานไม่ได้");
      const id = z.string().uuid().parse(path[1]);
      const imagePaths = await withMeetingTransaction(async (tx) => {
        const record = await tx.query<{ id: string; sentiment: string }>(
          "select id,sentiment from customer_feedback where id=$1 for update",
          [id],
        );
        if (!record.rowCount) throw new ApiError(404, "ไม่พบ Feedback");
        const isInternal = record.rows[0].sentiment === "late";
        if (
          isInternal
            ? !u.canAccessInternalErrorsPage
            : !u.canAccessFeedbackPage
        ) {
          throw new ApiError(403, "สิทธิ์นี้ดูข้อมูลได้ แต่ลบงานไม่ได้");
        }
        const paths = (
          await tx.query<{ storage_path: string }>(
            "select storage_path from customer_feedback_images where feedback_id=$1",
            [id],
          )
        ).rows.map((row) => row.storage_path);
        await tx.query("delete from customer_feedback where id=$1", [id]);
        return paths;
      });
      await removeFeedbackFiles(imagePaths);
      return respond({ ok: true });
    }

    throw new ApiError(404, "ไม่พบรายการ");
  } catch (e) {
    return failed(e);
  }
}
