import { describe, expect, it } from "vitest";
import {
  dateLabel,
  evaluationScore,
  grade,
  isEvaluationExemptPosition,
} from "@/lib/meeting/domain";

describe("lib/meeting/domain", () => {
  it("grade boundaries map the 1–10 scale", () => {
    for (const [score, expected] of [
      [10, "ดีเยี่ยม"],
      [9, "ดีเยี่ยม"],
      [8, "ดี"],
      [7, "ดี"],
      [6, "พอใช้"],
      [5, "พอใช้"],
      [4, "ควรปรับปรุง"],
      [1, "ควรปรับปรุง"],
    ] as const) {
      expect(grade(score)).toBe(expected);
    }
  });

  it("evaluation chart uses the participant's 1–10 score", () => {
    expect(evaluationScore({ score: 8 })).toBe(8);
  });

  it("CEO positions are exempt from evaluations", () => {
    expect(isEvaluationExemptPosition("CEO")).toBe(true);
    expect(isEvaluationExemptPosition(" ceo ")).toBe(true);
    expect(isEvaluationExemptPosition("ช่างตรวจ")).toBe(false);
  });

  it("timestamps display Bangkok time independent of server timezone", () => {
    expect(dateLabel("2026-01-01T02:30:00Z", true)).toBe("09:30");
  });
});
