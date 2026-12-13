const SENSITIVE_KEY_PATTERN =
  /password|authorization|cookie|set-cookie|private[_-]?key|refresh[_-]?token|api[_-]?secret|channel[_-]?secret|access[_-]?token|secret/i;

export const REDACTED = "[REDACTED]";

export function redactSecrets<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, depth + 1)) as unknown as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redactSecrets(val, depth + 1);
    }
    return out as T;
  }
  return value;
}
