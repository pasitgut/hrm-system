import { SignJWT, jwtVerify } from "jose";
import { normalizeRole, type Role } from "./roles";

export type SessionPayload = {
  sub: string;
  employeeId: string;
  email: string;
  role: Role;
  permissions?: string[];
  mustChangePassword?: boolean;
  isSystemAdmin?: boolean;
};

export const DEFAULT_SESSION_COOKIE_NAME = "hrm_session";
export const DEFAULT_SESSION_DURATION_SECONDS = 60 * 60 * 8;

function encodeSecret(secret: string): Uint8Array {
  if (!secret || !secret.trim()) {
    throw new Error("JWT_SECRET is not set");
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(
  payload: SessionPayload,
  secret: string,
  durationSeconds = DEFAULT_SESSION_DURATION_SECONDS,
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${durationSeconds}s`)
    .sign(encodeSecret(secret));
}

export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<SessionPayload | null> {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, encodeSecret(secret));
    if (
      typeof payload.sub !== "string"
      || typeof payload.employeeId !== "string"
      || typeof payload.email !== "string"
      || typeof payload.role !== "string"
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      employeeId: payload.employeeId,
      email: payload.email,
      role: normalizeRole(payload.role),
      ...(payload.mustChangePassword === true ? { mustChangePassword: true } : {}),
      ...(payload.isSystemAdmin === true ? { isSystemAdmin: true } : {}),
    };
  } catch {
    return null;
  }
}

// Runtime-agnostic constant-time string comparison (works in Bun, Node, Cloudflare Workers).
export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  if (bytesA.length !== bytesB.length) return false;
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0;
}

export function verifyInternalBearerToken(
  authorizationHeader: string | null | undefined,
  expectedSecret: string | null | undefined,
): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  const secret = expectedSecret?.trim();
  if (!secret) {
    return { ok: false, status: 503, error: "INTERNAL_SERVICE_SECRET is not configured" };
  }
  const actual = authorizationHeader?.trim() ?? "";
  const expected = `Bearer ${secret}`;
  if (!constantTimeEqual(actual, expected)) {
    return { ok: false, status: 401, error: "Unauthorized internal caller" };
  }
  return { ok: true };
}

export function extractCookieValue(
  cookieHeader: string | null | undefined,
  cookieName = DEFAULT_SESSION_COOKIE_NAME,
): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    if (name === cookieName) {
      return decodeURIComponent(trimmed.slice(eqIndex + 1).trim());
    }
  }
  return undefined;
}
