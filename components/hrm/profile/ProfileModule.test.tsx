// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { ROLE_DEFAULT_PERMISSIONS, type Role } from "@/lib/auth/roles";

let mockContext: {
  role: Role;
  permissions: readonly string[];
  employeeId: string;
  email: string;
  isSystemAdmin: boolean;
} = {
  role: "employee",
  permissions: ROLE_DEFAULT_PERMISSIONS.employee,
  employeeId: "emp-1",
  email: "somchai@example.com",
  isSystemAdmin: false,
};

vi.mock("@/components/hrm/HrmShell", () => ({
  useHrmRole: () => mockContext,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import ProfileModule from "@/components/hrm/profile/ProfileModule";

function makeProfilePayload(overrides: Record<string, unknown> = {}) {
  return {
    account: {
      isSystemAdmin: false,
      displayName: "สมชาย ใจดี",
      email: "somchai@example.com",
      role: "employee",
      lastLoginAt: "2026-11-28T03:00:00.000Z",
    },
    employee: {
      id: "emp-1",
      code: "2601",
      prefix: "นาย",
      firstName: "สมชาย",
      lastName: "ใจดี",
      nickname: "ชาย",
      firstNameEn: "Somchai",
      lastNameEn: "Jaidee",
      citizenIdMasked: "x-xxxx-xxxxx-16-3",
      birthDate: "1995-03-15",
      email: "somchai@example.com",
      phone: "0812345678",
      avatarUrl: null,
      lineConnected: true,
      startDate: "2024-01-15",
      endDate: null,
      workHoursPerDay: 8,
      weeklyHolidays: [0],
      department: { id: 1, name: "วิศวกรรม" },
      position: { id: 2, name: "ช่างตรวจ" },
      employmentStatus: { id: 1, name: "ปฏิบัติงาน" },
      employmentType: { id: 1, code: "full_time", name: "ประจำ" },
      managerId: "mgr-1",
      managerName: "หัวหน้า ทีม",
      isActive: true,
    },
    leave: {
      year: 2026,
      quotas: [
        { code: "sick", name: "ลาป่วย", annualQuotaDays: 30, maxAnnualQuotaDays: 30, quotaBasis: "fixed", usedDays: 2, pendingDays: 0, remainingDays: 28, availableDays: 28 },
        { code: "personal", name: "ลากิจ", annualQuotaDays: 6, maxAnnualQuotaDays: 6, quotaBasis: "tenure", usedDays: 1, pendingDays: 0.5, remainingDays: 5, availableDays: 4.5 },
        { code: "birthday", name: "ลาวันเกิด", annualQuotaDays: 1, maxAnnualQuotaDays: 1, quotaBasis: "fixed", usedDays: 0, pendingDays: 0, remainingDays: 1, availableDays: 1 },
        { code: "vacation", name: "ลาพักร้อน", annualQuotaDays: 6, maxAnnualQuotaDays: 6, quotaBasis: "fixed", usedDays: 0, pendingDays: 0, remainingDays: 6, availableDays: 6 },
      ],
      totals: {
        usedDays: 3,
        pendingDays: 0.5,
        remainingDays: 40,
        requestCount: 2,
      },
      recentRequests: [
        {
          id: "leave-1",
          leaveTypeCode: "sick",
          leaveTypeName: "ลาป่วย",
          startOn: "2026-09-02",
          endOn: "2026-09-03",
          session: "full",
          days: 2,
          reason: "ไข้หวัด",
          statusCode: "approved",
          statusName: "อนุมัติแล้ว",
        },
      ],
    },
    overtime: {
      month: "2026-11",
      year: 2026,
      monthSummary: {
        approvedHours: 5,
        weekdayApprovedHours: 2,
        holidayApprovedHours: 3,
        pendingHours: 1.5,
        rejectedHours: 0,
        requestCount: 3,
        byStatus: { approved: 2, pending: 1, rejected: 0 },
      },
      yearSummary: {
        approvedHours: 18,
        weekdayApprovedHours: 12,
        holidayApprovedHours: 6,
        pendingHours: 1.5,
        rejectedHours: 1,
        requestCount: 8,
        byStatus: { approved: 6, pending: 1, rejected: 1 },
      },
      requests: [
        {
          id: "ot-1",
          date: "2026-11-10",
          startTime: "18:00",
          endTime: "20:00",
          durationHours: 2,
          overtimeType: "weekday",
          reason: "สรุปรายงานตรวจบ้าน",
          statusCode: "approved",
          statusName: "อนุมัติแล้ว",
        },
      ],
    },
    assets: {
      activeBorrowedCount: 2,
      pendingCount: 1,
      returnedCount: 3,
      totalCount: 6,
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  mockContext = {
    role: "employee",
    permissions: ROLE_DEFAULT_PERMISSIONS.employee,
    employeeId: "emp-1",
    email: "somchai@example.com",
    isSystemAdmin: false,
  };
});

describe("ProfileModule", () => {
  it("renders personal & employment info, annual leave summary, monthly + YTD OT summary, and asset counts", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => makeProfilePayload(),
    })));

    render(<ProfileModule />);

    expect(await screen.findByRole("heading", { name: "นายสมชาย ใจดี" })).toBeInTheDocument();
    expect(screen.getAllByText("2601").length).toBeGreaterThan(0);
    expect(screen.getByText("x-xxxx-xxxxx-16-3")).toBeInTheDocument();
    expect(screen.getByText("เชื่อมต่อ LINE แล้ว")).toBeInTheDocument();
    expect(screen.getByText("วันอาทิตย์")).toBeInTheDocument();
    expect(screen.getByText("หัวหน้า ทีม")).toBeInTheDocument();

    expect(screen.getByText("3 วัน")).toBeInTheDocument();
    expect(screen.getAllByText("ไข้หวัด").length).toBeGreaterThan(0);

    expect(screen.getAllByText("5 ชม.")).toHaveLength(2);
    expect(screen.getByText("18 ชม.")).toBeInTheDocument();
    expect(screen.getAllByText("สรุปรายงานตรวจบ้าน").length).toBeGreaterThan(0);

    expect(screen.getByText("2 รายการ")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ยื่นคำขอลา" })).toHaveAttribute("href", "/leave");
    expect(screen.getByRole("link", { name: "ยื่นคำขอ OT" })).toHaveAttribute("href", "/ot");
  });

  it("refetches with updated year and month when navigating leave year and OT month", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      json: async () => makeProfilePayload(),
    }));
    vi.stubGlobal("fetch", fetchMock);

    render(<ProfileModule />);
    await screen.findByRole("heading", { name: "นายสมชาย ใจดี" });

    const initialUrl = new URL(fetchMock.mock.calls[0][0] as string, "http://localhost");
    const initialYear = Number(initialUrl.searchParams.get("year"));

    fireEvent.click(screen.getByRole("button", { name: "ปีก่อนหน้า" }));
    await waitFor(() => {
      const lastUrl = new URL(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][0] as string, "http://localhost");
      expect(Number(lastUrl.searchParams.get("year"))).toBe(initialYear - 1);
    });

    fireEvent.click(screen.getByRole("button", { name: "เดือนก่อนหน้า" }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(3);
    });
  });

  it("renders a clean system admin fallback when no employee record is linked", async () => {
    mockContext = {
      role: "hr",
      permissions: ROLE_DEFAULT_PERMISSIONS.hr,
      employeeId: "system-admin",
      email: "admin@peopleos.co",
      isSystemAdmin: true,
    };

    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        account: {
          isSystemAdmin: true,
          displayName: "ผู้ดูแลระบบ",
          email: "admin@peopleos.co",
          role: "hr",
          lastLoginAt: null,
        },
        employee: null,
        leave: null,
        overtime: null,
        assets: null,
      }),
    })));

    render(<ProfileModule />);

    expect(await screen.findByRole("heading", { name: "ผู้ดูแลระบบ" })).toBeInTheDocument();
    expect(screen.getByText(/ไม่มีประวัติพนักงาน วันลา หรือรายการ OT ส่วนตัวผูกอยู่/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ไปที่ทะเบียนพนักงาน" })).toHaveAttribute("href", "/employees");
  });

  it("shows an error alert with retry button when profile loading fails", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: "โหลดโปรไฟล์ไม่สำเร็จ" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeProfilePayload(),
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<ProfileModule />);

    expect(await screen.findByRole("alert")).toHaveTextContent("โหลดโปรไฟล์ไม่สำเร็จ");
    fireEvent.click(screen.getByRole("button", { name: "โหลดข้อมูลใหม่" }));
    expect(await screen.findByRole("heading", { name: "นายสมชาย ใจดี" })).toBeInTheDocument();
  });
});
