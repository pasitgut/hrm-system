import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  isSystemAdminSession,
  SYSTEM_ADMIN_DISPLAY_NAME,
} from "@/lib/auth/admin";
import { ApiAuthError, requireApiUser } from "@/lib/auth/dal";
import { canAccessPage } from "@/lib/auth/page-access";
import {
  canEvaluateMeetings,
  canManageFeedback,
  canManageMeetings,
  canManageUserPermissions,
  canViewEmployeeProfiles,
  canViewFeedback,
  canViewMeetings,
} from "@/lib/auth/permissions";
import { postgresErrorCode } from "@/lib/db/errors";
import { meetingDb } from "@/lib/meeting/db";
import type { MeetingUser } from "@/lib/meeting/types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type Manager = MeetingUser & {
  ownerUserId: string | null;
  canAccessFeedbackPage: boolean;
  canAccessInternalErrorsPage: boolean;
};

export async function meetingManager(req: NextRequest): Promise<Manager> {
  let user;
  try {
    user = await requireApiUser(req);
  } catch (err) {
    if (err instanceof ApiAuthError) {
      if (err.status === 401) throw new ApiError(401, "กรุณาเข้าสู่ระบบ");
      throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ใช้งาน");
    }
    throw err;
  }

  const isSystemAdmin = isSystemAdminSession(user);
  let name = isSystemAdmin ? SYSTEM_ADMIN_DISPLAY_NAME : user.email;
  if (!isSystemAdmin && user.employeeId) {
    const { rows } = await meetingDb.query<{ name: string }>(
      `SELECT btrim(concat_ws(' ', NULLIF(btrim(first_name), ''), NULLIF(btrim(last_name), ''))) AS name
       FROM employees
       WHERE id = $1
       LIMIT 1`,
      [user.employeeId],
    );
    const resolved = rows[0]?.name?.trim();
    if (resolved) name = resolved;
  }

  const canAccessMeetingsPage = canAccessPage(user.permissions, "meetings");
  const canAccessFeedbackPage = canAccessPage(user.permissions, "feedback");
  const canAccessInternalErrorsPage = canAccessPage(
    user.permissions,
    "internal_errors",
  );
  const hasAnyMeeting =
    canAccessMeetingsPage && canViewMeetings(user.permissions);
  const hasAnyFeedback =
    (canAccessFeedbackPage || canAccessInternalErrorsPage) &&
    canViewFeedback(user.permissions);

  if (!hasAnyMeeting && !hasAnyFeedback) {
    throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ใช้งาน");
  }

  return {
    id: user.sub,
    ownerUserId: isSystemAdmin ? null : user.sub,
    name,
    email: user.email,
    role: user.role,
    isSystemAdmin,
    canViewMeetings: hasAnyMeeting,
    canManageMeetings: hasAnyMeeting && canManageMeetings(user.permissions),
    canEvaluate: hasAnyMeeting && canEvaluateMeetings(user.permissions),
    canViewFeedback: hasAnyFeedback,
    canManageFeedback: hasAnyFeedback && canManageFeedback(user.permissions),
    canViewEmployees:
      canAccessPage(user.permissions, "employees") &&
      canViewEmployeeProfiles(user.permissions),
    canManageUsers: canManageUserPermissions(user.permissions),
    canAccessFeedbackPage,
    canAccessInternalErrorsPage,
  };
}

export async function ownedMeeting(id: string) {
  const { rows } = await meetingDb.query("select * from meetings where id=$1", [
    id,
  ]);
  if (!rows[0]) throw new ApiError(404, "ไม่พบการประชุมหรือไม่มีสิทธิ์เข้าถึง");
  return rows[0];
}

export async function meetingData(id: string, includeEvaluations = true) {
  const [m, p, t, s, e] = await Promise.all([
    meetingDb.query(
      `SELECT m.*,
        COALESCE(
          NULLIF(btrim(concat_ws(' ', NULLIF(btrim(oe.first_name), ''), NULLIF(btrim(oe.last_name), ''))), ''),
          NULLIF(btrim(m.owner_name), ''),
          ''
        ) AS owner_name
      FROM meetings m
      LEFT JOIN users u ON u.id = m.owner_user_id
      LEFT JOIN employees oe ON oe.id = u.employee_id
      WHERE m.id = $1`,
      [id],
    ),
    meetingDb.query(
      "select * from participants where meeting_id=$1 order by name",
      [id],
    ),
    meetingDb.query(
      "select t.*,p.name as proposer_name,p.position as proposer_position from topics t join participants p on p.id=t.participant_id where t.meeting_id=$1 order by t.created_at",
      [id],
    ),
    meetingDb.query(
      "select s.*,p.name as author_name,t.title as topic_title from suggestions s join participants p on p.id=s.participant_id left join topics t on t.id=s.topic_id where s.meeting_id=$1 order by s.created_at",
      [id],
    ),
    includeEvaluations
      ? meetingDb.query(
          "select e.*,p.name,p.position from evaluations e join participants p on p.id=e.participant_id where p.meeting_id=$1",
          [id],
        )
      : Promise.resolve({ rows: [], rowCount: 0 }),
  ]);
  return {
    meeting: m.rows[0],
    participants: p.rows,
    topics: t.rows,
    suggestions: s.rows,
    evaluations: e.rows,
  };
}

export function mutationGuard(
  req: NextRequest,
  options: { allowMultipart?: boolean } = {},
) {
  const origin = req.headers.get("origin");
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  const forwardedOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : undefined;
  const appBaseRaw = process.env.APP_BASE_URL?.trim();
  const appBaseOrigin = appBaseRaw
    ? (() => {
        try {
          return new URL(appBaseRaw).origin;
        } catch {
          return appBaseRaw;
        }
      })()
    : undefined;
  const allowed = [new URL(req.url).origin, forwardedOrigin, appBaseOrigin].filter(
    (value): value is string => Boolean(value),
  );
  if (origin && !allowed.includes(origin))
    throw new ApiError(403, "คำขอไม่ได้มาจากเว็บไซต์นี้");
  const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";
  if (
    !contentType.startsWith("application/json") &&
    !(options.allowMultipart && contentType.startsWith("multipart/form-data"))
  )
    throw new ApiError(415, "กรุณาส่งข้อมูล JSON");
}

export function respond(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function failed(err: unknown) {
  if (err instanceof ApiError)
    return respond({ error: err.message }, err.status);
  if (err instanceof ZodError) {
    const fieldErrors = Object.fromEntries(
      err.issues.flatMap((issue) =>
        issue.path.length ? [[String(issue.path[0]), issue.message]] : [],
      ),
    );
    return respond(
      {
        error: err.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง",
        fieldErrors,
      },
      400,
    );
  }
  const code = postgresErrorCode(err);
  if (code === "23505")
    return respond({ error: "ข้อมูลซ้ำ กรุณาตรวจสอบรายการเดิม" }, 409);
  if (code === "22P02") return respond({ error: "รหัสรายการไม่ถูกต้อง" }, 400);
  console.error(err);
  return respond({ error: "บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง" }, 500);
}
