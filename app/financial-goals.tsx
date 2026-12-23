"use client";

import ContributionEditor from "./contribution-editor";
import type { SavingsItem } from "@/lib/savings";
import { Plan } from "./outlook";
import { FormEvent, useState } from "react";
import {
  formatAmountInput,
  formatCurrency,
  formatDate,
  parseAmount,
} from "@/lib/savings";
import {
  allocateSources,
  ownerOfGoal,
  linkConflict,
  calculateFinancialGoalProgress,
  goalInVnd,
  goalSearchKey,
  matchesGoalSource,
  selectGoalSources,
  ExchangeRateSettings,
  FinancialGoal,
  FinancialGoalType,
  GoalSavingsSource,
} from "@/lib/planning";
import styles from "./financial-goals.module.css";

type FinancialGoalsProps = {
  scope: string;
  deposits: SavingsItem[];
  exchangeSettings: ExchangeRateSettings;
  goals: FinancialGoal[];
  onChange: (goals: FinancialGoal[]) => boolean;
  savingsSources: GoalSavingsSource[];
};

const goalTypeOptions: Array<{
  icon: string;
  label: string;
  value: FinancialGoalType;
}> = [
  { icon: "☂", label: "Quỹ khẩn cấp", value: "emergency" },
  { icon: "⌂", label: "Mua nhà", value: "home" },
  { icon: "✈", label: "Du lịch", value: "travel" },
  { icon: "◇", label: "Học phí", value: "education" },
  { icon: "◎", label: "Mục tiêu khác", value: "custom" },
];

