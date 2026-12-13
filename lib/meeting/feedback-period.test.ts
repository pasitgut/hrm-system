import { describe, expect, it } from "vitest";
import { feedbackPeriodRange } from "@/lib/meeting/feedback-period";

describe("lib/meeting/feedback-period", () => {
  it("yearly feedback period includes January through the end of the selected year", () => {
    expect(feedbackPeriodRange("2026-all", "2026-10")).toEqual({
      key: "2026-01",
      start: "2026-01-01",
      end: "2027-01-01",
      annual: true,
    });
  });

  it("monthly feedback period keeps the selected month bounds", () => {
    expect(feedbackPeriodRange("2026-02", "2026-10")).toEqual({
      key: "2026-02",
      start: "2026-02-01",
      end: "2026-03-01",
      annual: false,
    });
  });

  it("invalid feedback period falls back to the current month", () => {
    expect(feedbackPeriodRange("2026-13", "2026-10").key).toBe("2026-10");
  });
});
