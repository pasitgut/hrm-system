import { describe, expect, it } from "vitest";
import { validateFeedbackSubmission } from "@/lib/meeting/feedback-validation";

const validFeedback = {
  sentiment: "compliment" as const,
  receivedDate: "2026-10-15",
  customerName: "คุณสมชาย",
  houseNumber: "88/1",
  inspectionRound: "2",
  employeeCount: 1,
  channel: "LINE OA",
  channelOther: "",
  categoryCount: 1,
  content: "ประทับใจการให้บริการ",
  cost: "0",
};

describe("lib/meeting/feedback-validation", () => {
  it("feedback validation accepts a complete compliment", () => {
    expect(validateFeedbackSubmission(validFeedback)).toEqual({});
  });

  it("feedback validation accepts costs with two decimal places", () => {
    expect(
      validateFeedbackSubmission({
        ...validFeedback,
        sentiment: "complaint",
        inspectionRound: "1",
        inspectionRoundChoice: "1",
        cost: "0.29",
      }),
    ).toEqual({});
  });

  it("feedback validation identifies each missing required complaint field", () => {
    const errors = validateFeedbackSubmission({
      ...validFeedback,
      sentiment: "complaint",
      inspectionRound: "1",
      customerName: "  ",
      channel: "__other",
      channelOther: "",
      categoryCount: 0,
      content: "",
    });
    expect(errors).toEqual({
      customerName: "กรุณากรอกชื่อลูกค้า",
      channelOther: "กรุณาระบุช่องทาง",
      category: "กรุณาเลือกหมวดอย่างน้อย 1 ข้อ",
      content: "กรุณากรอกรายละเอียดที่ลูกค้าแจ้ง",
    });
  });

  it("complaint inspection round is optional and validates custom numeric rounds", () => {
    const omitted = validateFeedbackSubmission({
      ...validFeedback,
      sentiment: "complaint",
      inspectionRound: "",
      inspectionRoundChoice: "",
    });
    expect(omitted).toEqual({});

    for (const round of ["1", "2", "3"]) {
      expect(
        validateFeedbackSubmission({
          ...validFeedback,
          sentiment: "complaint",
          inspectionRound: round,
          inspectionRoundChoice: round,
        }),
      ).toEqual({});
    }

    const missingOther = validateFeedbackSubmission({
      ...validFeedback,
      sentiment: "complaint",
      inspectionRound: "",
      inspectionRoundChoice: "other",
      inspectionRoundOther: "",
    });
    expect(missingOther.inspectionRound).toBe("กรุณาระบุรอบตรวจอื่น ๆ");

    const invalid = validateFeedbackSubmission({
      ...validFeedback,
      sentiment: "complaint",
      inspectionRound: "3",
      inspectionRoundChoice: "other",
      inspectionRoundOther: "3",
    });
    expect(invalid.inspectionRound).toBe("รอบอื่นต้องเป็นจำนวนเต็มตั้งแต่ 4 ขึ้นไป");

    expect(
      validateFeedbackSubmission({
        ...validFeedback,
        sentiment: "complaint",
        inspectionRound: "4",
        inspectionRoundChoice: "other",
        inspectionRoundOther: "4",
      }),
    ).toEqual({});
  });

  it("late-arrival feedback requires house, inspection round, and team", () => {
    const errors = validateFeedbackSubmission({
      ...validFeedback,
      sentiment: "late",
      houseNumber: "",
      inspectionRound: "",
      employeeCount: 0,
    });
    expect(errors).toEqual({
      houseNumber: "กรุณากรอกบ้านเลขที่",
      inspectionRound: "กรุณากรอกรอบตรวจ",
      employeeNames: "กรุณาเลือกทีมที่ไปตรวจอย่างน้อย 1 คน",
    });
  });

  it("wrong-report feedback requires a description while sharing other-details validation", () => {
    const base = {
      ...validFeedback,
      sentiment: "late" as const,
      otherType: "wrong_report" as const,
      houseNumber: "3105",
      inspectionRound: "2",
      employeeCount: 1,
    };
    expect(validateFeedbackSubmission({ ...base, content: " " })).toEqual({
      content: "กรุณากรอกรายละเอียดรายงานที่ส่งผิด",
    });
    expect(validateFeedbackSubmission({ ...base, content: "ส่งรายงานผิดโครงการ" })).toEqual({});
  });

  it("feedback validation rejects invalid dates and costs", () => {
    const errors = validateFeedbackSubmission({
      ...validFeedback,
      sentiment: "complaint",
      receivedDate: "2026-02-30",
      cost: "-1",
    });
    expect(errors.receivedDate).toBe("กรุณาระบุวันที่ได้รับให้ถูกต้อง");
    expect(errors.cost ?? "").toMatch(/Cost/);
  });
});
