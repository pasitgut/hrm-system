import type { CheckerRow } from "@hrm/contracts";
import { createDefaultCacheStore, type CacheStore } from "./cache";
import { CircuitBreaker, type CircuitState } from "./circuit-breaker";
import { splitDateRangeIntoWindows, toBuddhist } from "./grouping";

export type CheckerErrorCode =
  | "CHECKER_NOT_CONFIGURED"
  | "CHECKER_AUTH_FAILED"
  | "CHECKER_UPSTREAM_HTML"
  | "CHECKER_TIMEOUT"
  | "CHECKER_CIRCUIT_OPEN"
  | "CHECKER_INVALID_JSON";

export class CheckerServiceError extends Error {
  constructor(
    message: string,
    public readonly status: 502 | 503 | 504,
    public readonly code: CheckerErrorCode,
  ) {
    super(message);
    this.name = "CheckerServiceError";
  }
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type CheckerClientOptions = {
  baseUrl?: string;
  email?: () => string | undefined;
  password?: () => string | undefined;
  cacheTtlMs?: number;
  sessionTtlMs?: number;
  timeoutMs?: number;
  defaultMaxPages?: number;
  windowDays?: number;
  cache?: CacheStore;
  breaker?: CircuitBreaker;
  fetchImpl?: FetchLike;
};

export type FetchInspectionsParams = {
  start: string;
  end: string;
  startPage?: number;
  maxPages?: number;
  bypassCache?: boolean;
};

export type FetchInspectionsResult = {
  rows: CheckerRow[];
  cached: boolean;
  fetchedAt: string;
  nextPage: number | null;
  hasMore: boolean;
};

const SESSION_CACHE_KEY = "checker:ci_session";
const WINDOW_CACHE_PREFIX = "checker:window:";

type CachedWindow = {
  rows: CheckerRow[];
  fetchedAt: string;
  nextPage: number | null;
  hasMore: boolean;
};

export function createCheckerClient(options: CheckerClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? process.env.CHECKER_BASE_URL ?? "https://checker.thomeinspector.com").replace(/\/+$/, "");
  const getEmail = options.email ?? (() => process.env.CHECKER_API_EMAIL?.trim());
  const getPassword = options.password ?? (() => process.env.CHECKER_API_PASSWORD);
  const cacheTtlMs = options.cacheTtlMs ?? Number(process.env.CHECKER_CACHE_TTL_MS ?? 120_000);
  const sessionTtlMs = options.sessionTtlMs ?? 20 * 60_000;
  const timeoutMs = options.timeoutMs ?? Number(process.env.CHECKER_TIMEOUT_MS ?? 15_000);
  const defaultMaxPages = options.defaultMaxPages ?? Number(process.env.CHECKER_MAX_PAGES ?? 50);
  const windowDays = options.windowDays ?? 7;
  const cache = options.cache ?? createDefaultCacheStore();
  const breaker = options.breaker ?? new CircuitBreaker();
  const fetchImpl = options.fetchImpl ?? fetch;

  let activeSession: string | null = null;
  let loginInFlight: Promise<string> | null = null;

  function isConfigured(): boolean {
    return Boolean(getEmail()?.trim() && getPassword());
  }

  function requireCredentials(): { email: string; password: string } {
    const email = getEmail()?.trim();
    const password = getPassword();
    if (!email || !password) {
      throw new CheckerServiceError(
        "กำหนด CHECKER_API_EMAIL และ CHECKER_API_PASSWORD ก่อนเชื่อมต่อ API Checker",
        503,
        "CHECKER_NOT_CONFIGURED",
      );
    }
    return { email, password };
  }

