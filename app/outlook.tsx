import { useEffect, useState } from "react";
import {
  addMonthsClamped,
  formatCurrency as money,
  formatDate,
  getTodayIso,
  signedDaysBetween,
  type SavingsItem,
} from "../lib/savings";
import { atDate, forecast, goalPlan, reminders } from "../lib/outlook";
import { goalSearchKey } from "../lib/planning";

export function Plan({
  capital,
  target,
  deadline,
}: {
  capital: number;
  target: number;
  deadline?: string;
}) {
  const [monthly, setMonthly] = useState(0);
  const [annual, setAnnual] = useState(6);
  const plan = goalPlan(
    getTodayIso(),
    deadline,
    capital,
    target,
    monthly,
    annual,
  );
  const faster = goalPlan(
    getTodayIso(),
    deadline,
    capital,
    target,
    monthly + 1000000,
    annual,
  );
  if (capital >= target) return null;
  return (
    <details className="mm">
      <summary>Kế hoạch đạt mục tiêu</summary>
      <div className="fields">
        <label>
          Góp mỗi tháng (₫)
          <input
            type="number"
            min="0"
            value={monthly || ""}
            placeholder="0"
            onChange={(e) => setMonthly(Math.max(0, +e.target.value))}
          />
        </label>
        <label>
          Lãi giả định (%/năm)
          <input
            type="number"
            min="0"
            max="100"
            step=".1"
            value={annual}
            onChange={(e) =>
              setAnnual(Math.min(100, Math.max(0, +e.target.value)))
            }
          />
        </label>
      </div>
      {deadline && (
        <p>
          {plan.months ? "Cần góp mỗi tháng" : "Cần bù ngay"}{" "}
          <b>{money(plan.required)}</b>
        </p>
      )}
      <p>
        {plan.date
          ? "Dự kiến " +
            formatDate(plan.date) +
            " · Lãi " +
            money(plan.interest)
          : "Chưa đạt trong 100 năm"}
      </p>
      {faster.date && <p>Góp thêm 1 triệu/tháng → {formatDate(faster.date)}</p>}
      <small>
        Mô phỏng lãi kép hằng tháng trên toàn bộ số dư, trừ 5% tiền lãi, góp
        cuối mỗi kỳ. Tối đa 100 năm.
      </small>
    </details>
  );
}

export function Owners({
  items,
  save,
}: {
  items: SavingsItem[];
  save: (items: SavingsItem[]) => void;
}) {
  const [changes, set] = useState<Record<number, string>>({});
  const guesses = items.map(
    (i) => i.owner || i.name.match(/^tiền của (.+)$/iu)?.[1].trim() || "",
  );
  const names = new Map<string, string>();
  for (const name of guesses)
    if (name && !names.has(goalSearchKey(name)))
      names.set(goalSearchKey(name), name);
  const values = items.map(
    (i, n) =>
      changes[i.id] ?? i.owner ?? names.get(goalSearchKey(guesses[n])) ?? "",
  );
  return (
    <details className="mm">
      <summary>
        Phân loại chủ sở hữu · {items.filter((i) => !i.owner).length} chưa gán
      </summary>
      <p>Kiểm tra gợi ý theo tên sổ trước khi áp dụng. Để trống nếu chưa rõ.</p>
      {items.map((i, n) => (
        <label className="pair" key={i.id}>
          <span>
            {i.name} · {formatDate(i.startDate)}
            <br />
            {money(i.amount)}
          </span>
          <input
            placeholder="Chủ sở hữu"
            maxLength={60}
            value={values[n]}
            onChange={(e) => set({ ...changes, [i.id]: e.target.value })}
          />
        </label>
      ))}
      <button
        onClick={(e) => {
          save(
            items.map((i, n) => ({
              ...i,
              owner: values[n].trim() || undefined,
            })),
          );
          set({});
          e.currentTarget.closest("details")?.removeAttribute("open");
        }}
      >
        Áp dụng phân loại
      </button>
    </details>
  );
}

