import { describe, expect, it } from "bun:test";
import { createLogger, REDACTED, redactSecrets } from "../src/index";

describe("@hrm/logger", () => {
  it("redacts sensitive keys recursively", () => {
    const result = redactSecrets({
      user: "alice",
      password: "secret-password",
      headers: {
        Authorization: "Bearer xyz",
        Cookie: "hrm_session=abc",
        "x-request-id": "req-1",
      },
      nested: {
        google_private_key: "-----BEGIN PRIVATE KEY-----",
        refreshToken: "rt-123",
        safeField: "ok",
      },
    });

    expect(result.user).toBe("alice");
    expect(result.password).toBe(REDACTED);
    expect(result.headers.Authorization).toBe(REDACTED);
    expect(result.headers.Cookie).toBe(REDACTED);
    expect(result.headers["x-request-id"]).toBe("req-1");
    expect(result.nested.google_private_key).toBe(REDACTED);
    expect(result.nested.safeField).toBe("ok");
  });

  it("emits structured JSON lines with service and redacted metadata", () => {
    const lines: string[] = [];
    const logger = createLogger("checker-service", (line) => lines.push(line));
    logger.info("upstream_call", { requestId: "req-42", api_secret: "shhh" });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!);
    expect(parsed.service).toBe("checker-service");
    expect(parsed.level).toBe("info");
    expect(parsed.msg).toBe("upstream_call");
    expect(parsed.requestId).toBe("req-42");
    expect(parsed.api_secret).toBe(REDACTED);
  });
});
