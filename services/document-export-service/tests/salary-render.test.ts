import { describe, expect, it } from "bun:test";
import { createDocumentExportApp } from "../src/app";

const SECRET = "salary-render-test-secret";

function makeApp() {
  return createDocumentExportApp({
    disableRequestLogs: true,
    internalSecret: () => SECRET,
  });
}

const item = {
  id: "e-1:2026-1",
  employeeId: "11111111-1111-1111-1111-111111111111",
  revision: 1,
  data: {
    code: "0001",
    name: "สมชาย ใจดี",
    department: "วิศวกรรม",
    year: 2026,
    month: 1,
    bank: "KBANK",
    bankAccount: "0012345678",
    incomes: { salary: 3_000_000, ot: 150_000 },
    deductions: { tax: 50_000, social_security: 75_000 },
    incomeTotal: 3_150_000,
    deductionTotal: 125_000,
    netPay: 3_025_000,
  },
  cumulative: { income: 3_150_000, tax: 50_000, social: 75_000, provident: 0 },
  missingMonths: [],
};

function renderRequest(format: string, authed = true) {
  return new Request("http://localhost/v1/render/salary-slips", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authed ? { authorization: `Bearer ${SECRET}` } : {}),
    },
    body: JSON.stringify({ format, items: [item] }),
  });
}

describe("POST /v1/render/salary-slips (HRM-mode slips)", () => {
  it("rejects unauthenticated callers", async () => {
    const res = await makeApp().handle(renderRequest("pdf", false));
    expect(res.status).toBe(401);
  });

  it("renders a PDF buffer for HRM-mode items", async () => {
    const res = await makeApp().handle(renderRequest("pdf"));
    expect(res.status).toBe(200);
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 4).toString()).toBe("%PDF");
    expect(res.headers.get("content-type")).toContain("application/pdf");
  });

  it("renders an XLSX buffer for HRM-mode items", async () => {
    const res = await makeApp().handle(renderRequest("xlsx"));
    expect(res.status).toBe(200);
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes[0]).toBe(0x50); // ZIP / PK
    expect(bytes[1]).toBe(0x4b);
  });
});