function createId() {
  return `goal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function FinancialGoals({
  scope,
  deposits,
  exchangeSettings,
  goals,
  onChange,
  savingsSources,
}: FinancialGoalsProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<FinancialGoalType>("emergency");
  const [targetAmount, setTargetAmount] = useState("");
  const [deadline, setDeadline] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [linkedSavingsIds, setLinkedSavingsIds] = useState<number[]>([]);

  const [query, setQuery] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const [exactName, setExactName] = useState("");
  const [autoOwner, setOwner] = useState("");
  const [excluded, setExcluded] = useState<number[]>([]);
  const [manualOwner, setManualOwner] = useState("");
  const assigned = allocateSources(goals, savingsSources);
  const shown = goals.filter(
    (g) => !scope || ownerOfGoal(g, savingsSources) === scope,
  );
  const ownerNames = Array.from(
    new Set(
      [
        ...savingsSources.map((i) => i.owner),
        autoOwner,
        manualOwner,
        scope,
      ].filter((v): v is string => !!v && v !== ":none:"),
    ),
  );
  const taken = (o: string) =>
    goals.find((g) => g.id !== editingId && g.autoOwner === o);
  const locked = (id: number) => {
    const goal = assigned.get(id);
    return goal && goal.id !== editingId ? goal : undefined;
  };
  const formOwner = autoOwner || manualOwner;
  const pool = savingsSources.filter(
    (i) => !formOwner || (i.owner || ":none:") === formOwner,
  );
  const available = pool.filter((i) => !locked(i.id));
  const chosen = available.filter((i) =>
    autoOwner ? !excluded.includes(i.id) : linkedSavingsIds.includes(i.id),
  );
  const selected = new Set(chosen.map((i) => i.id));
  const total = chosen.reduce((sum, item) => sum + item.currentValueVnd, 0);
  const groups = new Map<string, { name: string; count: number }>();
  for (const item of available) {
    const key = goalSearchKey(item.name);
    const group = groups.get(key) ?? { name: item.name, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  const repeated = [...groups.entries()].filter(
    ([key, group]) => key && group.count > 1,
  );
  const visible = available.filter(
    (item) =>
      (!onlySelected || selected.has(item.id)) &&
      (exactName
        ? goalSearchKey(item.name) === exactName
        : matchesGoalSource(item, query)),
  );
  const allChecked =
    visible.length > 0 && visible.every((item) => selected.has(item.id));

  function clearSearch() {
    setOnlySelected(false);
    setQuery("");
    setExactName("");
  }

  const goalProgress = shown.map((goal) => {
    const sources = savingsSources.filter(
      (i) => assigned.get(i.id)?.id === goal.id,
    );
    return {
      goal: goalInVnd(goal, exchangeSettings),
      sources,
      progress: calculateFinancialGoalProgress(goal, sources, exchangeSettings),
    };
  });
  const completedCount = goalProgress.filter(
    (row) => row.progress.percentage >= 100,
  ).length;
  const linkedSourceCount = goalProgress.reduce(
    (n, row) => n + row.sources.length,
    0,
  );
  function updateSelection(ids: number[], include: boolean) {
    if (autoOwner)
      setExcluded((current) => selectGoalSources(current, ids, !include));
    else
      setLinkedSavingsIds((current) =>
        selectGoalSources(current, ids, include),
      );
  }

  function resetForm() {
    clearSearch();
    setEditingId("");
    setOwner("");
    setExcluded([]);
    setManualOwner(scope);
    setName("");
    setType("emergency");
    setTargetAmount("");
    setDeadline("");
    setManualAmount("");
    setLinkedSavingsIds([]);
  }

  function openNewGoal() {
    resetForm();
    setModalOpen(true);
  }

  function editGoal(goal: FinancialGoal) {
    clearSearch();
    setEditingId(goal.id);
    setOwner(goal.autoOwner || "");
    setName(goal.name);
    setType(goal.type);
    setTargetAmount(formatAmountInput(goal.targetAmount));
    setDeadline(goal.deadline ?? "");
    setManualAmount(
      goal.manualAmount ? formatAmountInput(goal.manualAmount) : "",
    );
    setExcluded(goal.excludedSavingsIds || []);
    setManualOwner(ownerOfGoal(goal, savingsSources) || "");
    setLinkedSavingsIds(goal.linkedSavingsIds);
    setModalOpen(true);
  }

  function submitGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedTarget = parseAmount(targetAmount);
    if (!name.trim() || !parsedTarget) return;
    const existing = goals.find((goal) => goal.id === editingId);
    const nextGoal: FinancialGoal = {
      ...(existing?.contributionPlan
        ? { contributionPlan: existing.contributionPlan }
        : {}),
      id: existing?.id ?? createId(),
      name: name.trim().slice(0, 120),
      type,
      targetAmount: parsedTarget,
      currency: "VND",
      ...(deadline ? { deadline } : {}),
      linkedAccountIds: existing?.linkedAccountIds ?? [],
      ...(autoOwner
        ? {
            autoOwner,
            excludedSavingsIds: [
              ...new Set([
                ...excluded,
                ...pool.filter((i) => locked(i.id)).map((i) => i.id),
              ]),
            ],
          }
        : manualOwner
          ? { goalOwner: manualOwner }
          : {}),
      linkedSavingsIds: autoOwner
        ? []
        : linkedSavingsIds.filter(
            (id) =>
              !savingsSources.some((i) => i.id === id) ||
              pool.some((i) => i.id === id),
          ),
      manualAmount: parseAmount(manualAmount),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    if (linkConflict(nextGoal, goals, savingsSources)) {
      window.alert(
        "Sổ hoặc quy tắc tự động đã thuộc mục tiêu khác. Hãy bỏ liên kết ở mục tiêu cũ trước.",
      );
      return;
    }
    const saved = onChange(
      existing
        ? goals.map((goal) => (goal.id === existing.id ? nextGoal : goal))
        : [nextGoal, ...goals],
    );
    if (!saved) return;
    setModalOpen(false);
    resetForm();
  }

  function removeGoal(goal: FinancialGoal) {
    if (!window.confirm(`Xóa mục tiêu “${goal.name}”?`)) return;
    onChange(goals.filter((item) => item.id !== goal.id));
  }

  function toggleSavings(id: number) {
    if (!locked(id)) updateSelection([id], !selected.has(id));
  }

  return (
    <section className={styles.shell} aria-label="Mục tiêu tài chính">
      <div className={styles.hero}>
        <div>
          <span className={styles.kicker}>BẢN ĐỒ MỤC TIÊU</span>
          <h2>Biến từng khoản tiền thành một kế hoạch cụ thể</h2>
          <p>
            Mỗi sổ chỉ tính vào một mục tiêu. Để chuyển sổ, hãy bỏ chọn và lưu ở
            mục tiêu cũ trước.
          </p>
        </div>
        <button type="button" onClick={openNewGoal}>
          ＋ Thêm mục tiêu
        </button>
      </div>

      <div className={styles.summary}>
        <article>
          <span>Mục tiêu đang theo dõi</span>
          <strong>{shown.length}</strong>
        </article>
        <article>
          <span>Đã hoàn thành</span>
          <strong>{completedCount}</strong>
        </article>
        <article>
          <span>Khoản gửi đã liên kết</span>
          <strong>{linkedSourceCount}</strong>
        </article>
      </div>

      {goalProgress.length ? (
        <div className={styles.grid}>
          {goalProgress.map(({ goal, progress, sources }) => {
            const meta =
              goalTypeOptions.find((item) => item.value === goal.type) ??
              goalTypeOptions[4];
            const sourceCount = sources.length;
            return (
              <article className={styles.goalCard} key={goal.id}>
                <div className={styles.cardHeading}>
                  <span className={styles.goalIcon} aria-hidden="true">
                    {meta.icon}
                  </span>
                  <div>
                    <small>{meta.label}</small>
                    <h3>{goal.name}</h3>
                  </div>
                  <div className={styles.cardActions}>
                    <button
                      type="button"
                      onClick={() => editGoal(goal)}
                      aria-label={`Sửa ${goal.name}`}
                    >
                      Sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => removeGoal(goal)}
                      aria-label={`Xóa ${goal.name}`}
                    >
                      ×
                    </button>
                  </div>
                </div>
                <div className={styles.amountRow}>
                  <div>
                    <span>Đã có</span>
                    <strong>{formatCurrency(progress.currentAmount)}</strong>
                  </div>
                  <div>
                    <span>Mục tiêu</span>
                    <strong>{formatCurrency(goal.targetAmount)}</strong>
                  </div>
                </div>
                <div className={styles.progressHeader}>
                  <span>{Math.round(progress.percentage)}% hoàn thành</span>
                  <span>Còn {formatCurrency(progress.remaining)}</span>
                </div>
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-label={`Tiến độ ${goal.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress.percentage)}
                >
                  <span style={{ width: `${progress.percentage}%` }} />
                </div>
                <div className={styles.sourceBreakdown}>
                  <span>
                    Khoản gửi <b>{formatCurrency(progress.savingsValue)}</b>
                  </span>
                  {progress.manualAmount > 0 && (
                    <span>
                      Tiết kiệm nhập thêm{" "}
                      <b>{formatCurrency(progress.manualAmount)}</b>
                    </span>
                  )}
                </div>
                <footer>
                  <span>
                    {sourceCount
                      ? `${sourceCount} khoản gửi liên kết`
                      : "Chưa chọn khoản gửi"}
                  </span>
                  <span>
                    {goal.deadline
                      ? `Hạn ${new Intl.DateTimeFormat("vi-VN").format(new Date(`${goal.deadline}T00:00:00`))}`
                      : "Không đặt thời hạn"}
                  </span>
                </footer>
                {goal.autoOwner && <small>Tự động · {goal.autoOwner}</small>}
                {!goal.contributionPlan && (
                  <Plan
                    capital={progress.currentAmount}
                    target={goal.targetAmount}
                    deadline={goal.deadline}
                  />
                )}
                {goal.deadline && (
                  <ContributionEditor
                    key={JSON.stringify([goal.id, goal.contributionPlan])}
                    goal={goal}
                    deposits={deposits.filter(
                      (i) =>
                        i.status !== "settled" &&
                        assigned.get(i.id)?.id === goal.id,
                    )}
                    save={(contributionPlan) =>
                      onChange(
                        goals.map((g) =>
                          g.id === goal.id ? { ...g, contributionPlan } : g,
                        ),
                      )
                    }
                  />
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className={styles.empty}>
          <span aria-hidden="true">◎</span>
          <h3>Bắt đầu với quỹ khẩn cấp</h3>
          <p>
            Hoặc tạo kế hoạch mua nhà, du lịch, học phí và bất kỳ mục tiêu nào
            của bạn.
          </p>
          <button type="button" onClick={openNewGoal}>
            Tạo mục tiêu đầu tiên
          </button>
        </div>
      )}

      {modalOpen && (
        <div
          className={styles.backdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target) setModalOpen(false);
          }}
        >
          <form
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="financial-goal-title"
            onSubmit={submitGoal}
            onKeyDown={(e) => {
              if (e.key === "Escape") setModalOpen(false);
            }}
          >
            <div className={styles.modalHeading}>
              <div>
                <span>{editingId ? "CHỈNH SỬA" : "MỤC TIÊU MỚI"}</span>
                <h3 id="financial-goal-title">
                  {editingId
                    ? "Cập nhật kế hoạch"
                    : "Bạn đang hướng tới điều gì?"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Đóng"
              >
                ×
              </button>
            </div>
            <div className={styles.formGrid}>
              <label className={styles.wide}>
                Tên mục tiêu
                <input
                  autoFocus
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ví dụ: Quỹ khẩn cấp 6 tháng"
                />
              </label>
              <label className={styles.wide}>
                Loại mục tiêu
                <select
                  value={type}
                  onChange={(event) =>
                    setType(event.target.value as FinancialGoalType)
                  }
                >
                  {goalTypeOptions.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.icon} {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Số tiền mục tiêu (VND)
                <input
                  required
                  inputMode="numeric"
                  value={targetAmount}
                  onChange={(event) =>
                    setTargetAmount(formatAmountInput(event.target.value))
                  }
                  placeholder="100.000.000"
                />
              </label>
              <label>
                Thời hạn (không bắt buộc)
                <input
                  type="date"
                  value={deadline}
                  onChange={(event) => setDeadline(event.target.value)}
                />
              </label>
              <label className={styles.wide}>
                Tiết kiệm ngoài các khoản gửi đã chọn (VND, không bắt buộc)
                <input
                  inputMode="numeric"
                  value={manualAmount}
                  onChange={(event) =>
                    setManualAmount(formatAmountInput(event.target.value))
                  }
                  placeholder="0"
                />
              </label>
            </div>
            <div className="mm">
              <label>
                Chủ sở hữu mục tiêu
                <select
                  disabled={!!scope}
                  value={formOwner}
                  onChange={(e) => {
                    setManualOwner(e.target.value);
                    setOwner("");
                    setExcluded([]);
                    setLinkedSavingsIds([]);
                    clearSearch();
                  }}
                >
                  <option value="">Tất cả chủ sở hữu</option>
                  {ownerNames.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                  <option value=":none:">Chưa phân loại</option>
                </select>
              </label>
              {formOwner &&
                formOwner !== ":none:" &&
                (taken(formOwner) ? (
                  <p>
                    Liên kết tự động đang dùng cho “{taken(formOwner)?.name}”.
                  </p>
                ) : (
                  <button
                    type="button"
                    aria-pressed={!!autoOwner}
                    onClick={() => {
                      if (autoOwner) {
                        setLinkedSavingsIds([...selected]);
                        setOwner("");
                        setManualOwner(formOwner);
                      } else {
                        setOwner(formOwner);
                        setExcluded([]);
                      }
                      clearSearch();
                    }}
                  >
                    {autoOwner
                      ? "✓ Tự động liên kết sổ mới"
                      : "Bật tự động liên kết sổ mới"}
                  </button>
                ))}
              {autoOwner && (
                <p>
                  Sổ mới của {autoOwner} tự động được chọn. Bỏ dấu chọn để dành
                  riêng một sổ cho mục tiêu khác.
                </p>
              )}
              {pool.length > available.length && (
                <details>
                  <summary>
                    {pool.length - available.length} sổ đã dùng ở mục tiêu khác
                  </summary>
                  {pool
                    .filter((i) => locked(i.id))
                    .map((i) => (
                      <p key={i.id}>
                        {i.name} · {i.startDate && formatDate(i.startDate)} ·{" "}
                        {formatCurrency(i.amount || 0)} → {locked(i.id)?.name}
                      </p>
                    ))}
                </details>
              )}
            </div>
            <div className={styles.sourcePicker}>
              <div>
                <span>Khoản gửi</span>
                <small>Giá trị gồm lãi tích lũy</small>
              </div>
              {available.length > 0 && (
                <>
                  <input
                    type="search"
                    className={styles.search}
                    aria-label="Tìm khoản gửi cho mục tiêu"
                    placeholder="Tìm tên, ngân hàng hoặc tiền gốc"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setExactName("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.preventDefault();
                    }}
                  />
                  {repeated.length > 0 && (
                    <div
                      className={styles.names}
                      aria-label="Lọc theo tên trùng"
                    >
                      {repeated.map(([key, group]) => (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={exactName === key}
                          onClick={() => {
                            clearSearch();
                            if (exactName !== key) {
                              setExactName(key);
                              setQuery(group.name);
                            }
                          }}
                        >
                          {group.name} ({group.count})
                        </button>
                      ))}
                    </div>
                  )}
                  <div className={styles.bulk}>
                    <button
                      type="button"
                      disabled={!visible.length}
                      onClick={() =>
                        updateSelection(
                          visible.map((item) => item.id),
                          !allChecked,
                        )
                      }
                    >
                      {allChecked ? "Bỏ chọn" : "Chọn tất cả"} ({visible.length}
                      )
                    </button>
                    <button
                      type="button"
                      aria-pressed={onlySelected}
                      onClick={() => {
                        clearSearch();
                        setOnlySelected(!onlySelected);
                      }}
                    >
                      Đã chọn ({chosen.length})
                    </button>
                    {(query || onlySelected) && (
                      <button type="button" onClick={clearSearch}>
                        Xóa lọc
                      </button>
                    )}
                  </div>
                </>
              )}
              <div className={styles.checkGrid}>
                {visible.map((item) => (
                  <label key={item.id}>
                    <input
                      type="checkbox"
                      checked={selected.has(item.id)}
                      onChange={() => toggleSavings(item.id)}
                    />
                    <span>
                      <strong>{item.name}</strong>
                      <small>
                        {[
                          item.bankName,
                          item.startDate && formatDate(item.startDate),
                          item.amount && "Gốc " + formatCurrency(item.amount),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      <b>{formatCurrency(item.currentValueVnd)}</b>
                    </span>
                  </label>
                ))}
                {!visible.length && (
                  <p>
                    {!available.length
                      ? "Chưa có sổ trống trong nhóm này."
                      : "Không có khoản gửi phù hợp."}
                  </p>
                )}
              </div>
            </div>
            <div className={styles.selection} aria-live="polite">
              <span>Đã chọn {chosen.length} khoản gửi</span>
              <strong>{formatCurrency(total)}</strong>
            </div>
            <div className={styles.modalActions}>
              <button type="button" onClick={() => setModalOpen(false)}>
                Hủy
              </button>
              <button type="submit">
                {editingId ? "Lưu thay đổi" : "Tạo mục tiêu"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
