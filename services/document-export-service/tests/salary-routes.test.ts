import { afterEach, describe, expect, it } from "bun:test";
import ExcelJS from "exceljs";
import { createDocumentExportApp } from "../src/app";

const originalFetch = globalThis.fetch;
const INTROSPECT_USER = {
  active: true,
  user: {
    sub: "u-1",
    id: "u-1",
    employeeId: "e-1",
    email: "hr@example.com",
    role: "hr",
    permissions: ["salary_slips.view", "salary_slips.export"],
    employeeName: "HR",
    employeeCode: null,
  },
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function installFetchStub(workbookBytes: Uint8Array) {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/internal/auth/introspect")) {
      return Response.json(INTROSPECT_USER);
    }
    if (url.includes("/storage/v1/object/upload/sign/")) {
      return Response.json({ signedUrl: `/object/upload/sign/hrm-uploads${url.split("/hrm-uploads")[1] ?? ""}?token=t` });
    }
    if (url.includes("/storage/v1/object/hrm-uploads/")) {
      return new Response(Buffer.from(workbookBytes));
    }
    if (init?.method === "DELETE") return Response.json({ message: "ok" });
    return Response.json({ error: "unexpected" }, { status: 500 });
  }) as typeof fetch;
  return calls;
}

function makeApp(storageDirect: Record<string, unknown>) {
  return createDocumentExportApp({
    disableRequestLogs: true,
    internalSecret: () => "test-internal-secret",
    coreApiUrl: () => "http://core.test",
    storageDirect: storageDirect as never,
  });
}

const authedJson = (path: string, body: unknown) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "hrm_session=test-token" },
    body: JSON.stringify(body),
  });

describe("document-export-service salary routes (direct upload)", () => {
  it("issues a signed upload URL when storage-direct is configured", async () => {
    installFetchStub(new Uint8Array());
    const app = makeApp({
      supabaseUrl: "https://proj.supabase.co",
      serviceRoleKey: "service-key",
      bucket: "hrm-uploads",
    });
    const res = await app.handle(authedJson("/api/salary-slips/upload-url", { fileName: "payroll-2026.xlsx" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.path).toContain("salary-slips/u-1/");
    expect(body.signedUrl).toContain("/storage/v1/object/upload/sign/hrm-uploads/salary-slips/u-1/");
  });

  it("returns 503 STORAGE_DIRECT_UNCONFIGURED when storage env is missing", async () => {
    installFetchStub(new Uint8Array());
    const app = makeApp({});
    const res = await app.handle(authedJson("/api/salary-slips/upload-url", { fileName: "payroll-2026.xlsx" }));
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("STORAGE_DIRECT_UNCONFIGURED");
  });

  it("rejects salary routes without a session cookie", async () => {
    installFetchStub(new Uint8Array());
    const app = makeApp({ supabaseUrl: "https://proj.supabase.co", serviceRoleKey: "k" });
    const res = await app.handle(
      new Request("http://localhost/api/salary-slips/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ files: [{ path: "x/y.xlsx", name: "y.xlsx" }] }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("parses JSON-mode files by downloading from storage (invalid workbook surfaces parser error)", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("other").getCell("A1").value = "other";
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
    const calls = installFetchStub(bytes);
    const app = makeApp({
      supabaseUrl: "https://proj.supabase.co",
      serviceRoleKey: "service-key",
      bucket: "hrm-uploads",
    });
    const res = await app.handle(
      authedJson("/api/salary-slips/parse", {
        files: [{ path: "salary-slips/u-1/w.xlsx", name: "w.xlsx" }],
      }),
    );
    // Download + parse ran (parser rejects the unrelated spreadsheet);
    // the point is the storage path was exercised end to end.
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("โครงสร้าง");
    expect(calls.some((url) => url.includes("/storage/v1/object/hrm-uploads/salary-slips/u-1/w.xlsx"))).toBe(true);
    expect(calls.some((url) => url.includes("DELETE") || url.includes("/storage/v1/object/hrm-uploads"))).toBe(true);
  });
});
