export type FeedbackValidationField =
  | "receivedDate"
  | "customerName"
  | "houseNumber"
  | "inspectionRound"
  | "employeeNames"
  | "channel"
  | "channelOther"
  | "category"
  | "content"
  | "cost";

export type FeedbackValidationErrors = Partial<
  Record<FeedbackValidationField, string>
>;

export const feedbackValidationFieldLabels: Record<
  FeedbackValidationField,
  string
> = {
  receivedDate: "วันที่ได้รับ",
  customerName: "ชื่อลูกค้า",
  houseNumber: "บ้านเลขที่",
  inspectionRound: "รอบตรวจ",
  employeeNames: "ทีมช่าง / พนักงาน",
  channel: "ช่องทาง",
  channelOther: "ช่องทางอื่น ๆ",
  category: "หมวด",
  content: "รายละเอียด",
  cost: "Cost",
};

export type FeedbackSubmissionValues = {
  sentiment: "compliment" | "complaint" | "late";
  otherType?: "late" | "wrong_report";
  receivedDate: string;
  customerName: string;
  houseNumber: string;
  inspectionRound: string;
  inspectionRoundChoice?: string;
  inspectionRoundOther?: string;
  employeeCount: number;
  channel: string;
  channelOther: string;
  categoryCount: number;
  content: string;
  cost: string;
};

function validIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateFeedbackSubmission(
  values: FeedbackSubmissionValues,
): FeedbackValidationErrors {
  const errors: FeedbackValidationErrors = {};
  if (!validIsoDate(values.receivedDate))
    errors.receivedDate = "กรุณาระบุวันที่ได้รับให้ถูกต้อง";

  if (values.sentiment === "late") {
    if (!values.houseNumber.trim()) errors.houseNumber = "กรุณากรอกบ้านเลขที่";
    if (!values.inspectionRound.trim())
      errors.inspectionRound = "กรุณากรอกรอบตรวจ";
    if (!values.employeeCount)
      errors.employeeNames = "กรุณาเลือกทีมที่ไปตรวจอย่างน้อย 1 คน";
    if (values.otherType === "wrong_report" && !values.content.trim())
      errors.content = "กรุณากรอกรายละเอียดรายงานที่ส่งผิด";
    return errors;
  }

  if (!values.customerName.trim())
    errors.customerName = "กรุณากรอกชื่อลูกค้า";
  if (values.channel === "__other") {
    if (!values.channelOther.trim())
      errors.channelOther = "กรุณาระบุช่องทาง";
  } else if (!values.channel.trim()) {
    errors.channel = "กรุณาเลือกช่องทาง";
  }
  if (!values.categoryCount) errors.category = "กรุณาเลือกหมวดอย่างน้อย 1 ข้อ";
  if (!values.content.trim()) errors.content = "กรุณากรอกรายละเอียดที่ลูกค้าแจ้ง";

  if (values.inspectionRoundChoice === "other") {
    const otherRound = values.inspectionRoundOther?.trim() ?? "";
    const roundNumber = Number(otherRound);
    if (!otherRound) {
      errors.inspectionRound = "กรุณาระบุรอบตรวจอื่น ๆ";
    } else if (!Number.isSafeInteger(roundNumber) || roundNumber < 4) {
      errors.inspectionRound = "รอบอื่นต้องเป็นจำนวนเต็มตั้งแต่ 4 ขึ้นไป";
    }
  }

  if (values.sentiment === "complaint") {
    const rawCost = values.cost.trim();
    const cost = rawCost ? Number(rawCost) : 0;
    if (
      !Number.isFinite(cost) ||
      cost < 0 ||
      cost > 9999999999.99 ||
      Math.abs(Math.round(cost * 100) - cost * 100) > 1e-7
    ) {
      errors.cost = "กรุณากรอก Cost ตั้งแต่ 0 ถึง 9,999,999,999.99 บาท และไม่เกิน 2 ตำแหน่งทศนิยม";
    }
  }

  return errors;
}