export function CalendarTools({
  items,
  today,
}: {
  items: SavingsItem[];
  today: string;
}) {
  const [lead, set] = useState(3);
  const upcoming = items.filter(
    (i) => i.termType !== "open-ended" && i.maturityDate >= today,
  );
  return (
    <div className="mm">
      <div className="fields">
        <label>
          Nhắc trước
          <select value={lead} onChange={(e) => set(+e.target.value)}>
            {[1, 3, 7].map((n) => (
              <option value={n} key={n}>
                {n} ngày
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={!upcoming.length}
          onClick={() => {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(
              new Blob([reminders(upcoming, lead)], { type: "text/calendar" }),
            );
            link.download = "MoneyMind.ics";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          }}
        >
          Tải lịch ({upcoming.length} sổ)
        </button>
      </div>
      <p>
        {
          upcoming.filter(
            (i) => signedDaysBetween(today, i.maturityDate) <= lead,
          ).length
        }{" "}
        khoản đến hạn trong {lead} ngày. Nhập tệp vào ứng dụng lịch có hỗ trợ
        nhắc việc. Lịch đã tải không tự cập nhật.
      </p>
    </div>
  );
}

export function Outlook({
  items,
  today,
  fx,
  save,
}: {
  items: SavingsItem[];
  today: string;
  fx: number;
  save: (value: number) => void;
}) {
  const [annual, setRate] = useState(6);
  const [monthly, setMonthly] = useState(0);
  const [won, setWon] = useState(0);
  const [rate, setFx] = useState(fx);
  const [seconds, tick] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => tick((Date.now()-start)/1000), 1000);
    return () => clearInterval(id);
  }, []);
  const current = atDate(items, today, null);
  const daily = items.reduce(
    (s, i) =>
      s +
      (i.startDate <= today &&
      (i.termType === "open-ended" || i.maturityDate > today)
        ? (i.amount * i.interestRate * 0.95) / 36500
        : 0),
    0,
  );
  return (
    <div className="mm">
      <div className="vault">
        <span>Giá trị hiện tại</span>
        <strong>{money(current)}</strong>
        <span>
          ≈ {Math.round(current / (rate || fx)).toLocaleString("vi-VN")} ₩
        </span>
        <p>
          + {((daily * seconds) / 86400).toFixed(2)} ₫ lãi ước tính trong phiên
          xem
        </p>
      </div>
      <h3>Dự báo tài sản</h3>
      <div className="fields">
        <label>
          Lãi tái gửi (%/năm)
          <input
            type="number"
            value={annual}
            step=".1"
            min="0"
            max="100"
            onChange={(e) =>
              setRate(Math.min(100, Math.max(0, +e.target.value)))
            }
          />
        </label>
        <label>
          Góp mỗi tháng (₫)
          <input
            type="number"
            value={monthly || ""}
            placeholder="0"
            onChange={(e) => setMonthly(Math.max(0, +e.target.value))}
          />
        </label>
      </div>
      <div className="trio">
        {[3, 6, 12].map((n) => {
          const date = addMonthsClamped(today, n);
          const value =
            atDate(items, date, annual,today) + forecast(0, monthly, annual, n).value;
          return (
            <div key={n}>
              Sau {n} tháng<b>{money(value)}</b>
              <small>
                +{money(value - atDate(items, date, null) - monthly * n)} nhờ
                tái gửi và lãi góp
              </small>
            </div>
          );
        })}
      </div>
      <small>
        Giữ lãi suất từng sổ đến hạn, sau đó tái gửi cả gốc và lãi theo lãi đơn
        từ ngày đáo hạn (từ hôm nay nếu sổ đã quá hạn). Khoản góp cuối tháng tính lãi kép. Khấu trừ 5% tiền
        lãi.
      </small>
      <details>
        <summary>Quy đổi won · 1 ₩ ≈ {rate} ₫</summary>
        <div className="fields">
          <label>
            Nhập won (₩)
            <input type="number" min="0" value={won||""} placeholder="0" onChange={e=>setWon(Math.max(0,+e.target.value))}/>
            {money(won*rate)}
          </label>
          <label>
            Tỷ giá nhập tay
            <input
              type="number"
              min=".01"
              step=".01"
              value={rate || ""}
              onChange={(e) => setFx(Math.max(0, +e.target.value))}
            />
          </label>
          <button
            disabled={!rate || rate >= 10000 || rate === fx}
            onClick={() => save(rate)}
          >
            Lưu tỷ giá
          </button>
        </div>
      </details>
    </div>
  );
}

import { buildDailySavingsTrend } from "../lib/savings-trend";
export function Monthly({
  items,
  today,
}: {
  items: SavingsItem[];
  today: string;
}) {
  const series = buildDailySavingsTrend(
    items,
    addMonthsClamped(today.slice(0, 7) + "-01", -11),
    today,
  );
  const months = series.filter(
    (row, n) => row.date.slice(0, 7) !== series[n + 1]?.date.slice(0, 7),
  );
  return (
    <details className="mm">
      <summary>Báo cáo 12 tháng · Số dư cuối tháng</summary>
      <p>
        Tháng này tính đến hôm nay. Chênh lệch bao gồm cả biến động tiền gốc.
      </p>
      {months
        .map((row, n) => (
          <div key={row.date} className="pair">
            <span>
              {formatDate(row.date)}
              <br />
              {row.activeCount} sổ
            </span>
            <span>
              <b>{money(row.value)}</b>
              <br />
              {n > 0 && money(row.value - months[n - 1].value)}
            </span>
          </div>
        ))
        .reverse()}
    </details>
  );
}
