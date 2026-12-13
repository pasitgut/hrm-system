import { describe, expect, it } from "bun:test";
import {
  createSignedUpload,
  downloadStorageObject,
  isStorageDirectConfigured,
  storageObjectPath,
} from "../src/index";

const config = {
  supabaseUrl: "https://proj.supabase.co",
  serviceRoleKey: "service-role-key",
  bucket: "hrm-uploads",
};

describe("@hrm/storage-direct", () => {
  it("reports unconfigured without env/credentials", () => {
    expect(isStorageDirectConfigured({})).toBe(false);
    expect(isStorageDirectConfigured(config)).toBe(true);
  });

  it("builds prefixed object paths with a sanitized file name", () => {
    const path = storageObjectPath("salary-slips/user-1", "my pay roll (2026).xlsx");
    expect(path.startsWith("salary-slips/user-1/")).toBe(true);
    expect(path.endsWith("-my_pay_roll_2026_.xlsx")).toBe(true);
  });

  it("creates a signed upload URL via the Supabase Storage REST API", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return Response.json({ signedUrl: "/object/upload/sign/hrm-uploads/salary-slips/u/f.xlsx?token=abc" });
    }) as typeof fetch;

    const signed = await createSignedUpload("salary-slips/u/f.xlsx", { ...config, fetchImpl });
    expect(signed.signedUrl).toBe(
      "https://proj.supabase.co/storage/v1/object/upload/sign/hrm-uploads/salary-slips/u/f.xlsx?token=abc",
    );
    expect(calls[0].url).toContain("/storage/v1/object/upload/sign/hrm-uploads/salary-slips/u/f.xlsx");
    const headers = new Headers(calls[0].init?.headers);
    expect(headers.get("authorization")).toBe("Bearer service-role-key");
  });

  it("downloads objects with the service key", async () => {
    const fetchImpl = (async () => new Response(new Uint8Array([1, 2, 3]))) as unknown as typeof fetch;
    const buffer = await downloadStorageObject("salary-slips/u/f.xlsx", { ...config, fetchImpl });
    expect([...buffer]).toEqual([1, 2, 3]);
  });

  it("throws a clear error when unconfigured", async () => {
    await expect(createSignedUpload("x/y.xlsx", {})).rejects.toThrow("SUPABASE_URL");
  });
});
