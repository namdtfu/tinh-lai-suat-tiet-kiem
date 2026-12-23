import { useId, useRef } from "react";
import {
  formatCurrency,
  formatDate,
  formatRate,
  type SavingsItem,
} from "@/lib/savings";
import type { GoalSavingsSource } from "@/lib/planning";
import styles from "./financial-goals.module.css";

function Amounts({ principal, value }: { principal: number; value: number }) {
  return (
    <dl className={styles.depositAmounts}>
      <div>
        <dt>Tiền gốc</dt>
        <dd>{formatCurrency(principal)}</dd>
      </div>
      <div>
        <dt>Lãi ròng đã tích lũy</dt>
        <dd>{formatCurrency(value - principal)}</dd>
      </div>
      <div>
        <dt>Giá trị hiện tại</dt>
        <dd>{formatCurrency(value)}</dd>
      </div>
    </dl>
  );
}

export default function GoalDeposits({
  name,
  sources,
  deposits,
  total,
}: {
  name: string;
  sources: GoalSavingsSource[];
  deposits: SavingsItem[];
  total: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const items = new Map(deposits.map((item) => [item.id, item]));
  const rows = sources
    .flatMap((source) => {
      const item = items.get(source.id);
      return item ? [{ item, value: source.currentValueVnd }] : [];
    })
    .sort((a, b) =>
      (a.item.maturityDate || "9999").localeCompare(
        b.item.maturityDate || "9999",
      ),
    );
  const principal = rows.reduce((sum, row) => sum + row.item.amount, 0);
  return (
    <>
      <button
        type="button"
        className={styles.openDeposits}
        aria-label={`Xem chi tiết khoản gửi của ${name}`}
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          dialog.current?.scrollTo(0, 0);
        }}
      >
        Xem chi tiết khoản gửi <span aria-hidden="true">›</span>
      </button>
      <dialog
        ref={dialog}
        className={styles.depositDialog}
        aria-labelledby={title}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <div className={styles.depositHeading}>
            <div>
              <small>{rows.length} khoản gửi liên kết</small>
              <h3 id={title}>{name}</h3>
            </div>
            <button
              type="button"
              aria-label="Đóng chi tiết khoản gửi"
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </div>
          <div className={styles.depositBody}>
            <div className={styles.depositTotals}>
              <Amounts principal={principal} value={total} />
            </div>
            {rows.length === 0 && (
              <p>Chưa có sổ liên kết. Chọn Sửa trên mục tiêu để thêm sổ.</p>
            )}
            {rows.map(({ item, value }, index) => (
              <section key={item.id} className={styles.depositEntry}>
                <h4>
                  {index + 1}. {item.name}
                </h4>
                <small>
                  {[
                    item.bankName,
                    item.termType === "open-ended"
                      ? "Không kỳ hạn"
                      : item.term + " tháng",
                    formatRate(item.interestRate) + "%/năm",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                <small>
                  Gửi {formatDate(item.startDate)}
                  {item.termType !== "open-ended" &&
                    " · Đáo hạn " + formatDate(item.maturityDate)}
                </small>
                <Amounts principal={item.amount} value={value} />
              </section>
            ))}
            {rows.length > 0 && (
              <small>
                Lãi ròng tính đến hôm nay hoặc ngày đáo hạn nếu đã qua hạn. Tổng
                được làm tròn sau khi cộng các sổ.
              </small>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
