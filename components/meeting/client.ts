"use client";
export class ApiRequestError extends Error {
  constructor(
    message: string,
    public fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function apiRequestError(data: {
  error?: string;
  fieldErrors?: Record<string, string>;
}) {
  return new ApiRequestError(
    data.error ?? "ไม่สามารถเชื่อมต่อระบบได้",
    data.fieldErrors ?? {},
  );
}

export async function api<T>(
  path: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw apiRequestError(data);
  return data;
}
export const fetcher = <T>(path: string) => api<T>(path);
export async function apiFormData<T>(
  path: string,
  body: FormData,
  method = "POST",
): Promise<T> {
  const res = await fetch(path, { method, body, cache: "no-store" });
  const data = await res.json();
  if (!res.ok) throw apiRequestError(data);
  return data;
}
export function uuid() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (
      Number(c) ^
      (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))
    ).toString(16),
  );
}
