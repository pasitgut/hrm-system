export class ServiceClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly service?: string,
  ) {
    super(message);
    this.name = "ServiceClientError";
  }
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type ServiceFetchOptions = {
  baseUrl: string;
  path: string;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  internalSecret?: string;
  requestId?: string;
  timeoutMs?: number;
  serviceName?: string;
  fetchImpl?: FetchLike;
};

export async function serviceFetchJson<T>(options: ServiceFetchOptions): Promise<T> {
  const {
    baseUrl,
    path,
    method = "GET",
    body,
    headers = {},
    internalSecret,
    requestId,
    timeoutMs = 15_000,
    serviceName = "downstream-service",
    fetchImpl = fetch,
  } = options;

  const trimmedBase = baseUrl.replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${trimmedBase}${normalizedPath}`;

  const outgoingHeaders = new Headers(headers);
  outgoingHeaders.set("Accept", "application/json");
  if (internalSecret) {
    outgoingHeaders.set("Authorization", `Bearer ${internalSecret}`);
  }
  if (requestId) {
    outgoingHeaders.set("X-Request-Id", requestId);
  }
  if (body !== undefined && !outgoingHeaders.has("Content-Type")) {
    outgoingHeaders.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: outgoingHeaders,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const isTimeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new ServiceClientError(
      isTimeout ? `${serviceName} request timed out` : `Failed to connect to ${serviceName}`,
      isTimeout ? 504 : 502,
      isTimeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNREACHABLE",
      serviceName,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ServiceClientError(
      `${serviceName} returned invalid JSON (HTTP ${response.status})`,
      response.ok ? 502 : response.status,
      "INVALID_UPSTREAM_JSON",
      serviceName,
    );
  }

  if (!response.ok) {
    const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    const message =
      (typeof record.error === "string" && record.error)
      || (typeof record.message === "string" && record.message)
      || `${serviceName} request failed (HTTP ${response.status})`;
    const code = typeof record.code === "string" ? record.code : undefined;
    throw new ServiceClientError(message, response.status, code, serviceName);
  }

  return payload as T;
}
