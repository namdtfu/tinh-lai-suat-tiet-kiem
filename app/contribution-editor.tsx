import { useState } from "react";
import type { ContributionPlan, FinancialGoal } from "@/lib/planning";
import {
  addMonthsClamped,
  formatAmountInput,
  formatCurrency as money,
  formatDate,
  getTodayIso,
  parseAmount,
  type SavingsItem,
} from "@/lib/savings";
import { projectContributions } from "@/lib/outlook";

export default function ContributionEditor({
  goal,
  deposits,
  save,
}: {
  goal: FinancialGoal;
  deposits: SavingsItem[];
  save: (plan?: ContributionPlan) => boolean;
}) {
  const today = getTodayIso();
  const deadline = goal.deadline!;
  const saved = goal.contributionPlan;
  const [amount, setAmount] = useState(
    saved ? formatAmountInput(saved.monthly) : "",
  );
  const [rate, setRate] = useState(String(saved?.annual ?? 6));
  const [firstMonth, setMonth] = useState(
    saved?.firstMonth ?? addMonthsClamped(today, 1).slice(0, 7),
  );
  const monthly = parseAmount(amount);
  const annual = Number(rate);
  const valid =
    deadline >= today &&
    deadline <= addMonthsClamped(today, 1200) &&
    firstMonth &&
    firstMonth <= deadline.slice(0, 7) &&
    Number.isSafeInteger(monthly) &&
    monthly > 0 &&
    rate !== "" &&
    annual >= 0 &&
    annual <= 100;
  const plan = { monthly, annual, firstMonth };
  const projection = valid
    ? projectContributions(today, deadline, deposits, goal.manualAmount, plan)
    : null;
  const gap = projection ? projection.value - goal.targetAmount : 0;
  return (
    <details className="mm">
      <summary>
        {saved
          ? money(saved.monthly) +
            "/tháng · Tái đầu tư " +
            saved.annual.toLocaleString("vi-VN") +
            "%/năm"
          : "Lập kế hoạch góp và tái đầu tư"}
      </summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (projection?.count) save(plan);
        }}
      >
        <div className="fields">
          <label>
            Góp mỗi tháng (₫)
            <input
              required
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(formatAmountInput(e.target.value))}
            />
          </label>
          <label>
            Tháng góp đầu tiên
            <input
              required
              type="month"
              value={firstMonth}
              onChange={(e) => setMonth(e.target.value)}
            />
          </label>
          <label>
            Lãi tái đầu tư (%/năm)
            <input
              required
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
        </div>
        {projection?.count ? (
          <>
            <p>
              Dự kiến ngày {formatDate(deadline)}{" "}
              <b>{money(projection.value)}</b>
            </p>
            <p>
              {projection.count} lần góp còn lại ·{" "}
              {money(projection.count * monthly)}
              <br />
              Lãi phát sinh thêm · {money(projection.interest)}
              <br />
              {gap >= 0 ? "Vượt mục tiêu" : "Còn thiếu"} ·{" "}
              {money(Math.abs(gap))}
            </p>
          </>
        ) : (
          <p>
            Nhập mức góp và chọn tháng có ngày cuối tháng trước hoặc đúng hạn
            mục tiêu.
          </p>
        )}
        <small>
          Góp cuối tháng. Giữ nguyên kỳ hạn hiện tại, sau đó tái gửi toàn bộ gốc
          và lãi mỗi 5 tháng. Khấu trừ giả định 5% tiền lãi. Lãi tính đến ngày
          mục tiêu, kể cả phần chưa đáo hạn. Kế hoạch chỉ dự báo, không tự
          chuyển tiền.
        </small>
        <div className="fields">
          <button type="submit" disabled={!projection?.count}>
            Lưu kế hoạch
          </button>
          {saved && (
            <button
              type="button"
              onClick={() => {
                if (confirm("Bỏ kế hoạch góp và giữ nguyên mục tiêu?")) save();
              }}
            >
              Bỏ kế hoạch
            </button>
          )}
        </div>
      </form>
    </details>
  );
}