  async function safeFetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const isTimeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new CheckerServiceError(
        isTimeout ? "API Checker request timed out" : "Failed to connect to API Checker",
        isTimeout ? 504 : 502,
        isTimeout ? "CHECKER_TIMEOUT" : "CHECKER_AUTH_FAILED",
      );
    }
  }

  async function createSessionCookie(): Promise<string> {
    const response = await safeFetch(`${baseUrl}/adminlogin`, { cache: "no-store" });
    const setCookie = response.headers.get("set-cookie");
    if (!setCookie) {
      throw new CheckerServiceError("API Checker did not return a session cookie", 502, "CHECKER_AUTH_FAILED");
    }
    const match = setCookie.match(/(?:^|,\s*)ci_session=([^;,]+)/);
    if (!match?.[1]) {
      throw new CheckerServiceError("API Checker session cookie is missing ci_session", 502, "CHECKER_AUTH_FAILED");
    }
    return match[1];
  }

  async function performLogin(existingCookie: string | null): Promise<string> {
    const credentials = requireCredentials();
    const cookie = existingCookie ?? (await createSessionCookie());

    const body = new URLSearchParams({
      user_email: credentials.email,
      user_pass: credentials.password,
    });
    const response = await safeFetch(`${baseUrl}/adminlogin/admin_login`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: `ci_session=${cookie}`,
      },
      body,
      cache: "no-store",
    });

    const location = response.headers.get("location") ?? "";
    if (response.status !== 302 && response.status !== 303) {
      throw new CheckerServiceError(`API Checker login failed (HTTP ${response.status})`, 502, "CHECKER_AUTH_FAILED");
    }
    if (!location.includes("/home")) {
      throw new CheckerServiceError("API Checker login redirected to an unexpected page", 502, "CHECKER_AUTH_FAILED");
    }

    activeSession = cookie;
    await cache.set(SESSION_CACHE_KEY, cookie, sessionTtlMs);
    return cookie;
  }

  // Single-flight login lock prevents concurrent cold-start requests from
  // hammering /adminlogin simultaneously.
  async function ensureSession(forceFresh = false): Promise<string> {
    if (!forceFresh) {
      if (activeSession) return activeSession;
      const cachedSession = await cache.get<string>(SESSION_CACHE_KEY);
      if (cachedSession) {
        activeSession = cachedSession;
        return cachedSession;
      }
    }

    if (loginInFlight) return loginInFlight;

    loginInFlight = (async () => {
      try {
        if (forceFresh) {
          activeSession = null;
          await cache.delete(SESSION_CACHE_KEY);
          return await performLogin(null);
        }
        try {
          return await performLogin(activeSession);
        } catch {
          activeSession = null;
          return await performLogin(null);
        }
      } finally {
        loginInFlight = null;
      }
    })();

    return loginInFlight;
  }

  async function fetchPage(
    sessionCookie: string,
    page: number,
    startBuddhist: string,
    endBuddhist: string,
  ): Promise<CheckerRow[] | "HTML"> {
    const body = new URLSearchParams();
    body.append("page", String(page));
    body.append(
      "search",
      JSON.stringify({
        type: 2,
        text: "",
        status: "-1",
        development: "-1",
        start_date: startBuddhist,
        end_date: endBuddhist,
        inspect_no: "-1",
      }),
    );

    const response = await safeFetch(`${baseUrl}/inspectoraccept/get_table_mobile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
        Cookie: `ci_session=${sessionCookie}`,
      },
      body,
      cache: "no-store",
    });

    const text = await response.text();
    if (text.includes("<!DOCTYPE html")) {
      return "HTML";
    }
    try {
      return JSON.parse(text) as CheckerRow[];
    } catch {
      throw new CheckerServiceError(
        `API Checker returned invalid JSON (HTTP ${response.status})`,
        502,
        "CHECKER_INVALID_JSON",
      );
    }
  }

  async function fetchSingleRange(
    start: string,
    end: string,
    startPage: number,
    maxPages: number,
  ): Promise<{ rows: CheckerRow[]; nextPage: number | null; hasMore: boolean }> {
    const startBuddhist = toBuddhist(start);
    const endBuddhist = toBuddhist(end);
    const collected: CheckerRow[] = [];
    let session = await ensureSession(false);
    let page = startPage;
    let pagesFetched = 0;
    let reachedEnd = false;

    while (pagesFetched < maxPages) {
      let retry = 0;
      let data: CheckerRow[] | "HTML" | null = null;

      while (retry < 3) {
        data = await fetchPage(session, page, startBuddhist, endBuddhist);
        if (data !== "HTML") break;
        session = await ensureSession(true);
        retry += 1;
      }

      if (data === "HTML" || data === null) {
        throw new CheckerServiceError(
          "API Checker session retry limit was reached",
          502,
          "CHECKER_UPSTREAM_HTML",
        );
      }

      if (!Array.isArray(data) || data.length === 0) {
        reachedEnd = true;
        break;
      }

      collected.push(...data);
      page += 1;
      pagesFetched += 1;
    }

    const filtered = collected.filter((row) => row.request_status === "1" || row.request_status === "2");
    return {
      rows: filtered,
      nextPage: reachedEnd ? null : page,
      hasMore: !reachedEnd,
    };
  }

  async function getInspections(params: FetchInspectionsParams): Promise<FetchInspectionsResult> {
    requireCredentials();

    if (!breaker.canRequest()) {
      throw new CheckerServiceError(
        "API Checker circuit breaker is open due to recent upstream failures",
        503,
        "CHECKER_CIRCUIT_OPEN",
      );
    }

    const startPage = params.startPage ?? 0;
    const maxPages = params.maxPages ?? defaultMaxPages;
    const bypassCache = params.bypassCache ?? false;

    // When caller requests an explicit chunked page offset (startPage > 0), fetch directly
    // without window splitting so pagination cursor semantics stay exact.
    const useDateWindows = startPage === 0;
    const windows = useDateWindows
      ? splitDateRangeIntoWindows(params.start, params.end, windowDays)
      : [{ start: params.start, end: params.end }];

    const allRows: CheckerRow[] = [];
    let allCached = true;
    let latestFetchedAt = new Date().toISOString();
    let lastNextPage: number | null = null;
    let anyHasMore = false;

    try {
      for (const win of windows) {
        const cacheKey = `${WINDOW_CACHE_PREFIX}${win.start}::${win.end}::p${startPage}::m${maxPages}`;
        if (!bypassCache) {
          const hit = await cache.get<CachedWindow>(cacheKey);
          if (hit) {
            allRows.push(...hit.rows);
            latestFetchedAt = hit.fetchedAt;
            if (hit.hasMore) {
              anyHasMore = true;
              lastNextPage = hit.nextPage;
            }
            continue;
          }
        }

        allCached = false;
        const fresh = await fetchSingleRange(win.start, win.end, startPage, maxPages);
        const fetchedAt = new Date().toISOString();
        await cache.set<CachedWindow>(
          cacheKey,
          { rows: fresh.rows, fetchedAt, nextPage: fresh.nextPage, hasMore: fresh.hasMore },
          cacheTtlMs,
        );
        allRows.push(...fresh.rows);
        latestFetchedAt = fetchedAt;
        if (fresh.hasMore) {
          anyHasMore = true;
          lastNextPage = fresh.nextPage;
        }
      }

      breaker.recordSuccess();
      return {
        rows: allRows,
        cached: allCached,
        fetchedAt: latestFetchedAt,
        nextPage: anyHasMore ? lastNextPage : null,
        hasMore: anyHasMore,
      };
    } catch (error) {
      if (error instanceof CheckerServiceError && error.code !== "CHECKER_NOT_CONFIGURED") {
        breaker.recordFailure();
        activeSession = null;
      }
      throw error;
    }
  }

  async function invalidateCache(options: { start?: string; end?: string; resetSession?: boolean } = {}): Promise<number> {
    let cleared = 0;
    if (options.start && options.end) {
      const windows = splitDateRangeIntoWindows(options.start, options.end, windowDays);
      for (const win of windows) {
        cleared += await cache.clearByPrefix(`${WINDOW_CACHE_PREFIX}${win.start}::${win.end}`);
      }
    } else {
      cleared += await cache.clearByPrefix(WINDOW_CACHE_PREFIX);
    }

    if (options.resetSession) {
      activeSession = null;
      await cache.delete(SESSION_CACHE_KEY);
    }
    return cleared;
  }

  function getHealthState(): {
    configured: boolean;
    sessionActive: boolean;
    circuitState: CircuitState;
    upstream: string;
  } {
    return {
      configured: isConfigured(),
      sessionActive: activeSession !== null,
      circuitState: breaker.getState(),
      upstream: baseUrl,
    };
  }

  return {
    isConfigured,
    getInspections,
    invalidateCache,
    getHealthState,
  };
}
