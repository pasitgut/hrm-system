import { Elysia } from "elysia";
import {
  DEFAULT_SESSION_COOKIE_NAME,
  extractCookieValue,
  verifyInternalBearerToken,
  verifySessionToken,
  type SessionPayload,
} from "./jwt";

export type InternalAuthPluginOptions = {
  secret?: () => string | undefined;
};

export function createInternalAuthPlugin(options: InternalAuthPluginOptions = {}) {
  const getSecret = options.secret ?? (() => process.env.INTERNAL_SERVICE_SECRET);

  return new Elysia({ name: "@hrm/auth/internal" }).onBeforeHandle({ as: "scoped" }, ({ request, set }) => {
    const result = verifyInternalBearerToken(request.headers.get("authorization"), getSecret());
    if (!result.ok) {
      set.status = result.status;
      return { success: false, error: result.error, code: result.status === 503 ? "INTERNAL_AUTH_UNCONFIGURED" : "UNAUTHORIZED" };
    }
  });
}

export type IntrospectFn = (token: string, requestId?: string) => Promise<SessionPayload | null>;

export type UserAuthPluginOptions = {
  jwtSecret?: () => string | undefined;
  cookieName?: string;
  introspect?: IntrospectFn;
  cacheTtlMs?: number;
};

type CachedUser = { user: SessionPayload | null; expiresAt: number };

export function createUserAuthPlugin(options: UserAuthPluginOptions = {}) {
  const getJwtSecret = options.jwtSecret ?? (() => process.env.JWT_SECRET);
  const cookieName = options.cookieName ?? process.env.SESSION_COOKIE_NAME ?? DEFAULT_SESSION_COOKIE_NAME;
  const cacheTtlMs = options.cacheTtlMs ?? 15_000;
  const cache = new Map<string, CachedUser>();

  return new Elysia({ name: "@hrm/auth/user" }).derive({ as: "scoped" }, async ({ request }) => {
    const token = extractCookieValue(request.headers.get("cookie"), cookieName);
    if (!token) {
      return { authUser: null as SessionPayload | null, sessionToken: null as string | null };
    }

    const secret = getJwtSecret();
    if (!secret) {
      return { authUser: null as SessionPayload | null, sessionToken: null as string | null };
    }

    const verified = await verifySessionToken(token, secret);
    if (!verified) {
      return { authUser: null as SessionPayload | null, sessionToken: null as string | null };
    }

    if (!options.introspect) {
      return { authUser: verified, sessionToken: token };
    }

    const now = Date.now();
    const cached = cache.get(token);
    if (cached && cached.expiresAt > now) {
      return { authUser: cached.user, sessionToken: token };
    }

    const requestId = request.headers.get("x-request-id") ?? undefined;
    const introspected = await options.introspect(token, requestId);
    if (cache.size > 500) {
      const firstKey = cache.keys().next().value;
      if (firstKey !== undefined) cache.delete(firstKey);
    }
    cache.set(token, { user: introspected, expiresAt: now + cacheTtlMs });

    return { authUser: introspected, sessionToken: token };
  });
}
