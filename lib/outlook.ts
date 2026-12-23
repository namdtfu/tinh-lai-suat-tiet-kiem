import {
  addMonthsClamped,
  signedDaysBetween,
  calculateCycleValueOnDate,
  INTEREST_DEDUCTION_RATE,
  type SavingsItem,
} from "./savings.ts";

export function forecast(
  capital: number,
  monthly: number,
  annual: number,
  months: number,
) {
  const rate = (annual * (1 - INTEREST_DEDUCTION_RATE)) / 1200;
  const growth = (1 + rate) ** months;
  const factor = rate ? (growth - 1) / rate : months;
  return { value: capital * growth + monthly * factor, factor };
}

export function goalPlan(
  start: string,
  deadline: string | undefined,
  capital: number,
  target: number,
  monthly: number,
  annual: number,
) {
  let months = 0;
  while (
    deadline &&
    months < 1200 &&
    addMonthsClamped(start, months + 1) <= deadline
  )
    months++;
  const base = forecast(capital, 0, annual, months);
  const required = months
    ? Math.ceil(Math.max(0, target - base.value) / base.factor)
    : Math.ceil(Math.max(0, target - capital));
  let n = 0;
  while (n < 1200 && forecast(capital, monthly, annual, n).value < target) n++;
  return {
    months,
    required,
    date:
      forecast(capital, monthly, annual, n).value >= target
        ? addMonthsClamped(start, n)
        : null,
    interest:
      forecast(capital, monthly, annual, n).value - capital - monthly * n,
  };
}

export function atDate(
  items: SavingsItem[],
  date: string,
  renew: number | null,
  start = "",
) {
  return items.reduce((sum, item) => {
    if (date < item.startDate) return sum;
    const days = signedDaysBetween(item.maturityDate < start ? start : item.maturityDate, date);
    if (renew !== null && item.termType !== "open-ended" && days > 0)
      return (
        sum +
        item.totalAmount *
          (1 + (renew * (1 - INTEREST_DEDUCTION_RATE) * days) / 36500)
      );
    return sum + calculateCycleValueOnDate(item, date);
  }, 0);
}

export function reminders(items: SavingsItem[], lead: number) {
  const events = items.map((item) =>
    [
      "BEGIN:VEVENT",
      "UID:" + item.id + "-" + item.maturityDate + "@moneymind",
      "DTSTAMP:" +
        new Date().toISOString().replace(/[-:]/g, "").split(".")[0] +
        "Z",
      "DTSTART;VALUE=DATE:" + item.maturityDate.replaceAll("-", ""),
      "SUMMARY:MoneyMind • Đáo hạn khoản gửi",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Kiểm tra sổ tiết kiệm",
      "TRIGGER:-P" + lead + "D",
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n"),
  );
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MoneyMind//VN//VI",
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
