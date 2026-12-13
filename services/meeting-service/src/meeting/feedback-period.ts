export type FeedbackPeriodRange = {
  key: string;
  start: string;
  end: string;
  annual: boolean;
};

export function feedbackPeriodRange(period: string, fallbackMonth: string): FeedbackPeriodRange {
  const annualMatch = /^(\d{4})-all$/.exec(period);
  if (annualMatch) {
    const year = Number(annualMatch[1]);
    if (year > 0) {
      return {
        key: `${annualMatch[1]}-01`,
        start: `${annualMatch[1]}-01-01`,
        end: `${year + 1}-01-01`,
        annual: true,
      };
    }
  }

  const monthMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  const key = monthMatch ? period : fallbackMonth;
  const keyMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
  if (!keyMatch) throw new RangeError("fallbackMonth must be in YYYY-MM format");
  const year = Number(keyMatch[1]);
  const month = Number(keyMatch[2]);
  const nextMonth = new Date(Date.UTC(year, month, 1));
  return {
    key,
    start: `${key}-01`,
    end: `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, "0")}-01`,
    annual: false,
  };
}
