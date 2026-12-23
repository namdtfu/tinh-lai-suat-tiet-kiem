"use client";

import { useMemo, useState } from "react";
import {
  calculateAccruedInterest,
  calculateInterestToday,
  formatCurrency,
  formatDate,
  formatRate,
  getTermProgress,
  sortSavingsNewestFirst,
  signedDaysBetween,
  type SavingsCycle,
  type SavingsItem,
} from "@/lib/savings";
import type { SavingsFormMode } from "./deposit-form";

export default function SavingsList({
  collapsedRates,
  expandedHistoryId,
  onAdd,
  onDelete,
  onFinalizeItemName,
  onOpenSettlement,
  onPrepareItem,
  onToggleGroup,
  onToggleHistory,
  onUpdateItemName,
  savings,
  today,
}: {
  collapsedRates: Set<number>;
  expandedHistoryId: number | null;
  onAdd: () => void;
  onDelete: (id: number) => void;
  onFinalizeItemName: (id: number, name: string) => void;
  onOpenSettlement: (item: SavingsItem) => void;
  onPrepareItem: (item: SavingsItem, mode: SavingsFormMode) => void;
  onToggleGroup: (rate: number) => void;
  onToggleHistory: (id: number) => void;
  onUpdateItemName: (id: number, name: string) => void;
  savings: SavingsItem[];
  today: string;
}) {
  const [expandedItemIds, setExpandedItemIds] = useState<Set<number>>(
    () => new Set(),
  );
  const activeSavings = useMemo(
    () => savings.filter((item) => item.status !== "settled"),
    [savings],
  );
  const settledSavingsCount = savings.length - activeSavings.length;
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [selectedRate, setSelectedRate] = useState("");
  const rates = [...new Set(savings.map(item => item.interestRate))].sort((a,b) => b-a);
  const rateFilter = rates.some(rate => String(rate) === selectedRate) ? selectedRate : "";
  const filtering = Boolean(query.trim() || status !== "all" || rateFilter);
  function clearFilters() {
    setQuery("");
    setStatus("all");
    setSelectedRate("");
  }
  const groupedSavings = useMemo(() => {
    const groups = new Map<number, SavingsItem[]>();
    const fold = (value: string) => value.toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[.,\s]/g, "");
    const keyword = fold(query);
    sortSavingsNewestFirst(savings).forEach((item) => {
      const settled = item.status === "settled";
      if (rateFilter && String(item.interestRate) !== rateFilter) return;
      if (status === "settled" && !settled) return;
      if (status === "active" && settled) return;
      if (status === "due" || status === "late") {
        if (settled || item.termType === "open-ended") return;
        const days = signedDaysBetween(today, item.maturityDate);
        if (status === "late" ? days >= 0 : days < 0 || days > 30) return;
      }
      if (keyword && ![item.name, item.bankName ?? "", String(item.amount)]
        .some(value => fold(value).includes(keyword))) return;
      const group = groups.get(item.interestRate) ?? [];
      group.push(item);
      groups.set(item.interestRate, group);
    });
    return [...groups.entries()].sort(([rateA], [rateB]) => rateB - rateA);
  }, [savings, query, status, rateFilter, today]);

  function toggleItemDetails(id: number) {
    setExpandedItemIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
        <section className="list-section" aria-labelledby="list-title">
          <div className="section-heading">
            <div>
              <span className="section-kicker">DANH SÁCH</span>
              <h2 id="list-title">Các khoản gửi của bạn</h2>
            </div>
            <span className="deposit-count">
              {activeSavings.length} đang gửi
              {settledSavingsCount ? ` · ${settledSavingsCount} đã tất toán` : ""}
            </span>
          </div>

          {savings.length === 0 ? (
            <div className="empty-state">
              <span className="empty-icon" aria-hidden="true">₫</span>
              <h3>Chưa có khoản gửi nào</h3>
              <p>Thêm khoản gửi đầu tiên để xem lãi và ngày đáo hạn dự kiến.</p>
              <button
                type="button"
                className="btn-secondary"
                onClick={onAdd}
              >
                Bắt đầu ngay
              </button>
            </div>
          ) : (
            <div className="savings-list">
              <div className="book-tools">
                <label className="book-search">
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
                  <input type="search" aria-label="Tìm khoản gửi" placeholder="Tên, ngân hàng hoặc số tiền" value={query} onChange={e => setQuery(e.target.value)}/>
                </label>
                <select aria-label="Trạng thái khoản gửi" value={status} onChange={e => setStatus(e.target.value)}>
                  <option value="all">Mọi trạng thái</option>
                  <option value="active">Đang gửi</option>
                  <option value="due">Đáo hạn trong 30 ngày</option>
                  <option value="late">Quá hạn</option>
                  <option value="settled">Đã tất toán</option>
                </select>
                <select aria-label="Lọc theo lãi suất" value={rateFilter} onChange={e => setSelectedRate(e.target.value)}>
                  <option value="">Mọi lãi suất</option>
                  {rates.map(rate => <option key={rate} value={rate}>{formatRate(rate)}%/năm</option>)}
                </select>
              </div>
              {filtering && <div className="book-results" role="status">
                {groupedSavings.length ? groupedSavings.reduce((sum, [,items]) => sum + items.length, 0) + " kết quả" : "Không tìm thấy khoản gửi"}
                <button type="button" onClick={clearFilters}>Xóa bộ lọc</button>
              </div>}
              {groupedSavings.map(([rate, items]) => {
                const isCollapsed = !filtering && collapsedRates.has(rate);
                const activeGroupItems = items.filter(
                  (item) => item.status !== "settled",
                );
                const groupPrincipal = activeGroupItems.reduce(
                  (sum, item) => sum + item.amount,
                  0,
                );
                const groupInterest = activeGroupItems.reduce(
                  (sum, item) => sum + item.interestAfterTax,
                  0,
                );
                const groupAccruedInterest = activeGroupItems.reduce(
                  (sum, item) =>
                    sum +
                    calculateAccruedInterest(item, today).interestAfterTax,
                  0,
                );

                return (
                  <article className="savings-group" key={rate}>
                    <div className="group-header">
                      <div className="group-title">
                        <span className="rate-orb" aria-hidden="true">%</span>
                        <div>
                          <h3>Lãi suất {formatRate(rate)}%/năm</h3>
                          <p>
                            {activeGroupItems.length} đang gửi
                            {items.length > activeGroupItems.length
                              ? ` · ${items.length - activeGroupItems.length} đã tất toán`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <div className="group-summary">
                        <div>
                          <span>Lãi ròng tích lũy</span>
                          <strong>
                            +{formatCurrency(groupAccruedInterest)}
                          </strong>
                        </div>
                        <div>
                          <span>Tổng nhận dự kiến</span>
                          <strong>
                            {formatCurrency(groupPrincipal + groupInterest)}
                          </strong>
                        </div>
                        <button
                          type="button"
                          className="btn-toggle" hidden={filtering}
                          onClick={() => onToggleGroup(rate)}
                          aria-expanded={!isCollapsed}
                          aria-label={
                            isCollapsed ? "Mở nhóm khoản gửi" : "Thu gọn nhóm"
                          }
                        >
                          {isCollapsed ? "+" : "−"}
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="group-items">
                        {items.map((item) => {
                          const history = item.history ?? [];
                          const cycles: SavingsCycle[] = [...history, item];
                          const isSettled = item.status === "settled";
                          const isOpenEnded =
                            item.termType === "open-ended";
                          const isHistoryExpanded =
                            expandedHistoryId === item.id;
                          const isItemExpanded = expandedItemIds.has(item.id);
                          const progress = isOpenEnded
                            ? null
                            : getTermProgress(
                                item.startDate,
                                item.maturityDate,
                              );
                          const valuationDate =
                            isSettled && item.settledAt
                              ? item.settledAt
                              : today;
                          const accruedInterest = calculateAccruedInterest(
                            item,
                            valuationDate,
                          );
                          const compactNetInterest = isSettled
                            ? Math.max(
                                0,
                                (item.actualSettlementAmount ??
                                  item.totalAmount) - item.amount,
                              )
                            : accruedInterest.interestAfterTax;
                          const todayInterest = calculateInterestToday(
                            item,
                            today,
                          );

                          return (
                          <div className={`savings-item ${isItemExpanded ? "expanded" : "collapsed"}`} key={item.id}>
                            <div
                              className="savings-item-header savings-item-disclosure-header"
                              onClick={(event) => {
                                const target = event.target as HTMLElement;
                                if (target.closest("button")) return;
                                if (!isItemExpanded) {
                                  toggleItemDetails(item.id);
                                  return;
                                }
                                if (target.closest("input, label")) return;
                                toggleItemDetails(item.id);
                              }}
                            >
                              <button
                                type="button"
                                className="item-disclosure-toggle"
                                onClick={() => toggleItemDetails(item.id)}
                                aria-expanded={isItemExpanded}
                                aria-controls={`savings-item-details-${item.id}`}
                                aria-label={
                                  isItemExpanded
                                    ? `Thu gọn khoản gửi ${item.name}`
                                    : `Mở khoản gửi ${item.name}`
                                }
                              >
                                {isItemExpanded ? "−" : "+"}
                              </button>
                              <div className="item-name-section">
                                {!isItemExpanded && <strong className="deposit-title">{item.name}</strong>}
                                <label htmlFor={`name-${item.id}`}>
                                  Tên khoản gửi
                                </label>
                                <input
                                  id={`name-${item.id}`}
                                  type="text"
                                  className="item-name-input"
                                  value={item.name}
                                  hidden={!isItemExpanded}
                                  readOnly={!isItemExpanded}
                                  onChange={(event) =>
                                    onUpdateItemName(item.id, event.target.value)
                                  }
                                  onBlur={(event) =>
                                    onFinalizeItemName(
                                      item.id,
                                      event.target.value,
                                    )
                                  }
                                />
                                {!isItemExpanded && <small className="term-caption">
                                  {isSettled ? "Đã tất toán" : isOpenEnded ? "Không kỳ hạn" : item.maturityDate <= today ? "Đã đáo hạn" : item.term + " tháng"} · {formatDate(item.startDate)}
                                </small>}
                                <div className="item-status-line">
                                  <span className={isSettled ? "status-badge settled" : !isOpenEnded && item.maturityDate <= today ? "status-badge matured" : "status-badge active"}>
                                    {isSettled
                                      ? isOpenEnded
                                        ? "Đã rút"
                                        : "Đã tất toán"
                                      : isOpenEnded
                                        ? "Không kỳ hạn"
                                        : item.maturityDate <= today
                                        ? "Đã đáo hạn"
                                        : "Đang gửi"}
                                  </span>
                                  <small className="item-start-date">
                                    Bắt đầu {formatDate(item.startDate)}
                                  </small>
                                  {item.owner && <small>{item.owner}</small>} {item.bankName && <small>{item.bankName}</small>}
                                </div>
                              </div>
                              <div className="item-compact-metric item-compact-date">
                                <span>{isSettled ? "Tất toán" : isOpenEnded ? "Ngày gửi" : "Đáo hạn"}</span>
                                <strong>{isSettled ? (item.settledAt ? formatDate(item.settledAt) : "Đã tất toán") : isOpenEnded ? formatDate(item.startDate) : formatDate(item.maturityDate)}</strong>
                              </div>
                              <div className="item-amount">
                                <span>Vốn gửi</span>
                                <strong>{formatCurrency(item.amount)}</strong>
                              </div>
                              <div className="item-compact-metric item-compact-profit">
                                <span>Lãi ròng đến hôm nay</span>
                                <strong>+{formatCurrency(compactNetInterest)}</strong>
                              </div>
                              <div className="item-actions">
                                {!isSettled && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn-settle"
                                      onClick={() => onOpenSettlement(item)}
                                    >
                                      {isOpenEnded ? "↓ Rút tiền" : "✓ Tất toán"}
                                    </button>
                                    {!isOpenEnded && (
                                    <button
                                      type="button"
                                      className="btn-reinvest"
                                      onClick={() => onPrepareItem(item, "reinvest")}
                                    >
                                      ↻ Tái đầu tư
                                    </button>
                                    )}
                                    <button
                                      type="button"
                                      className="btn-edit"
                                      onClick={() => onPrepareItem(item, "edit")}
                                    >
                                      Sửa
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  className="btn-delete"
                                  onClick={() => onDelete(item.id)}
                                >
                                  Xóa
                                </button>
                              </div>
                            </div>
                            <div
                              id={`savings-item-details-${item.id}`}
                              className="savings-item-body"
                              hidden={!isItemExpanded}
                            >
                            {isSettled ? (
                              <div className="settled-result-strip">
                                <div>
                                  <span>
                                    {isOpenEnded
                                      ? "THỰC NHẬN KHI RÚT"
                                      : "THỰC NHẬN KHI TẤT TOÁN"}
                                  </span>
                                  <strong>{formatCurrency(item.actualSettlementAmount ?? item.totalAmount)}</strong>
                                  <small>
                                    {item.settledAt ? `Ngày ${formatDate(item.settledAt)}` : "Đã ghi nhận tất toán"}
                                  </small>
                                </div>
                                <div>
                                  <span>Lãi ròng thực nhận</span>
                                  <strong>
                                    +{formatCurrency(Math.max(0, (item.actualSettlementAmount ?? item.totalAmount) - item.amount))}
                                  </strong>
                                </div>
                              </div>
                            ) : (
                            <div className="accrued-interest-strip">
                              <div className="accrued-interest-main">
                                <span>
                                  {isOpenEnded
                                    ? "LÃI RÒNG KHÔNG KỲ HẠN ĐẾN HÔM NAY"
                                    : "LÃI RÒNG KỲ HIỆN TẠI ĐẾN HÔM NAY"}
                                </span>
                                <strong>
                                  +
                                  {formatCurrency(
                                    accruedInterest.interestAfterTax,
                                  )}
                                </strong>
                                <small>
                                  Sau {accruedInterest.elapsedDays} ngày sinh lãi
                                </small>
                              </div>
                              <div className="accrued-interest-breakdown">
                                <span className="today-item-interest">
                                  <small>Lãi ròng hôm nay</small>
                                  <strong>
                                    +{formatCurrency(
                                      todayInterest.interestAfterTax,
                                    )}
                                  </strong>
                                </span>
                                <span>
                                  <small>Lãi trước khấu trừ</small>
                                  <strong>
                                    {formatCurrency(accruedInterest.interest)}
                                  </strong>
                                </span>
                                <span>
                                  <small>Khấu trừ 5%</small>
                                  <strong className="accrued-tax">
                                    −{formatCurrency(accruedInterest.tax)}
                                  </strong>
                                </span>
                                <span>
                                  <small>Giá trị đến hôm nay</small>
                                  <strong>
                                    {formatCurrency(accruedInterest.totalAmount)}
                                  </strong>
                                </span>
                              </div>
                            </div>
                            )}
                            <div className="savings-details">
                              <div className="detail-item">
                                <span>Kỳ hạn</span>
                                <strong>
                                  {isOpenEnded
                                    ? "Không kỳ hạn"
                                    : `${item.term} tháng`}
                                </strong>
                              </div>
                              <div className="detail-item">
                                <span>Ngày gửi</span>
                                <strong>{formatDate(item.startDate)}</strong>
                              </div>
                              <div className="detail-item">
                                <span>
                                  {isOpenEnded ? "Thời điểm rút" : "Ngày đáo hạn"}
                                </span>
                                <strong>
                                  {isOpenEnded
                                    ? "Bất cứ lúc nào"
                                    : formatDate(item.maturityDate)}
                                </strong>
                              </div>
                              <div className="detail-item">
                                <span>Lãi trước khấu trừ</span>
                                <strong>
                                  {formatCurrency(
                                    isOpenEnded
                                      ? accruedInterest.interest
                                      : item.interest,
                                  )}
                                </strong>
                              </div>
                              <div className="detail-item tax-detail">
                                <span>Khấu trừ (5%)</span>
                                <strong>
                                  −{formatCurrency(
                                    isOpenEnded ? accruedInterest.tax : item.tax,
                                  )}
                                </strong>
                              </div>
                              <div className="detail-item positive-detail">
                                <span>Lãi ròng</span>
                                <strong>
                                  +{formatCurrency(
                                    isOpenEnded
                                      ? accruedInterest.interestAfterTax
                                      : item.interestAfterTax,
                                  )}
                                </strong>
                              </div>
                              <div className="detail-item highlight-detail">
                                <span>Tổng nhận được</span>
                                <strong>
                                  {formatCurrency(
                                    isOpenEnded
                                      ? accruedInterest.totalAmount
                                      : item.totalAmount,
                                  )}
                                </strong>
                              </div>
                              <div className="detail-item">
                                <span>
                                  {isOpenEnded ? "Cách rút" : "Chỉ thị đáo hạn"}
                                </span>
                                <strong>
                                  {isOpenEnded
                                    ? "Rút bất cứ lúc nào"
                                    : item.maturityInstruction === "return"
                                    ? "Nhận gốc và lãi"
                                    : item.maturityInstruction === "reinvest-all"
                                      ? "Tái đầu tư toàn bộ"
                                      : "Chờ quyết định"}
                                </strong>
                              </div>
                            </div>
                            {!isSettled && progress && <div
                              className={
                                progress.isComplete
                                  ? "term-progress complete"
                                  : "term-progress"
                              }
                            >
                              <div className="term-progress-header">
                                <div>
                                  <span>TIẾN ĐỘ KỲ HIỆN TẠI</span>
                                  <strong>{progress.status}</strong>
                                </div>
                                <strong>
                                  {Math.round(progress.percentage)}%
                                </strong>
                              </div>
                              <div
                                className="progress-track"
                                role="progressbar"
                                aria-label={`Tiến độ kỳ gửi của ${item.name}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(progress.percentage)}
                                aria-valuetext={`${Math.round(progress.percentage)}%, ${progress.status}`}
                              >
                                <span
                                  className="progress-fill"
                                  style={{
                                    width: `${progress.percentage}%`,
                                  }}
                                />
                              </div>
                              <div className="progress-dates">
                                <span>
                                  <small>Bắt đầu</small>
                                  {formatDate(item.startDate)}
                                </span>
                                <span>
                                  {progress.elapsedDays}/{progress.totalDays} ngày
                                </span>
                                <span>
                                  <small>Đáo hạn</small>
                                  {formatDate(item.maturityDate)}
                                </span>
                              </div>
                            </div>}
                            <>
                                <button
                                  type="button"
                                  className="history-toggle"
                                  onClick={() => onToggleHistory(item.id)}
                                  aria-expanded={isHistoryExpanded}
                                >
                                  <span>
                                    <strong>Lịch sử nguồn tiền</strong>
                                    <small>
                                      {isOpenEnded
                                        ? "Theo dõi gốc, lãi và thuế đến ngày rút"
                                        : `${cycles.length} kỳ gửi · Xem gốc, lãi và các lần tái đầu tư`}
                                    </small>
                                  </span>
                                  <span aria-hidden="true">
                                    {isHistoryExpanded ? "−" : "+"}
                                  </span>
                                </button>

                                {isHistoryExpanded && (
                                  <div className="history-panel">
                                    <div className="history-panel-header">
                                      <div>
                                        <span>HÀNH TRÌNH NGUỒN TIỀN</span>
                                        <h4>{item.name}</h4>
                                      </div>
                                      <strong>{cycles.length} kỳ liên tiếp</strong>
                                    </div>

                                    {history.length === 0 && (
                                      <p className="history-origin-note">
                                        {isOpenEnded
                                          ? "Khoản không kỳ hạn này sinh lãi liên tục cho đến ngày bạn rút."
                                          : "Đây là kỳ đầu tiên đang được theo dõi. Mỗi lần tái đầu tư tiếp theo sẽ tự động được nối vào dòng lịch sử này."}
                                      </p>
                                    )}

                                    <div className="history-timeline">
                                      {cycles.map((cycle, cycleIndex) => {
                                        const isCurrentCycle =
                                          cycleIndex === cycles.length - 1;
                                        const isOpenEndedCycle =
                                          cycle.termType === "open-ended";
                                        const cycleValue = isOpenEndedCycle
                                          ? calculateAccruedInterest(
                                              cycle,
                                              valuationDate,
                                            )
                                          : cycle;
                                        const nextCyclePrincipal =
                                          cycle.reinvestedAmount ??
                                          cycleValue.totalAmount;

                                        return (
                                          <div
                                            className="history-cycle"
                                            key={`${item.id}-${cycleIndex}-${cycle.startDate}`}
                                          >
                                            <span className="cycle-marker">
                                              {cycleIndex + 1}
                                            </span>
                                            <div className="cycle-card">
                                              <div className="cycle-card-header">
                                                <div>
                                                  <span>KỲ {cycleIndex + 1}</span>
                                                  <strong>
                                                    {isOpenEndedCycle
                                                      ? `Từ ${formatDate(cycle.startDate)} · Không kỳ hạn`
                                                      : `${formatDate(cycle.startDate)} → ${formatDate(cycle.maturityDate)}`}
                                                  </strong>
                                                </div>
                                                <span
                                                  className={
                                                    isCurrentCycle
                                                      ? "cycle-status current"
                                                      : "cycle-status"
                                                  }
                                                >
                                                  {isCurrentCycle
                                                    ? isOpenEndedCycle
                                                      ? "Đang sinh lãi"
                                                      : "Kỳ hiện tại"
                                                    : "Đã đáo hạn"}
                                                </span>
                                              </div>
                                              <div className="cycle-metrics">
                                                <div>
                                                  <span>Gốc đầu kỳ</span>
                                                  <strong>
                                                    {formatCurrency(cycle.amount)}
                                                  </strong>
                                                </div>
                                                <div>
                                                  <span>Lãi suất</span>
                                                  <strong>
                                                    {formatRate(
                                                      cycle.interestRate,
                                                    )}
                                                    %/năm
                                                  </strong>
                                                </div>
                                                <div>
                                                  <span>Kỳ hạn</span>
                                                  <strong>
                                                    {isOpenEndedCycle
                                                      ? "Không kỳ hạn"
                                                      : `${cycle.term} tháng`}
                                                  </strong>
                                                </div>
                                                <div>
                                                  <span>Lãi trước khấu trừ</span>
                                                  <strong>
                                                    {formatCurrency(
                                                      cycleValue.interest,
                                                    )}
                                                  </strong>
                                                </div>
                                                <div>
                                                  <span>Khấu trừ 5%</span>
                                                  <strong className="cycle-tax">
                                                    −{formatCurrency(cycleValue.tax)}
                                                  </strong>
                                                </div>
                                                <div>
                                                  <span>Lãi ròng</span>
                                                  <strong className="cycle-profit">
                                                    +
                                                    {formatCurrency(
                                                      cycleValue.interestAfterTax,
                                                    )}
                                                  </strong>
                                                </div>
                                                <div className="cycle-total">
                                                  <span>
                                                    {isCurrentCycle
                                                      ? isOpenEndedCycle
                                                        ? "Giá trị đến nay"
                                                        : "Dự kiến cuối kỳ"
                                                      : "Nhận cuối kỳ"}
                                                  </span>
                                                  <strong>
                                                    {formatCurrency(
                                                      cycleValue.totalAmount,
                                                    )}
                                                  </strong>
                                                </div>
                                              </div>
                                            </div>

                                            {!isCurrentCycle && (
                                              <div className="cycle-transition">
                                                <div className="transition-heading">
                                                  <span aria-hidden="true">↓</span>
                                                  <strong>
                                                    Phân bổ sau đáo hạn
                                                  </strong>
                                                </div>
                                                <div className="transition-values">
                                                  <span>
                                                    <small>
                                                      Gốc kỳ {cycleIndex + 2}
                                                    </small>
                                                    <strong>
                                                      {formatCurrency(
                                                        nextCyclePrincipal,
                                                      )}
                                                    </strong>
                                                  </span>
                                                  {(cycle.cashRemainder ?? 0) >
                                                    0 && (
                                                    <span className="transition-wallet">
                                                      <small>Chuyển vào ví</small>
                                                      <strong>
                                                        {formatCurrency(
                                                          cycle.cashRemainder ?? 0,
                                                        )}
                                                      </strong>
                                                    </span>
                                                  )}
                                                  {(cycle.additionalContribution ??
                                                    0) > 0 && (
                                                    <span className="transition-extra">
                                                      <small>Vốn bổ sung</small>
                                                      <strong>
                                                        +
                                                        {formatCurrency(
                                                          cycle.additionalContribution ??
                                                            0,
                                                        )}
                                                      </strong>
                                                    </span>
                                                  )}
                                                </div>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                            </>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

  );
}
