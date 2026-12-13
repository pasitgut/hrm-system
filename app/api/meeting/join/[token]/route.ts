import { NextRequest } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  meetingDb,
  withMeetingTransaction,
  type QueryExecutor,
} from "@/lib/meeting/db";
import {
  ApiError,
  failed,
  mutationGuard,
  respond,
} from "@/lib/meeting/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ token: string }> };

const hash = (v: string) => createHash("sha256").update(v).digest("hex");

async function publicMeeting(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token))
    throw new ApiError(404, "ลิงก์ไม่ถูกต้องหรือถูกยกเลิกแล้ว");
  const m = (
    await meetingDb.query("select * from meetings where share_token=$1", [
      token,
    ])
  ).rows[0];
  if (!m) throw new ApiError(404, "ลิงก์ไม่ถูกต้องหรือถูกยกเลิกแล้ว");
  return m;
}

async function attendee(
  req: NextRequest,
  m: Record<string, unknown>,
  client: QueryExecutor = meetingDb,
) {
  const cookie = req.cookies.get(`thome-attendee-${m.id}`)?.value;
  if (!cookie) return null;
  return (
    (
      await client.query(
        `select p.* from participant_sessions s join participants p on p.id=s.participant_id
         where s.token_hash=$1 and s.meeting_id=$2 and s.share_version=$3 and s.expires_at>now()`,
        [hash(cookie), m.id, m.share_version],
      )
    ).rows[0] ?? null
  );
}

export async function GET(req: NextRequest, ctx: Context) {
  try {
    const m = await publicMeeting((await ctx.params).token);
    const p = await attendee(req, m);
    const ps = (
      await meetingDb.query(
        "select id,name,position,checked_in_at from participants where meeting_id=$1 order by name",
        [m.id],
      )
    ).rows;
    const meetingTopicsPromise = meetingDb
      .query(
        `select t.id,t.title,t.details,t.status,t.created_at,p.name as participant_name
         from topics t left join participants p on p.id=t.participant_id
         where t.meeting_id=$1 order by t.created_at`,
        [m.id],
      )
      .then((r) => r.rows);
    const suggestionsPromise = p
      ? meetingDb
          .query(
            `select s.id,s.topic_id,s.content,s.created_at,t.title as topic_title
             from suggestions s left join topics t on t.id=s.topic_id
             where s.meeting_id=$1 and s.participant_id=$2 order by s.created_at desc`,
            [m.id, p.id],
          )
          .then((r) => r.rows)
      : Promise.resolve([]);
    const [meetingTopics, suggestions] = await Promise.all([
      meetingTopicsPromise,
      suggestionsPromise,
    ]);
    return respond({
      meeting: {
        title: m.title,
        starts_at: m.starts_at,
        location: m.location,
        chair: m.chair,
        state: m.state,
        registration_open: m.registration_open,
      },
      participants: ps,
      attendee: p,
      meetingTopics,
      suggestions,
    });
  } catch (e) {
    return failed(e);
  }
}

export async function POST(req: NextRequest, ctx: Context) {
  try {
    mutationGuard(req);
    const m = await publicMeeting((await ctx.params).token);
    const body = await req.json();
    const result = await withMeetingTransaction(async (tx) => {
      const current = (
        await tx.query("select * from meetings where id=$1 for update", [m.id])
      ).rows[0];
      if (!current || current.share_token !== m.share_token)
        throw new ApiError(409, "ลิงก์ถูกเปลี่ยนแล้ว กรุณาขอลิงก์ใหม่");
      if (body?.kind === "checkin") {
        if (!current.registration_open || current.state === "completed")
          throw new ApiError(409, "ปิดลงชื่อแล้ว กรุณาติดต่อหัวหน้า");
        const id = z.string().uuid().parse(body.participantId);
        const p = (
          await tx.query(
            "update participants set checked_in_at=coalesce(checked_in_at,now()) where id=$1 and meeting_id=$2 returning *",
            [id, m.id],
          )
        ).rows[0];
        if (!p) throw new ApiError(400, "รายชื่อไม่ถูกต้อง");
        const token = randomBytes(32).toString("hex");
        await tx.query(
          "insert into participant_sessions(token_hash,participant_id,meeting_id,share_version,expires_at) values($1,$2,$3,$4,now()+interval '2 days')",
          [hash(token), id, m.id, current.share_version],
        );
        return {
          kind: "checkin" as const,
          checkedInAt: p.checked_in_at,
          token,
        };
      }
      if (body?.kind === "topic") {
        if (current.state !== "active")
          throw new ApiError(
            409,
            "การประชุมนี้ยังไม่เปิดรับหรือปิดรับหัวข้อแล้ว",
          );
        const p = await attendee(req, current, tx);
        if (!p || !p.checked_in_at)
          throw new ApiError(401, "กรุณาลงชื่อเข้าร่วมก่อนเสนอหัวข้อ");
        const a = z
          .object({
            title: z.string().trim().min(1, "กรุณากรอกชื่อหัวข้อ").max(200),
            details: z.string().trim().max(10000).default(""),
            requestId: z.string().uuid(),
          })
          .parse(body);
        const inserted = await tx.query<{ id: string }>(
          `insert into topics(meeting_id,participant_id,title,details,source,request_id) values($1,$2,$3,$4,'employee',$5)
           on conflict(meeting_id,request_id) do nothing returning id`,
          [m.id, p.id, a.title, a.details, a.requestId],
        );
        return { kind: "created" as const, id: inserted.rows[0]?.id };
      }
      if (body?.kind === "suggestion") {
        if (current.state !== "active")
          throw new ApiError(409, "การประชุมนี้ปิดรับข้อเสนอแนะแล้ว");
        const p = await attendee(req, current, tx);
        if (!p || !p.checked_in_at)
          throw new ApiError(401, "กรุณาลงชื่อเข้าร่วมก่อนส่งข้อเสนอแนะ");
        const a = z
          .object({
            topicId: z.string().uuid().nullable(),
            content: z
              .string()
              .trim()
              .min(1, "กรุณากรอกข้อเสนอแนะ")
              .max(10000),
            requestId: z.string().uuid(),
          })
          .parse(body);
        if (
          a.topicId &&
          !(
            await tx.query(
              "select id from topics where id=$1 and meeting_id=$2",
              [a.topicId, m.id],
            )
          ).rowCount
        )
          throw new ApiError(400, "หัวข้อไม่ได้อยู่ในการประชุมนี้");
        const inserted = await tx.query<{ id: string }>(
          `insert into suggestions(meeting_id,participant_id,topic_id,content,request_id)
           values($1,$2,$3,$4,$5) on conflict(meeting_id,request_id) do nothing returning id`,
          [m.id, p.id, a.topicId, a.content, a.requestId],
        );
        return { kind: "created" as const, id: inserted.rows[0]?.id };
      }
      throw new ApiError(400, "คำสั่งไม่ถูกต้อง");
    });

    if (result.kind === "checkin") {
      const res = respond({ ok: true, checkedInAt: result.checkedInAt });
      const baseUrl = process.env.APP_BASE_URL?.trim() || req.url;
      res.cookies.set(`thome-attendee-${m.id}`, result.token, {
        httpOnly: true,
        sameSite: "lax",
        secure:
          new URL(baseUrl).protocol === "https:" ||
          req.headers.get("x-forwarded-proto") === "https",
        path: "/",
        maxAge: 172800,
      });
      return res;
    }

    return respond({ ok: true, id: result.id }, 201);
  } catch (e) {
    return failed(e);
  }
}
