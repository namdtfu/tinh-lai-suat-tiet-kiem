"use client";

import {Monthly,Outlook,Owners,CalendarTools} from "./outlook";
import { acknowledgeGoals, confirmGoalWrite, queueGoals, resumeGoals } from "@/lib/goal-changes";
import Appearance from "./appearance";

import {
  ChangeEvent,
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  normalizeProsperityItem,
  type ProsperityItem,
} from '@/lib/prosperity';

import {
  CloudConflictError,
  CloudSession,
  consumeMagicLinkSession,
  ensureCloudSession,
  isCloudConfigured,
  isNewerCloudUpdate,
  readCloudState,
  restoreCloudSession,
  sendMagicLink,
  signInWithPassword,
  signOutCloud,
  updateCloudPassword,
  writeCloudState,
} from "@/lib/supabase-rest";
import {
  CloudRealtimeStatus,
  subscribeToCloudState,
} from "@/lib/supabase-realtime";
import {
  MAX_BACKUP_SIZE,
  type AppStateCore,
  type AppVersion,
  type AppWorkspace,
  type AuthStatus,
  type BackupStatus,
  type CashLedgerEntry,
  type CloudAppState,
  type CloudConflict,
  type CloudSyncStatus,
  type SafetySnapshot,
  appendSafetySnapshot,
  displayBackupLabel,
  createBackupPayload,
  createCloudAppState,
  createSafetySnapshot,
  getCoreFromCloudState,
  hasMeaningfulAppState,
  isRecord,
  normalizeCashLedgerEntry,
  normalizeGoalSettings,
  normalizeSafetySnapshots,
  normalizeVersionHistory,
  parseBackupPayload,
  parseCloudAppState,
} from "@/lib/app-state";
import FinancialGoals from "./financial-goals";
import ActionCenter from "./savings/action-center";
import DepositForm, {
  type SavingsFormMode,
} from "./savings/deposit-form";
import BackupPanel from "./savings/backup-panel";
import InterestGoalPlanner from "./savings/interest-goal-planner";
import MaturityCashflow from "./savings/maturity-cashflow";
import SavingsList from "./savings/savings-list";
import SavingsOverview from "./savings/savings-overview";
import SettlementModal, {
  type SettlementDraft,
} from "./savings/settlement-modal";
import {
  createDefaultFinanceState,
  FinanceState,
  normalizeFinanceState,
} from "@/lib/finance";
import {
  DEFAULT_EXCHANGE_SETTINGS,
  ExchangeRateSettings,
  FinancialGoal,
  GoalSavingsSource,
  normalizeExchangeSettings,
  normalizeFinancialGoals,
} from "@/lib/planning";
import {
  calculateAccruedInterest,
  calculateCycleValueOnDate,
  calculateInterestGoal,
  calculateInterestToday,
  calculateMonthlyNetRate,
  calculateSavings,
  createEmptySavingsForm,
  formatAmountInput,
  formatCurrency,
  formatRate,
  getTodayIso,
  parseAmount,
  recalculateSavingsItem,
  type SavingsForm,
  type SavingsItem,
  signedDaysBetween,
  toSavingsCycle,
} from "@/lib/savings";

const DEFAULT_INTEREST_RATES = [9, 8.5, 8, 7.5, 7, 6.5, 6];
const SAVINGS_KEY = "savings";
const RATES_KEY = "interestRates";
const CASH_LEDGER_KEY = "cashLedger";
const GOAL_SETTINGS_KEY = "goalSettings";
const FINANCE_KEY = "financeState";
const EXCHANGE_SETTINGS_KEY = "exchangeSettings";
const FINANCIAL_GOALS_KEY = "financialGoals";
const VERSION_HISTORY_KEY = "versionHistory";
const WORKSPACE_KEY = "activeWorkspace";
const PROSPERITY_KEY = 'prosperityItems';
const SAFETY_SNAPSHOTS_KEY = 'moneymindSafetySnapshots';

function readStoredArray<T>(key: string): T[] | null {
  try {
    const value = localStorage.getItem(key);
    if (!value) return null;
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

function readStoredRecord<T>(key: string): T | null {
  try {
    const value = localStorage.getItem(key);
    if (!value) return null;
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function persistSafetySnapshots(snapshots: SafetySnapshot[]) {
  try {
    localStorage.setItem(SAFETY_SNAPSHOTS_KEY, JSON.stringify(snapshots));
    return true;
  } catch {
    return false;
  }
}

function downloadBackupPayload(
  payload: ReturnType<typeof createBackupPayload>,
  filename: string,
) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
}

export default function Home() {
  const [savings, setSavings] = useState<SavingsItem[]>([]);
  const [prosperityItems, setProsperityItems] = useState<ProsperityItem[]>([]);
  const [interestRates, setInterestRates] = useState(DEFAULT_INTEREST_RATES);
  const [cashLedger, setCashLedger] = useState<CashLedgerEntry[]>([]);
  const [finance, setFinance] = useState<FinanceState>(() =>
    createDefaultFinanceState(),
  );
  const [exchangeSettings, setExchangeSettings] =
    useState<ExchangeRateSettings>({ ...DEFAULT_EXCHANGE_SETTINGS });
  const [financialGoals, setFinancialGoals] = useState<FinancialGoal[]>([]);
  const [versionHistory, setVersionHistory] = useState<AppVersion[]>([]);
  const [safetySnapshots, setSafetySnapshots] = useState<SafetySnapshot[]>([]);
  const [view, setView] = useState("Khoản gửi");
  const [activeWorkspace, setActiveWorkspace] =
    useState<AppWorkspace>("savings");
  const [form, setForm] = useState<SavingsForm>(createEmptySavingsForm());
  const [newInterestRate, setNewInterestRate] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [mode, setMode] = useState<SavingsFormMode>("add");
  const [depositFormOpen, setDepositFormOpen] = useState(false);
  const [collapsedRates, setCollapsedRates] = useState<Set<number>>(new Set());
  const [expandedHistoryId, setExpandedHistoryId] = useState<number | null>(
    null,
  );
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [settlementDraft, setSettlementDraft] = useState<SettlementDraft>({
    amount: "",
    date: "",
  });
  const [message, setMessage] = useState("");
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [goalMonthlyInterest, setGoalMonthlyInterest] = useState("");
  const [goalInterestRate, setGoalInterestRate] = useState("");
  const [goalMonthlyContribution, setGoalMonthlyContribution] = useState("");
  const cloudConfigured = isCloudConfigured();
  const [authStatus, setAuthStatus] = useState<AuthStatus>(
    cloudConfigured ? "checking" : "local",
  );
  const [cloudSession, setCloudSession] = useState<CloudSession | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] =
    useState<CloudSyncStatus>("idle");
  const [realtimeStatus, setRealtimeStatus] =
    useState<CloudRealtimeStatus>("disconnected");
  const [cloudError, setCloudError] = useState("");
  const [cloudConflict, setCloudConflict] = useState<CloudConflict | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [cloudActionBusy, setCloudActionBusy] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginMessage, setLoginMessage] = useState("");
  const [loginMessageIsError, setLoginMessageIsError] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [ready, setReady] = useState(false);
  const cloudSessionRef = useRef<CloudSession | null>(null);
  const lastCloudUpdatedAtRef = useRef("");
  const skipNextCloudWriteRef = useRef(false);
  const cloudWritePendingRef = useRef(false);
  const saveGoalsNow = useRef(false);
  const writeQueue = useRef(Promise.resolve());
  const historyInitializedRef = useRef(false);
  const lastCoreSignatureRef = useRef("");

  const currentCore = useMemo<AppStateCore>(
    () => ({
      savings,
      prosperity: prosperityItems,
      interestRates,
      cashLedger,
      finance,
      exchange: exchangeSettings,
      financialGoals,
      goal: {
        monthlyInterest: goalMonthlyInterest,
        interestRate: goalInterestRate,
        monthlyContribution: goalMonthlyContribution,
      },
    }),
    [
      cashLedger,
      exchangeSettings,
      finance,
      financialGoals,
      goalInterestRate,
      goalMonthlyContribution,
      goalMonthlyInterest,
      interestRates,
      prosperityItems,
      savings,
    ],
  );
  const currentCoreRef = useRef(currentCore);

  function captureSafetySnapshot(label: string, data = currentCoreRef.current) {
    if (!hasMeaningfulAppState(data)) return;
    setSafetySnapshots((current) =>
      appendSafetySnapshot(current, createSafetySnapshot(data, label)),
    );
  }

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- localStorage is client-only, so persisted data must be hydrated after mount. */
    const storedSavings = readStoredArray<SavingsItem>(SAVINGS_KEY);
    const storedProsperity = readStoredArray<unknown>(PROSPERITY_KEY);
    const storedRates = readStoredArray<number>(RATES_KEY);
    const storedCashLedger = readStoredArray<CashLedgerEntry>(CASH_LEDGER_KEY);
    const storedGoal = readStoredRecord<CloudAppState["goal"]>(
      GOAL_SETTINGS_KEY,
    );
    const storedFinance = readStoredRecord<FinanceState>(FINANCE_KEY);
    const storedExchange = readStoredRecord<ExchangeRateSettings>(
      EXCHANGE_SETTINGS_KEY,
    );
    const storedFinancialGoals = readStoredArray<FinancialGoal>(
      FINANCIAL_GOALS_KEY,
    );
    const storedVersionHistory = readStoredArray<AppVersion>(
      VERSION_HISTORY_KEY,
    );
    const storedSafetySnapshots = readStoredArray<unknown>(
      SAFETY_SNAPSHOTS_KEY,
    );
    const storedWorkspace = localStorage.getItem(WORKSPACE_KEY);
    const localSavings = storedSavings
      ? storedSavings.map(recalculateSavingsItem)
      : [];
    const localProsperity =
      storedProsperity?.flatMap((item) => {
        const normalized = normalizeProsperityItem(item);
        return normalized ? [normalized] : [];
      }) ?? [];
    const localRates = storedRates
      ? storedRates
          .filter(
            (rate) =>
              Number.isFinite(Number(rate)) &&
              Number(rate) > 0 &&
              Number(rate) <= 100,
          )
          .map(Number)
      : DEFAULT_INTEREST_RATES;
    const localCashLedger =
      storedCashLedger?.flatMap((entry) => {
        const normalizedEntry = normalizeCashLedgerEntry(entry);
        return normalizedEntry ? [normalizedEntry] : [];
      }) ?? [];
    const localGoal = {
      monthlyInterest: storedGoal?.monthlyInterest ?? "",
      interestRate: storedGoal?.interestRate ?? "",
      monthlyContribution: storedGoal?.monthlyContribution ?? "",
    };
    const localFinance = normalizeFinanceState(storedFinance);
    const localExchange = normalizeExchangeSettings(storedExchange);
    const localFinancialGoals = normalizeFinancialGoals(storedFinancialGoals);
    const localVersionHistory = normalizeVersionHistory(storedVersionHistory);
    const localCore: AppStateCore = {
      savings: localSavings,
      prosperity: localProsperity,
      interestRates: localRates,
      cashLedger: localCashLedger,
      finance: localFinance,
      goal: localGoal,
      exchange: localExchange,
      financialGoals: localFinancialGoals,
    };
    let localSafetySnapshots = normalizeSafetySnapshots(storedSafetySnapshots);
    if (hasMeaningfulAppState(localCore)) {
      localSafetySnapshots = appendSafetySnapshot(
        localSafetySnapshots,
        createSafetySnapshot(localCore, 'Trước khi đồng bộ khi mở ứng dụng'),
      );
      persistSafetySnapshots(localSafetySnapshots);
    }

    setSavings(localSavings);
    setProsperityItems(localProsperity);
    setInterestRates(localRates);
    setCashLedger(localCashLedger);
    setFinance(localFinance);
    setExchangeSettings(localExchange);
    setFinancialGoals(localFinancialGoals);
    setVersionHistory(localVersionHistory);
    setSafetySnapshots(localSafetySnapshots);
    setActiveWorkspace(
        storedWorkspace === "goals" ||
        storedWorkspace === "backup"
        ? storedWorkspace
        : "savings",
    );
    setGoalMonthlyInterest(localGoal.monthlyInterest);
    setGoalInterestRate(localGoal.interestRate);
    setGoalMonthlyContribution(localGoal.monthlyContribution);
    setForm(createEmptySavingsForm(getTodayIso()));

    async function initializeCloud() {
      if (!cloudConfigured) {
        setAuthStatus("local");
        setReady(true);
        return;
      }

      let session: CloudSession | null = null;
      try {
        session =
          (await consumeMagicLinkSession()) ?? (await restoreCloudSession());
        if (!session) {
          setAuthStatus("signed-out");
          setReady(true);
          return;
        }

        session = await ensureCloudSession(session);
        setCloudSession(session);
        setAuthStatus("signed-in");
        const remoteRow = await readCloudState<unknown>(session);
        if (remoteRow) {
          const remoteState = parseCloudAppState(remoteRow.data);
          if (!remoteState) {
            throw new Error("Dữ liệu trên tài khoản không đúng định dạng.");
          }
          const remoteCore = getCoreFromCloudState(remoteState);
          const pending = resumeGoals(localStorage, session.user.id, remoteState.financialGoals);
          lastCloudUpdatedAtRef.current = remoteRow.updated_at;
          setCloudReady(true);
          if (
            (pending.status === "saved" || localCore.savings.length > 0) &&
            hasMeaningfulAppState(localCore) &&
            !hasMeaningfulAppState(remoteCore)
          ) {
            setCloudConflict({
              remoteState,
              updatedAt: remoteRow.updated_at,
            });
            setCloudError(
              'Bản đám mây đang trống nên ứng dụng chưa ghi đè dữ liệu trên thiết bị.',
            );
            setCloudSyncStatus('error');
          } else {
            setSavings(remoteState.savings);
            setProsperityItems(remoteState.prosperity);
            setInterestRates(remoteState.interestRates);
            setCashLedger(remoteState.cashLedger);
            setFinance(remoteState.finance);
            setExchangeSettings(remoteState.exchange);
            setFinancialGoals(pending.goals);
            setVersionHistory(remoteState.versionHistory);
            setGoalMonthlyInterest(remoteState.goal.monthlyInterest);
            setGoalInterestRate(remoteState.goal.interestRate);
            setGoalMonthlyContribution(remoteState.goal.monthlyContribution);
            saveGoalsNow.current = pending.status === "retry";
            skipNextCloudWriteRef.current = pending.status === "saved";
            if (pending.status === "conflict") {
              setCloudConflict({remoteState, updatedAt: remoteRow.updated_at});
              setCloudError("Mục tiêu trên thiết bị và trên đám mây khác nhau. Hãy chọn bản muốn giữ.");
              setCloudSyncStatus("error");
            } else {
              setCloudSyncStatus(pending.status === "retry" ? "saving" : "saved");
            }
          }
        } else {
          const hasCustomRates =
            JSON.stringify([...localRates].sort((a, b) => a - b)) !==
            JSON.stringify(
              [...DEFAULT_INTEREST_RATES].sort((a, b) => a - b),
            );
          const hasLocalData = Boolean(
            hasMeaningfulAppState(localCore) ||
              hasCustomRates ||
              localVersionHistory.length
          );
          setMigrationPending(hasLocalData);
          setCloudReady(!hasLocalData);
        }
      } catch (error) {
        const text =
          error instanceof Error
            ? error.message
            : "Không thể kết nối tài khoản lúc này.";
        if (session) {
          setCloudSession(session);
          setAuthStatus("signed-in");
          setCloudError(text);
          setCloudSyncStatus("error");
        } else {
          setAuthStatus("signed-out");
          setLoginMessage(text);
        }
      } finally {
        setReady(true);
      }
    }

    void initializeCloud();
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [cloudConfigured]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(SAVINGS_KEY, JSON.stringify(savings));
  }, [ready, savings]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(PROSPERITY_KEY, JSON.stringify(prosperityItems));
  }, [prosperityItems, ready]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(RATES_KEY, JSON.stringify(interestRates));
  }, [interestRates, ready]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(CASH_LEDGER_KEY, JSON.stringify(cashLedger));
  }, [cashLedger, ready]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(
      GOAL_SETTINGS_KEY,
      JSON.stringify({
        monthlyInterest: goalMonthlyInterest,
        interestRate: goalInterestRate,
        monthlyContribution: goalMonthlyContribution,
      }),
    );
  }, [
    goalInterestRate,
    goalMonthlyContribution,
    goalMonthlyInterest,
    ready,
  ]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(WORKSPACE_KEY, activeWorkspace);
  }, [activeWorkspace, ready]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(FINANCE_KEY, JSON.stringify(finance));
  }, [finance, ready]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(EXCHANGE_SETTINGS_KEY, JSON.stringify(exchangeSettings));
    localStorage.setItem(FINANCIAL_GOALS_KEY, JSON.stringify(financialGoals));
    localStorage.setItem(VERSION_HISTORY_KEY, JSON.stringify(versionHistory));
  }, [
    exchangeSettings,
    financialGoals,
    ready,
    versionHistory,
  ]);

  useEffect(() => {
    if (!ready) return;
    persistSafetySnapshots(safetySnapshots);
  }, [ready, safetySnapshots]);

  useEffect(() => {
    currentCoreRef.current = currentCore;
  }, [currentCore]);

  useEffect(() => {
    if (!ready || !hasMeaningfulAppState(currentCore)) return;
    const latest = safetySnapshots.at(-1);
    if (latest?.createdAt.slice(0, 10) === getTodayIso()) return;
    const timeout = window.setTimeout(() => {
      setSafetySnapshots((current) =>
        appendSafetySnapshot(
          current,
          createSafetySnapshot(currentCore, 'Bản sao tự động hằng ngày'),
        ),
      );
    }, 1_500);
    return () => window.clearTimeout(timeout);
  }, [currentCore, ready, safetySnapshots]);

  useEffect(() => {
    if (!ready) return;
    const signature = JSON.stringify(currentCore);
    if (!historyInitializedRef.current) {
      historyInitializedRef.current = true;
      lastCoreSignatureRef.current = signature;
      if (!versionHistory.length) {
        const now = new Date().toISOString();
        const initialHistoryTimeout = window.setTimeout(() => {
          setVersionHistory([{
            id: `version-${Date.now()}`,
            createdAt: now,
            label: "Bắt đầu lịch sử phiên bản",
            data: currentCore,
          }]);
        }, 0);
        return () => window.clearTimeout(initialHistoryTimeout);
      }
      return;
    }
    if (signature === lastCoreSignatureRef.current) return;

    const timeout = window.setTimeout(() => {
      lastCoreSignatureRef.current = signature;
      setVersionHistory((current) => {
        const latest = current[current.length - 1];
        if (latest && JSON.stringify(latest.data) === signature) return current;
        const workspaceLabel =
          activeWorkspace === "goals"
              ? "Cập nhật mục tiêu"
              : "Cập nhật tiết kiệm";
        return [...current, {
          id: `version-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          createdAt: new Date().toISOString(),
          label: workspaceLabel,
          data: currentCore,
        }].slice(-20);
      });
    }, 1_200);

    return () => window.clearTimeout(timeout);
  }, [activeWorkspace, currentCore, ready, versionHistory.length]);

  useEffect(() => {
    cloudSessionRef.current = cloudSession;
  }, [cloudSession]);

  useEffect(() => {
    if (authStatus !== "signed-in" || !cloudSession) return;

    const refreshDelay = Math.max(
      1_000,
      cloudSession.expiresAt - Date.now() - 55_000,
    );
    const timeout = window.setTimeout(() => {
      void ensureCloudSession(cloudSession)
        .then((activeSession) => {
          if (activeSession !== cloudSession) setCloudSession(activeSession);
        })
        .catch((error: unknown) => {
          setRealtimeStatus("error");
          setCloudError(
            error instanceof Error
              ? error.message
              : "Không thể làm mới phiên đồng bộ realtime.",
          );
        });
    }, refreshDelay);

    return () => window.clearTimeout(timeout);
  }, [authStatus, cloudSession]);

  useEffect(() => {
    if (
      !ready ||
      authStatus !== "signed-in" ||
      !cloudSession ||
      !cloudReady ||
      migrationPending ||
      cloudConflict
    ) {
      return;
    }

    return subscribeToCloudState<unknown>({
      session: cloudSession,
      onStatus: setRealtimeStatus,
      onChange: (remoteRow) => {
        if (
          cloudWritePendingRef.current ||
          !isNewerCloudUpdate(
            lastCloudUpdatedAtRef.current,
            remoteRow.updated_at,
          )
        ) {
          return;
        }

        const remoteState = parseCloudAppState(remoteRow.data);
        if (!remoteState) {
          setCloudError("Dữ liệu realtime không đúng định dạng.");
          setCloudSyncStatus("error");
          return;
        }

        lastCloudUpdatedAtRef.current = remoteRow.updated_at;
        skipNextCloudWriteRef.current = true;
        const remoteCore = getCoreFromCloudState(remoteState);
        const pending = resumeGoals(localStorage, cloudSession.user.id, remoteCore.financialGoals);
        if (pending.status !== "saved") {
          setCloudConflict({ remoteState, updatedAt: remoteRow.updated_at });
          setCloudError("Có mục tiêu chưa đồng bộ trên thiết bị này.");
          setCloudSyncStatus("error");
          return;
        }
        if (hasMeaningfulAppState(currentCoreRef.current)) {
          setSafetySnapshots((current) =>
            appendSafetySnapshot(
              current,
              createSafetySnapshot(
                currentCoreRef.current,
                'Trước khi nhận thay đổi từ thiết bị khác',
              ),
            ),
          );
        }
        if (
          hasMeaningfulAppState(currentCoreRef.current) &&
          !hasMeaningfulAppState(remoteCore)
        ) {
          setCloudConflict({
            remoteState,
            updatedAt: remoteRow.updated_at,
          });
          setCloudError(
            'Một thiết bị khác gửi bản dữ liệu trống. MoneyMind đã giữ nguyên dữ liệu trên thiết bị này để bạn lựa chọn.',
          );
          setCloudSyncStatus('error');
          return;
        }
        lastCoreSignatureRef.current = JSON.stringify(remoteCore);
        setSavings(remoteCore.savings);
        setProsperityItems(remoteCore.prosperity);
        setInterestRates(remoteCore.interestRates);
        setCashLedger(remoteCore.cashLedger);
        setFinance(remoteCore.finance);
        setGoalMonthlyInterest(remoteCore.goal.monthlyInterest);
        setGoalInterestRate(remoteCore.goal.interestRate);
        setGoalMonthlyContribution(remoteCore.goal.monthlyContribution);
        setExchangeSettings(remoteCore.exchange);
        setFinancialGoals(remoteCore.financialGoals);
        setVersionHistory(remoteState.versionHistory);
        setCloudError("");
        setCloudSyncStatus("saved");
      },
    });
  }, [
    authStatus,
    cloudConflict,
    cloudReady,
    cloudSession,
    migrationPending,
    ready,
  ]);

  useEffect(() => {
    if (
      !ready ||
      authStatus !== "signed-in" ||
      !cloudReady ||
      migrationPending ||
      cloudConflict
    ) {
      return;
    }

    if (skipNextCloudWriteRef.current) {
      skipNextCloudWriteRef.current = false;
      cloudWritePendingRef.current = false;
      return;
    }

    let writeStarted = false;
    let superseded = false;
    const sessionAtStart = cloudSessionRef.current;
    if (!sessionAtStart) return;
    cloudWritePendingRef.current = true;
    const timeout = window.setTimeout(() => {
      writeStarted = true;
      saveGoalsNow.current = false;
      const state = createCloudAppState(currentCore, versionHistory);
      setCloudSyncStatus("saving");
      // Wait for the last write's revision before sending a newer snapshot.
      writeQueue.current = writeQueue.current.then(async () => {
        if (superseded || cloudSessionRef.current?.user.id !== sessionAtStart.user.id) return;
        await ensureCloudSession(sessionAtStart)
          .then(async (activeSession) => ({
            activeSession,
            row: await writeCloudState(
              activeSession,
              state,
              lastCloudUpdatedAtRef.current || undefined,
            ),
          }))
          .then(({ activeSession, row }) => {
            if (cloudSessionRef.current?.user.id !== activeSession.user.id) return;
            if (activeSession !== sessionAtStart) setCloudSession(activeSession);
            if (row) lastCloudUpdatedAtRef.current = row.updated_at;
            if (row) confirmGoalWrite(localStorage, activeSession.user.id, state.financialGoals, currentCoreRef.current.financialGoals);
            if (superseded || currentCoreRef.current !== currentCore) return;
            cloudWritePendingRef.current = false;
            setCloudError("");
            setCloudSyncStatus("saved");
          })
          .catch(async (error: unknown) => {
            if (superseded) return;
            cloudWritePendingRef.current = false;
            if (error instanceof CloudConflictError) {
              try {
                const activeSession = await ensureCloudSession(sessionAtStart);
                const remoteRow = await readCloudState<unknown>(activeSession);
                const remoteState = remoteRow
                  ? parseCloudAppState(remoteRow.data)
                  : null;
                if (remoteRow && remoteState) {
                  setCloudConflict({
                    remoteState,
                    updatedAt: remoteRow.updated_at,
                  });
                  setCloudError(
                    "Phát hiện một phiên bản mới hơn từ thiết bị khác.",
                  );
                  setCloudSyncStatus("error");
                  return;
                }
              } catch {
                // Fall through to the regular sync error below.
              }
            }
            setCloudError(
              error instanceof Error
                ? error.message
                : "Không thể đồng bộ dữ liệu.",
            );
            setCloudSyncStatus("error");
          });
      });
    }, saveGoalsNow.current ? 0 : 800);

    return () => {
      superseded = true;
      window.clearTimeout(timeout);
      if (!writeStarted) cloudWritePendingRef.current = false;
    };
  }, [
    authStatus,
    cloudConflict,
    cloudReady,
    currentCore,
    migrationPending,
    ready,
    versionHistory,
  ]);

  const sortedRates = useMemo(
    () => [...interestRates].sort((a, b) => b - a),
    [interestRates],
  );

  const [privacy,setPrivate]=useState(false)
  const scopeKey="mm-owner-"+(cloudSession?.user.id??"device")
  const [scopeState,changeScope]=useState({key:"",value:""})
  const owners=Array.from(new Set([...savings.map(i=>i.owner),...financialGoals.map(g=>g.autoOwner||g.goalOwner)].filter((name):name is string=>!!name&&name!==":none:")))
  const currentScope=scopeState.key===scopeKey?scopeState.value:""
  const owner=currentScope===":none:"||owners.includes(currentScope)?currentScope:""
  function setOwner(value:string){
    changeScope({key:scopeKey,value})
    localStorage.setItem(scopeKey,value)
    setMessage("")
    setExpandedHistoryId(null)
    setCollapsedRates(new Set())
  }
  useEffect(()=>{
    const timer=setTimeout(()=>changeScope({key:scopeKey,value:localStorage.getItem(scopeKey)||""}),0)
    return ()=>clearTimeout(timer)
  },[scopeKey])
  const filtered=useMemo(()=>savings.filter(i=>!owner||(owner===":none:"?!i.owner:i.owner===owner)),[owner,savings])
  const binKey="mm-trash-"+(cloudSession?.user.id??"device")
  type Removed={item:SavingsItem,entries:CashLedgerEntry[],until:number}
  const [trash,setTrash]=useState<{key:string,rows:Removed[]}>({key:"",rows:[]})
  const bin=trash.key===binKey?trash.rows:[]
  function updateBin(rows:Removed[]){
    try{localStorage.setItem(binKey,JSON.stringify(rows));setTrash({key:binKey,rows});return true}
    catch{window.alert("Thiếu dung lượng cho thùng rác.");return false}
  }
  useEffect(()=>{
    if(!ready)return
    function readBin(){
      const all=readStoredArray<Removed>(binKey)||[]
      const rows=all.filter(row=>row?.item&&row.until>Date.now())
      setTrash({key:binKey,rows})
      if(rows.length!==all.length)localStorage.setItem(binKey,JSON.stringify(rows))
    }
    const id=setTimeout(readBin,0)
    const expiry=setInterval(readBin,60000)
    window.addEventListener("storage",readBin)
    return ()=>{clearInterval(expiry);clearTimeout(id);window.removeEventListener("storage",readBin)}
  },[ready,binKey])
  const activeSavings = useMemo(
    () => filtered.filter((item) => item.status !== "settled"),
    [filtered],
  );
  const today = getTodayIso();
  const summary = useMemo(() => {
    const principal = activeSavings.reduce((sum, item) => sum + item.amount, 0);
    const interest = activeSavings.reduce(
      (sum, item) => sum + item.interestAfterTax,
      0,
    );
    const accrued = activeSavings.reduce(
      (totals, item) => {
        const itemAccrued = calculateAccruedInterest(item, today);
        totals.interest += itemAccrued.interest;
        totals.tax += itemAccrued.tax;
        totals.interestAfterTax += itemAccrued.interestAfterTax;
        return totals;
      },
      { interest: 0, tax: 0, interestAfterTax: 0 },
    );
    const todayProfit = activeSavings.reduce(
      (totals, item) => {
        const itemProfit = calculateInterestToday(item, today);
        totals.interest += itemProfit.interest;
        totals.tax += itemProfit.tax;
        totals.interestAfterTax += itemProfit.interestAfterTax;
        return totals;
      },
      { interest: 0, tax: 0, interestAfterTax: 0 },
    );
    return {
      principal,
      interest,
      assets: principal + interest,
      accruedInterest: accrued.interest,
      accruedTax: accrued.tax,
      accruedInterestAfterTax: accrued.interestAfterTax,
      currentAssets: principal + accrued.interestAfterTax,
      todayInterest: todayProfit.interest,
      todayTax: todayProfit.tax,
      todayInterestAfterTax: todayProfit.interestAfterTax,
    };
  }, [activeSavings, today]);

  const monthlyInterestTarget = parseAmount(goalMonthlyInterest);
  const maturityAlerts = useMemo(() => {
    const overdue: SavingsItem[] = [];
    const nextSevenDays: SavingsItem[] = [];
    const nextThirtyDays: SavingsItem[] = [];
    activeSavings.forEach((item) => {
      if (item.termType === "open-ended") return;
      const difference = signedDaysBetween(today, item.maturityDate);
      if (difference < 0) overdue.push(item);
      else if (difference <= 7) nextSevenDays.push(item);
      else if (difference <= 30) nextThirtyDays.push(item);
    });
    return { nextSevenDays, nextThirtyDays, overdue };
  }, [activeSavings, today]);
  const reminderCount =
    maturityAlerts.overdue.length +
    maturityAlerts.nextSevenDays.length;
  const currentPortfolio = useMemo(() => {
    return activeSavings.reduce(
      (sum, item) => sum + calculateCycleValueOnDate(item, today),
      0,
    );
  }, [activeSavings, today]);
  const goalSavingsSources = useMemo<GoalSavingsSource[]>(
    () =>
      savings.filter(i=>i.status!=="settled").map((item) => ({
        owner:item.owner,
        id: item.id,
        name: item.name,
        startDate: item.startDate,
        amount: item.amount,
        currentValueVnd: calculateCycleValueOnDate(item, today),
        ...(item.bankName ? { bankName: item.bankName } : {}),
      })),
    [savings, today],
  );

  const suggestedGoalRate = useMemo(() => {
    if (summary.principal <= 0) return 6;
    return activeSavings.reduce(
      (sum, item) => sum + item.amount * item.interestRate,
      0,
    ) / summary.principal;
  }, [activeSavings, summary.principal]);

  const effectiveGoalRate =
    Number(goalInterestRate) > 0
      ? Number(goalInterestRate)
      : suggestedGoalRate;
  const currentMonthlyInterestEstimate =
    currentPortfolio * calculateMonthlyNetRate(effectiveGoalRate);
  const goalContribution = parseAmount(goalMonthlyContribution);
  const goalPlan = useMemo(
    () =>
      calculateInterestGoal(
        monthlyInterestTarget,
        effectiveGoalRate,
        currentPortfolio,
        goalContribution,
        getTodayIso(),
      ),
    [
      currentPortfolio,
      effectiveGoalRate,
      goalContribution,
      monthlyInterestTarget,
    ],
  );

  function updateForm(field: keyof SavingsForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function resetForm() {
    setForm(createEmptySavingsForm(getTodayIso()));
    setEditingId(null);
    setMode("add");
    setDepositFormOpen(false);
  }

  function closeDepositForm() {
    resetForm();
    setMessage("");
  }

  function openDepositForm() {
    resetForm();
    setMessage("");
    if(owner&&owner!==":none:")setForm(prev=>({...prev,owner}))
    setDepositFormOpen(true);
  }

  function openWorkspace(workspace: AppWorkspace) {
    if (workspace !== "savings") {
      closeDepositForm();
    }
    setActiveWorkspace(workspace);
  }

  useEffect(() => {
    if (!depositFormOpen && mode === "add") return;

    const previousOverflow = document.body.style.overflow;
    if (depositFormOpen) document.body.style.overflow = "hidden";

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setForm(createEmptySavingsForm(getTodayIso()));
      setEditingId(null);
      setMode("add");
      setDepositFormOpen(false);
      setMessage("");
    }

    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = previousOverflow;
    };
  }, [depositFormOpen, mode]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = parseAmount(form.amount);
    const interestRate = Number(
      form.customInterestRate || form.interestRate,
    );
    const isOpenEnded = form.termType === "open-ended";
    const term = isOpenEnded ? 0 : Number(form.term);

    if (
      !amount ||
      !interestRate ||
      interestRate <= 0 ||
      (!isOpenEnded && (!Number.isInteger(term) || term < 1)) ||
      !form.startDate
    ) {
      setMessage(
        isOpenEnded
          ? "Vui lòng kiểm tra lại số tiền, lãi suất và ngày gửi."
          : "Vui lòng kiểm tra lại số tiền, lãi suất, kỳ hạn và ngày gửi.",
      );
      return;
    }

    const calculation = calculateSavings(
      amount,
      interestRate,
      term,
      form.startDate,
      form.termType,
    );
    const sourceItem =
      editingId === null
        ? undefined
        : savings.find((current) => current.id === editingId);
    const previousHistory = sourceItem?.history ?? [];
    const maturedAmount =
      mode === "reinvest" && sourceItem
        ? Math.round(sourceItem.totalAmount)
        : 0;
    const cashRemainder = Math.max(0, maturedAmount - amount);
    const additionalContribution = Math.max(0, amount - maturedAmount);
    const completedCycle =
      mode === "reinvest" && sourceItem
        ? toSavingsCycle(sourceItem, {
            reinvestedAmount: amount,
            cashRemainder,
            additionalContribution,
          })
        : null;
    const itemId = editingId ?? Date.now();
    const item: SavingsItem = {
      id: itemId,
      name: form.name.trim() || "Khoản tiết kiệm",
      amount,
      interestRate,
      term,
      termType: form.termType,
      startDate: form.startDate,
      ...calculation,
      history:
        completedCycle
          ? [...previousHistory, completedCycle]
          : previousHistory,
      owner:form.owner?.trim()||undefined,
      bankName: form.bankName.trim().slice(0, 120) || undefined,
      fundingAccountId: sourceItem?.fundingAccountId,
      settlementAccountId: sourceItem?.settlementAccountId,
      maturityInstruction: isOpenEnded ? "return" : form.maturityInstruction,
      status: "active",
    };

    if(savings.some(i=>i.id!==item.id&&i.status==="active"&&i.owner===item.owner&&i.amount===amount&&i.startDate===item.startDate&&i.term===item.term&&i.interestRate===item.interestRate)&&!window.confirm("Đã có sổ cùng số tiền, ngày gửi, kỳ hạn và lãi suất. Vẫn lưu?"))return
    if (mode !== "add" && editingId !== null) {
      setSavings((items) =>
        items.map((current) => (current.id === editingId ? item : current)),
      );
      if (mode === "reinvest" && sourceItem) {
        if (cashRemainder > 0) {
          setMessage(
            `Đã tái đầu tư ${formatCurrency(amount)}. Số tiền còn lại là ${formatCurrency(cashRemainder)}.`,
          );
        } else if (additionalContribution > 0) {
          setMessage(
            `Đã tái đầu tư ${formatCurrency(amount)}, gồm ${formatCurrency(additionalContribution)} vốn bổ sung thêm.`,
          );
        } else {
          setMessage(
            `Đã chuyển ${formatCurrency(amount)} sang kỳ tái đầu tư mới.`,
          );
        }
        setExpandedHistoryId(item.id);
      } else {
        setMessage(`Đã cập nhật “${item.name}”.`);
      }
    } else {
      setSavings((items) => [...items, item]);
      setMessage(`Đã thêm “${item.name}”.`);
    }
    resetForm();
  }

  function openSettlement(item: SavingsItem) {
    const expectedAmount =
      item.termType === "open-ended"
        ? calculateAccruedInterest(item, today).totalAmount
        : item.totalAmount;
    setSettlingId(item.id);
    setSettlementDraft({
      amount: formatAmountInput(Math.round(expectedAmount)),
      date: today,
    });
  }

  function closeSettlement() {
    setSettlingId(null);
    setSettlementDraft({ amount: "", date: "" });
  }

  function handleSettlement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const item = savings.find((candidate) => candidate.id === settlingId);
    const actualAmount = parseAmount(settlementDraft.amount);
    if (!item || !actualAmount || !settlementDraft.date) return;
    setSavings((items) =>
      items.map((candidate) =>
        candidate.id === item.id
          ? {
              ...candidate,
              status: "settled",
              settledAt: settlementDraft.date,
              actualSettlementAmount: actualAmount,
            }
          : candidate,
      ),
    );

    setMessage(
      `Đã ${item.termType === "open-ended" ? "rút" : "tất toán"} “${item.name}” với số tiền thực nhận ${formatCurrency(actualAmount)}.`,
    );
    closeSettlement();
  }

  function handleAddRate() {
    const rate = Number(newInterestRate);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) {
      setMessage("Lãi suất mới cần lớn hơn 0 và không vượt quá 100%.");
      return;
    }
    if (interestRates.includes(rate)) {
      setMessage("Lãi suất này đã có trong danh sách.");
      return;
    }
    setInterestRates((rates) => [...rates, rate]);
    setNewInterestRate("");
    setMessage(`Đã thêm mức lãi suất ${formatRate(rate)}%.`);
  }

  function handleDeleteRate(rate: number) {
    setInterestRates((rates) => rates.filter((current) => current !== rate));
    if (Number(form.interestRate) === rate) {
      setForm((current) => ({
        ...current,
        interestRate: "",
        customInterestRate: String(rate),
      }));
    }
    setMessage(
      `Đã xóa mức ${formatRate(rate)}% khỏi danh sách chọn nhanh. Các khoản gửi đang dùng mức này không bị thay đổi.`,
    );
  }

  function handleDelete(id: number) {
    const item = savings.find((current) => current.id === id);
    if (!item) return;

    if (
      !window.confirm(
        `Chuyển “${item.name}” và lịch sử tái đầu tư vào thùng rác trên thiết bị này trong 30 ngày?`,
      )
    ) {
      return;
    }

    if(!updateBin([...bin.filter(r=>r.item.id!==id),{item,entries:cashLedger.filter(e=>e.savingsId===id),until:Date.now()+30*86400000}]))return
    saveGoalsNow.current=true
    setSavings((items) => items.filter((current) => current.id !== id));
    setCashLedger((entries) =>
      entries.filter((entry) => entry.savingsId !== id),
    );
    if (editingId === id) resetForm();
    if (expandedHistoryId === id) setExpandedHistoryId(null);
    setMessage(`Đã xóa “${item.name}”.`);
  }

  function prepareItem(item: SavingsItem, nextMode: SavingsFormMode) {
    const isPreset = interestRates.includes(item.interestRate);
    setForm({
      name: item.name,
      amount: formatAmountInput(
        Math.round(nextMode === "reinvest" ? item.totalAmount : item.amount),
      ),
      interestRate: isPreset ? String(item.interestRate) : "",
      customInterestRate: isPreset ? "" : String(item.interestRate),
      term: item.termType === "open-ended" ? "" : String(item.term),
      termType: item.termType === "open-ended" ? "open-ended" : "fixed",
      startDate:
        nextMode === "reinvest" ? item.maturityDate : item.startDate,
      owner:item.owner||"",
      bankName: item.bankName ?? "",
      maturityInstruction: item.maturityInstruction ?? "decide-later",
    });
    setMode(nextMode);
    setDepositFormOpen(false);
    // Editing and reinvesting both replace the source item. Keeping its id
    // prevents the matured principal from being counted a second time.
    setEditingId(nextMode === "add" ? null : item.id);
    setMessage(
      nextMode === "reinvest"
        ? `Đã điền ${formatCurrency(item.totalAmount)} để tái đầu tư. Bạn có thể thay đổi kỳ hạn hoặc lãi suất.`
        : `Đang chỉnh sửa “${item.name}”.`,
    );
  }

  function updateItemName(id: number, name: string) {
    setSavings((items) =>
      items.map((item) =>
        item.id === id ? { ...item, name } : item,
      ),
    );
  }

  function finalizeItemName(id: number, name: string) {
    const normalizedName = name.trim() || "Khoản tiết kiệm";
    updateItemName(id, normalizedName);
  }

  function toggleGroup(rate: number) {
    setCollapsedRates((current) => {
      const next = new Set(current);
      if (next.has(rate)) next.delete(rate);
      else next.add(rate);
      return next;
    });
  }

  function applyCoreState(core: AppStateCore) {
    lastCoreSignatureRef.current = JSON.stringify(core);
    setSavings(core.savings);
    setProsperityItems(core.prosperity);
    setInterestRates(core.interestRates);
    setCashLedger(core.cashLedger);
    setFinance(core.finance);
    setGoalMonthlyInterest(core.goal.monthlyInterest);
    setGoalInterestRate(core.goal.interestRate);
    setGoalMonthlyContribution(core.goal.monthlyContribution);
    setExchangeSettings(core.exchange);
    setFinancialGoals(core.financialGoals);
  }

  function restoreVersion(version: AppVersion) {
    const versionIndex = versionHistory.findIndex((item) => item.id === version.id);
    if (versionIndex < 0) return;
    if (!window.confirm(`Khôi phục “${displayBackupLabel(version.label)}”? Trạng thái hiện tại sẽ được thay bằng phiên bản đã chọn.`)) return;
    captureSafetySnapshot('Trước khi khôi phục lịch sử phiên bản');
    applyCoreState(version.data);
    setVersionHistory((current) => current.slice(0, versionIndex + 1));
    setBackupStatus({
      kind: "success",
      text: `Đã hoàn tác về phiên bản lúc ${new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(version.createdAt))}.`,
    });
  }

  function handleUndoLatest() {
    const previous = versionHistory[versionHistory.length - 2];
    if (previous) restoreVersion(previous);
  }

  function handleExportBackup() {
    const payload = createBackupPayload(currentCore, versionHistory);
    downloadBackupPayload(
      payload,
      `moneymind-full-backup-${getTodayIso()}.json`,
    );
    captureSafetySnapshot('Sao lưu toàn bộ thủ công');
    setBackupStatus({
      kind: "success",
      text: `Đã tải bản sao lưu gồm ${savings.length} khoản gửi và ${financialGoals.length} mục tiêu.`,
    });
  }

  function handleCreateSafetySnapshot() {
    if (!hasMeaningfulAppState(currentCore)) {
      setBackupStatus({
        kind: 'error',
        text: 'Chưa có dữ liệu để tạo bản sao an toàn.',
      });
      return;
    }
    captureSafetySnapshot('Bản sao thủ công trên thiết bị', currentCore);
    setBackupStatus({
      kind: 'success',
      text: 'Đã tạo bản sao an toàn trên thiết bị. Bản này không bị đồng bộ đám mây xóa.',
    });
  }

  function handleDownloadSafetySnapshot(id: string) {
    const snapshot = safetySnapshots.find((item) => item.id === id);
    if (!snapshot) return;
    downloadBackupPayload(
      createBackupPayload(snapshot.data, [], snapshot.createdAt),
      `moneymind-safety-${snapshot.createdAt.slice(0, 10)}.json`,
    );
    setBackupStatus({
      kind: 'success',
      text: `Đã tải bản sao an toàn lúc ${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(snapshot.createdAt))}.`,
    });
  }

  function handleRestoreSafetySnapshot(id: string) {
    const snapshot = safetySnapshots.find((item) => item.id === id);
    if (!snapshot) return;
    if (
      !window.confirm(
        `Khôi phục bản sao “${displayBackupLabel(snapshot.label)}”? Dữ liệu hiện tại sẽ được giữ lại thành một bản sao an toàn khác trước khi khôi phục.`,
      )
    ) {
      return;
    }
    captureSafetySnapshot('Trước khi khôi phục bản sao an toàn');
    applyCoreState(snapshot.data);
    setCollapsedRates(new Set());
    setExpandedHistoryId(null);
    resetForm();
    setBackupStatus({
      kind: 'success',
      text: `Đã khôi phục bản sao an toàn lúc ${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(snapshot.createdAt))}.`,
    });
  }

  async function handleImportBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_BACKUP_SIZE) {
      setBackupStatus({
        kind: "error",
        text: "Tệp sao lưu vượt quá 5 MB và không thể khôi phục.",
      });
      return;
    }

    try {
      const payload = parseBackupPayload(JSON.parse(await file.text()));
      if (!payload) throw new Error("Invalid backup");

      const shouldRestore = window.confirm(
        `Khôi phục ${payload.savings.length} khoản Tích lũy và các mục tiêu từ bản sao lưu? Toàn bộ dữ liệu hiện có trên thiết bị này sẽ bị thay thế.`,
      );
      if (!shouldRestore) return;

      captureSafetySnapshot('Trước khi khôi phục từ tệp');
      applyCoreState(payload);
      setVersionHistory(payload.versionHistory);
      setCollapsedRates(new Set());
      setExpandedHistoryId(null);
      resetForm();
      setBackupStatus({
        kind: "success",
        text: `Đã khôi phục ${payload.savings.length} khoản Tích lũy. Dữ liệu đã được lưu trên thiết bị này.`,
      });
    } catch {
      setBackupStatus({
        kind: "error",
        text: "Không thể đọc tệp này. Hãy chọn đúng tệp JSON được tạo từ ứng dụng.",
      });
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = loginEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setLoginMessageIsError(true);
      setLoginMessage("Hãy nhập một địa chỉ email hợp lệ.");
      return;
    }
    if (!loginPassword) {
      setLoginMessageIsError(true);
      setLoginMessage("Hãy nhập mật khẩu đã được cấp.");
      return;
    }

    setCloudActionBusy(true);
    setLoginMessage("");
    setLoginMessageIsError(false);
    try {
      await signInWithPassword(email, loginPassword);
      window.location.reload();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Chưa thể đăng nhập.";
      setLoginMessageIsError(true);
      setLoginMessage(
        /invalid login credentials/i.test(message)
          ? "Email hoặc mật khẩu không đúng. Hãy kiểm tra tài khoản trong Supabase."
          : /email not confirmed/i.test(message)
            ? "Email này chưa được xác nhận trong Supabase."
            : message,
      );
    } finally {
      setCloudActionBusy(false);
    }
  }

  async function handleMagicLinkRequest() {
    const email = loginEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setLoginMessageIsError(true);
      setLoginMessage("Nhập email hợp lệ để nhận liên kết đăng nhập.");
      return;
    }
    setCloudActionBusy(true);
    setLoginMessage("");
    setLoginMessageIsError(false);
    try {
      await sendMagicLink(email, `${window.location.origin}${window.location.pathname}`);
      setLoginMessage("Đã gửi liên kết đăng nhập. Hãy kiểm tra hộp thư và thư rác.");
    } catch (error) {
      setLoginMessageIsError(true);
      setLoginMessage(error instanceof Error ? error.message : "Chưa thể gửi liên kết đăng nhập.");
    } finally {
      setCloudActionBusy(false);
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cloudSession) return;
    if (newPassword.length < 8) {
      setPasswordMessage("Mật khẩu mới cần có ít nhất 8 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage("Hai lần nhập mật khẩu chưa khớp.");
      return;
    }
    setCloudActionBusy(true);
    setPasswordMessage("");
    try {
      const activeSession = await ensureCloudSession(cloudSession);
      await updateCloudPassword(activeSession, newPassword);
      setCloudSession(activeSession);
      setPasswordMessage("Đã đổi mật khẩu thành công.");
      setNewPassword("");
      setConfirmPassword("");
    } catch (error) {
      setPasswordMessage(error instanceof Error ? error.message : "Chưa thể đổi mật khẩu.");
    } finally {
      setCloudActionBusy(false);
    }
  }

  function saveGoals(next: FinancialGoal[]) {
    try {
      if (cloudSession) {
        queueGoals(localStorage, cloudSession.user.id, financialGoals, next);
        saveGoalsNow.current = true;
        cloudWritePendingRef.current = true;
        if (!cloudConflict) setCloudSyncStatus("saving");
      } else {
        localStorage.setItem(FINANCIAL_GOALS_KEY, JSON.stringify(next));
      }
    } catch {
      window.alert("Chưa lưu được mục tiêu. Hãy kiểm tra dung lượng và quyền lưu dữ liệu của trình duyệt.");
      return false;
    }
    setFinancialGoals(next);
    return true;
  }

  function handleUseRemoteConflict() {
    if (!cloudConflict) return;
    if (cloudSession) acknowledgeGoals(localStorage, cloudSession.user.id, financialGoals);
    captureSafetySnapshot('Trước khi dùng bản đám mây');
    const remoteCore = getCoreFromCloudState(cloudConflict.remoteState);
    applyCoreState(remoteCore);
    setVersionHistory(cloudConflict.remoteState.versionHistory);
    lastCloudUpdatedAtRef.current = cloudConflict.updatedAt;
    skipNextCloudWriteRef.current = true;
    setCloudConflict(null);
    setCloudError("");
    setCloudSyncStatus("saved");
  }

  async function handleKeepLocalConflict() {
    if (!cloudSession) return;
    setCloudActionBusy(true);
    try {
      const activeSession = await ensureCloudSession(cloudSession);
      const row = await writeCloudState(
        activeSession,
        createCloudAppState(currentCore, versionHistory),
      );
      if (row) lastCloudUpdatedAtRef.current = row.updated_at;
      acknowledgeGoals(localStorage, activeSession.user.id, financialGoals);
      skipNextCloudWriteRef.current = true;
      setCloudSession(activeSession);
      setCloudConflict(null);
      setCloudError("");
      setCloudSyncStatus("saved");
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : "Chưa thể giữ phiên bản trên thiết bị này.");
    } finally {
      setCloudActionBusy(false);
    }
  }

  async function handleCloudSignOut() {
    setCloudActionBusy(true);
    try {
      await signOutCloud(cloudSession);
    } finally {
      setCloudSession(null);
      setCloudReady(false);
      setMigrationPending(false);
      setCloudError("");
      setCloudConflict(null);
      setCloudSyncStatus("idle");
      setRealtimeStatus("disconnected");
      lastCloudUpdatedAtRef.current = "";
      skipNextCloudWriteRef.current = false;
      cloudWritePendingRef.current = false;
      setAuthStatus("signed-out");
      setCloudActionBusy(false);
    }
  }

  async function handleMigrateLocalData() {
    if (!cloudSession) return;
    setCloudActionBusy(true);
    setCloudError("");
    captureSafetySnapshot('Trước khi chuyển dữ liệu lên đám mây');
    try {
      const activeSession = await ensureCloudSession(cloudSession);
      const state = createCloudAppState(currentCore, versionHistory);
      const row = await writeCloudState(activeSession, state);
      if (row) lastCloudUpdatedAtRef.current = row.updated_at;
      skipNextCloudWriteRef.current = true;
      setCloudSession(activeSession);
      setMigrationPending(false);
      setCloudReady(true);
      setCloudSyncStatus("saved");
    } catch (error) {
      setCloudError(
        error instanceof Error
          ? error.message
          : "Không thể chuyển dữ liệu lên tài khoản.",
      );
      setCloudSyncStatus("error");
    } finally {
      setCloudActionBusy(false);
    }
  }

  async function handleStartFreshAccount() {
    if (!cloudSession) return;
    if (
      !window.confirm(
        "Bắt đầu tài khoản trống? Dữ liệu cũ trên thiết bị sẽ không được đưa lên tài khoản. Hãy tải bản sao lưu trước nếu vẫn cần giữ dữ liệu đó.",
      )
    ) {
      return;
    }

    setCloudActionBusy(true);
    setCloudError("");
    captureSafetySnapshot('Trước khi bắt đầu tài khoản trống');
    try {
      const activeSession = await ensureCloudSession(cloudSession);
      const emptyCore: AppStateCore = {
        savings: [],
        prosperity: [],
        interestRates: DEFAULT_INTEREST_RATES,
        cashLedger: [],
        finance: createDefaultFinanceState(),
        goal: normalizeGoalSettings(null),
        exchange: { ...DEFAULT_EXCHANGE_SETTINGS },
        financialGoals: [],
      };
      const emptyState = createCloudAppState(emptyCore, []);
      const row = await writeCloudState(activeSession, emptyState);
      if (row) lastCloudUpdatedAtRef.current = row.updated_at;
      skipNextCloudWriteRef.current = true;
      setSavings([]);
      setProsperityItems([]);
      setInterestRates(DEFAULT_INTEREST_RATES);
      setCashLedger([]);
      setFinance(createDefaultFinanceState());
      setExchangeSettings({ ...DEFAULT_EXCHANGE_SETTINGS });
      acknowledgeGoals(localStorage, activeSession.user.id, financialGoals);
      setFinancialGoals([]);
      setVersionHistory([]);
      setGoalMonthlyInterest("");
      setGoalInterestRate("");
      setGoalMonthlyContribution("");
      setCloudSession(activeSession);
      setMigrationPending(false);
      setCloudReady(true);
      setCloudSyncStatus("saved");
    } catch (error) {
      setCloudError(
        error instanceof Error
          ? error.message
          : "Không thể tạo tài khoản trống.",
      );
      setCloudSyncStatus("error");
    } finally {
      setCloudActionBusy(false);
    }
  }

  if (cloudConfigured && (!ready || authStatus === "checking")) {
    return (
      <main className="auth-shell">
        <section className="auth-card auth-loading" aria-live="polite">
          <span className="auth-mark" aria-hidden="true">₫</span>
          <h1>Đang mở sổ tiết kiệm của bạn</h1>
          <p>Ứng dụng đang kiểm tra phiên đăng nhập và dữ liệu đã lưu.</p>
        </section>
      </main>
    );
  }

  if (cloudConfigured && authStatus === "signed-out") {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <span className="auth-kicker">SỔ TIẾT KIỆM CÁ NHÂN</span>
          <Appearance />
          <span className="auth-mark" aria-hidden="true">₫</span>
          <h1>Đăng nhập vào dữ liệu của bạn</h1>
          <p>
            Nhập email và mật khẩu do chủ ứng dụng cấp. Mỗi tài khoản chỉ truy
            cập được dữ liệu của chính mình.
          </p>
          <form className="auth-form" onSubmit={handlePasswordSubmit}>
            <label htmlFor="loginEmail">Email</label>
            <input
              id="loginEmail"
              type="email"
              autoComplete="email"
              value={loginEmail}
              onChange={(event) => setLoginEmail(event.target.value)}
              placeholder="ban@example.com"
              required
            />
            <label htmlFor="loginPassword">Mật khẩu</label>
            <input
              id="loginPassword"
              type="password"
              autoComplete="current-password"
              value={loginPassword}
              onChange={(event) => setLoginPassword(event.target.value)}
              placeholder="Mật khẩu được cấp"
              required
            />
            <button type="submit" disabled={cloudActionBusy}>
              {cloudActionBusy ? "Đang đăng nhập…" : "Đăng nhập"}
            </button>
          </form>
          <div className="auth-divider"><span>hoặc</span></div>
          <button
            type="button"
            className="auth-magic-link"
            disabled={cloudActionBusy}
            onClick={() => void handleMagicLinkRequest()}
          >
            Gửi liên kết đăng nhập qua email
          </button>
          <p className="auth-help">Quên mật khẩu? Liên kết này giúp bạn đăng nhập an toàn, sau đó có thể đặt mật khẩu mới trong tài khoản.</p>
          {loginMessage && (
            <div
              className={`auth-message${loginMessageIsError ? " auth-message-error" : ""}`}
              role={loginMessageIsError ? "alert" : "status"}
            >
              {loginMessage}
            </div>
          )}
          <small>
            Tài khoản được tạo trước trong Supabase Authentication. Ứng dụng
            không cho phép tự đăng ký.
          </small>
        </section>
      </main>
    );
  }

  if (
    cloudConfigured &&
    authStatus === "signed-in" &&
    cloudSession &&
    !cloudReady &&
    cloudError &&
    !migrationPending
  ) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <span className="auth-mark auth-mark-error" aria-hidden="true">!</span>
          <h1>Chưa tải được dữ liệu</h1>
          <p>{cloudError}</p>
          <div className="auth-actions">
            <button type="button" onClick={() => window.location.reload()}>
              Thử lại
            </button>
            <button
              type="button"
              className="auth-button-secondary"
              onClick={() => void handleCloudSignOut()}
            >
              Đăng xuất
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (
    cloudConfigured &&
    authStatus === "signed-in" &&
    cloudSession &&
    migrationPending
  ) {
    return (
      <main className="auth-shell">
        <section className="auth-card migration-card">
          <span className="auth-kicker">CHUYỂN DỮ LIỆU AN TOÀN</span>
          <span className="auth-mark" aria-hidden="true">⇧</span>
          <h1>Thiết bị này đang có dữ liệu cũ</h1>
          <p>
            Tìm thấy <strong>{savings.length} khoản Tích lũy</strong> và{
            " "}<strong>{financialGoals.length} mục tiêu</strong>. Ứng dụng sẽ
            không tự ghi đè cho đến khi bạn chọn.
          </p>
          {cloudError && (
            <div className="auth-message auth-message-error" role="alert">
              {cloudError}
            </div>
          )}
          <div className="migration-actions">
            <button
              type="button"
              disabled={cloudActionBusy}
              onClick={() => void handleMigrateLocalData()}
            >
              {cloudActionBusy
                ? "Đang chuyển dữ liệu…"
                : "Đưa dữ liệu này lên tài khoản"}
            </button>
            <button
              type="button"
              className="auth-button-secondary"
              onClick={handleExportBackup}
            >
              Tải bản sao lưu trước
            </button>
            <button
              type="button"
              className="auth-button-text"
              disabled={cloudActionBusy}
              onClick={() => void handleStartFreshAccount()}
            >
              Bắt đầu bằng tài khoản trống
            </button>
          </div>
          <small>Đang đăng nhập bằng {cloudSession.user.email}.</small>
        </section>
      </main>
    );
  }

  const appHeader = (
    <>
      <header className={`hero${activeWorkspace === "goals" ? " goals-hero" : ""}`}>
        <h1 className="brand">
          <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
            <rect width="36" height="36" rx="11" fill="var(--brand)"/>
            <path d="M8 24V12L18 22L28 12V24" stroke="white" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
            <circle cx="18" cy="11" r="3" fill="var(--gold)"/>
          </svg>
          MoneyMind
        </h1>
        <Appearance />
        {authStatus === "signed-in" && cloudSession ? (
          <div className="account-pill">
            <div>
              <span
                className={`sync-dot ${
                  cloudSyncStatus === "saving" || cloudSyncStatus === "error"
                    ? cloudSyncStatus
                    : realtimeStatus
                }`}
                aria-hidden="true"
              />
              <strong>
                {cloudSyncStatus === "saving"
                  ? "Đang đồng bộ"
                  : cloudSyncStatus === "error"
                    ? "Chưa đồng bộ"
                    : realtimeStatus === "connected"
                      ? "Đã kết nối"
                      : realtimeStatus === "connecting"
                        ? "Đang kết nối"
                        : "Đã lưu · mất kết nối trực tiếp"}
              </strong>
              <small>{cloudSession.user.email}</small>
            </div>
            <div className="account-actions">
              <button type="button" disabled={cloudActionBusy} onClick={() => { setPasswordMessage(""); setPasswordModalOpen(true); }}>Đổi mật khẩu</button>
              <button type="button" disabled={cloudActionBusy} onClick={() => void handleCloudSignOut()}>Đăng xuất</button>
            </div>
          </div>
        ) : (
          <div className="privacy-pill" aria-label="Dữ liệu được lưu cục bộ">
            <span aria-hidden="true">◉</span>
            Chế độ cục bộ · có sao lưu
          </div>
        )}
      </header>
      <nav className="workspace-switcher" aria-label="Phân hệ MoneyMind">
        {(["Phân tích","Khoản gửi","Đáo hạn","goals","backup"] as const).map((key,n)=>{
          const active=activeWorkspace==="savings"?view===key:activeWorkspace===key
          return <button key={key} aria-current={active?"page":undefined} className={active?"active":""} onClick={()=>{
            if(key==="goals"||key==="backup")openWorkspace(key)
            else{openWorkspace("savings");setView(key)}
          }}>{["Tổng quan","Khoản gửi","Lịch","Mục tiêu","Cài đặt"][n]}{n===2&&reminderCount>0?<sup> {reminderCount}</sup>:null}</button>
        })}
      </nav>
      <div className="mm tools">
        {activeWorkspace!=="backup"&&<select disabled={mode!=="add"||settlingId!==null||depositFormOpen} aria-label="Lọc chủ sở hữu" value={owner} onChange={e=>setOwner(e.target.value)}>
          <option value="">Tất cả chủ sở hữu</option><option value=":none:">Chưa phân loại</option>
          {owners.map(o=><option key={o}>{o}</option>)}
        </select>}
        <button onClick={()=>setPrivate(!privacy)}>{privacy?"Hiện số tiền":"Ẩn số tiền"}</button>
      </div>
      {privacy&&<><div className="mm curtain" role="status">Đã ẩn dữ liệu tài chính</div><style>{".app-container > :not(.tools):not(.workspace-switcher):not(header):not(.curtain){display:none!important}"}</style></>}
      <datalist id="mm-owners">{owners.map(o=><option key={o}>{o}</option>)}</datalist>
      {passwordModalOpen && (
        <div className="security-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setPasswordModalOpen(false); }}>
          <form className="security-modal" role="dialog" aria-modal="true" aria-labelledby="password-title" onSubmit={handleChangePassword}>
            <div className="security-heading"><div><span>BẢO MẬT TÀI KHOẢN</span><h3 id="password-title">Thay đổi mật khẩu</h3></div><button type="button" onClick={() => setPasswordModalOpen(false)} aria-label="Đóng">×</button></div>
            <label>Mật khẩu mới<input type="password" autoComplete="new-password" required minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
            <label>Nhập lại mật khẩu<input type="password" autoComplete="new-password" required minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
            {passwordMessage && <p role="status">{passwordMessage}</p>}
            <div className="security-actions"><button type="button" onClick={() => setPasswordModalOpen(false)}>Đóng</button><button type="submit" disabled={cloudActionBusy}>{cloudActionBusy ? "Đang lưu…" : "Đổi mật khẩu"}</button></div>
          </form>
        </div>
      )}
    </>
  );

  const cloudBanner = cloudError && cloudReady && (
    <div className="cloud-error-banner" role="alert">
      <span aria-hidden="true">!</span>
      <div>
        <strong>{cloudConflict ? "Có thay đổi từ hai thiết bị" : "Thay đổi vẫn còn trên màn hình này"}</strong>
        <p>{cloudError}{cloudConflict ? " Hãy chọn phiên bản bạn muốn tiếp tục sử dụng." : " Ứng dụng sẽ thử lại ở lần thay đổi tiếp theo."}</p>
        {cloudConflict && (
          <div className="conflict-actions">
            <button type="button" onClick={handleUseRemoteConflict}>Dùng bản mới nhất</button>
            <button type="button" disabled={cloudActionBusy} onClick={() => void handleKeepLocalConflict()}>Giữ bản trên thiết bị này</button>
          </div>
        )}
      </div>
    </div>
  );

  const depositFormView = (
    <DepositForm
      form={form}
      message={message}
      mode={mode}
      newInterestRate={newInterestRate}
      onAddRate={handleAddRate}
      onDeleteRate={handleDeleteRate}
      onFormChange={setForm}
      onMessageChange={setMessage}
      onNewInterestRateChange={setNewInterestRate}
      onReset={closeDepositForm}
      onSubmit={handleSubmit}
      onUpdateForm={updateForm}
      sortedRates={sortedRates}
    />
  );
  const savingsEditorOpen = mode !== "add";

  const fullBackupPanel = (
    <BackupPanel
      backupStatus={backupStatus}
      backupSummary={{
        financialGoals: financialGoals.length,
        savings: savings.length,
        versions: versionHistory.length,
      }}
      onCreateSafetySnapshot={handleCreateSafetySnapshot}
      onDismissStatus={() => setBackupStatus(null)}
      onDownloadSafetySnapshot={handleDownloadSafetySnapshot}
      onExport={handleExportBackup}
      onImport={handleImportBackup}
      onRestoreSafetySnapshot={handleRestoreSafetySnapshot}
      onRestoreVersion={restoreVersion}
      onUndoLatest={handleUndoLatest}
      ready={ready}
      safetySnapshots={safetySnapshots}
      versionHistory={versionHistory}
    />
  );

  if (activeWorkspace === "backup") {
    return (
      <main className="page-shell">
        <div className="app-container">
          {appHeader}
          {cloudBanner}
          <p className="mm">Cài đặt, sao lưu và khôi phục áp dụng cho tất cả chủ sở hữu.</p>
          <div className="mm"><h3>Thùng rác · 30 ngày trên thiết bị này</h3>
          {!bin.length&&<p>Chưa có khoản gửi đã xóa.</p>}
          {bin.map(row=><div className="pair" key={row.item.id}>{row.item.name} · {formatCurrency(row.item.amount)}
          <button disabled={savings.some(i=>i.id===row.item.id)} onClick={()=>{
            saveGoalsNow.current=true;setSavings([...savings,row.item]);setCashLedger([...cashLedger,...row.entries]);updateBin(bin.filter(r=>r!==row))
          }}>Khôi phục</button></div>)}</div>
          <details className="mm"><summary>Cài trên điện thoại và dùng ngoại tuyến</summary><p>Trong trình duyệt, chọn Thêm vào màn hình chính. Tải bản sao JSON bên dưới trước khi mất mạng. Mở lại ứng dụng khi ngoại tuyến để xem sổ từ tệp ở chế độ chỉ đọc.</p></details>
          {fullBackupPanel}
          <footer>
            <p>MoneyMind · Bản sao tải xuống là lớp bảo vệ an toàn nhất khi đổi trình duyệt hoặc thiết bị.</p>
          </footer>
        </div>
      </main>
    );
  }

  if (activeWorkspace === "goals") {
    return (
      <main className="page-shell">
        <div className="app-container">
          {appHeader}
          {cloudBanner}
          <FinancialGoals key={owner} scope={owner}
            exchangeSettings={exchangeSettings}
            goals={financialGoals}
            onChange={saveGoals}
            deposits={savings}
            savingsSources={goalSavingsSources}
          />
          <footer><p>MoneyMind · Mỗi khoản gửi được tính theo giá trị hiện tại, gồm cả lãi đã tích lũy.</p></footer>
        </div>
      </main>
    );
  }

  return (
    <main
      className={`page-shell savings-page-shell${
        savingsEditorOpen ? " savings-side-editor-open" : ""
      }`}
    >
      <div className="app-container">
        {appHeader}
        {cloudBanner}

        <section
          className="savings-command-bar"
          aria-label="Thao tác khoản gửi"
        >
          <div className="balance">
            <span>Tổng vốn gửi</span>
            <strong>{formatCurrency(summary.principal)}</strong>
          </div>
          <div className="earnings">
            <div><span>Lãi ròng tích lũy</span><b>+{formatCurrency(summary.accruedInterestAfterTax)}</b></div>
            <div><span>Lãi ròng hôm nay</span><b>+{formatCurrency(summary.todayInterestAfterTax)}</b></div>
          </div>
          <button type="button" onClick={openDepositForm}>
            <span aria-hidden="true">+</span>
            Thêm khoản gửi
          </button>
        </section>
        {message && !depositFormOpen && mode === "add" && (
          <div className="status-message savings-page-status" role="status">
            <span aria-hidden="true">✓</span>
            {message}
            <button
              type="button"
              onClick={() => setMessage("")}
              aria-label="Đóng thông báo"
            >
              ×
            </button>
          </div>
        )}
        {!owner&&view==="Phân tích"&&owners.length>0&&<section className="owner-breakdown" aria-label="Danh mục theo chủ sở hữu">
          {[...owners,...(activeSavings.some(i=>!i.owner)?[":none:"]:[])].map(name=>{
            const rows=activeSavings.filter(i=>(i.owner||":none:")===name)
            const principal=rows.reduce((sum,i)=>sum+i.amount,0)
            const value=rows.reduce((sum,i)=>sum+calculateCycleValueOnDate(i,today),0)
            return <button key={name} onClick={()=>setOwner(name)}>
              <span>{name===":none:"?"Chưa phân loại":name} · {rows.length} sổ ›</span>
              <strong>{formatCurrency(value)}</strong>
              <small>Gốc {formatCurrency(principal)}<br/>Lãi ròng {formatCurrency(value-principal)}</small>
            </button>
          })}
        </section>}
        {view==="Khoản gửi"&&!owner&&<Owners items={savings} save={next=>{saveGoalsNow.current=true;setSavings(next);setOwner("");setMessage("Đã áp dụng phân loại.")}}/>}
        {!depositFormOpen&&!savingsEditorOpen&&settlingId===null&&<button className="mm-add" aria-label="Thêm nhanh" onClick={openDepositForm}>＋</button>}
        <div hidden={view !== "Khoản gửi"}>
          <SavingsList key={owner}
            onAdd={openDepositForm}
            collapsedRates={collapsedRates}
            expandedHistoryId={expandedHistoryId}
            onDelete={handleDelete}
            onFinalizeItemName={finalizeItemName}
            onOpenSettlement={openSettlement}
            onPrepareItem={prepareItem}
            onToggleGroup={toggleGroup}
            onToggleHistory={(id) =>
              setExpandedHistoryId((current) =>
                current === id ? null : id,
              )
            }
            onUpdateItemName={updateItemName}
            savings={filtered}
            today={today}
          />
        </div>
        <div hidden={view !== "Đáo hạn"}>
          <CalendarTools items={activeSavings} today={today}/>
          <ActionCenter
            maturityAlerts={maturityAlerts}
            onOpenSettlement={openSettlement}
            reminderCount={reminderCount}
            today={today}
          />
          <MaturityCashflow key={owner}
            activeSavings={activeSavings}
            maturityAlerts={maturityAlerts}
            monthlyInterestTarget={owner?0:monthlyInterestTarget}
            today={today}
          />
        </div>
        <div hidden={view !== "Phân tích"}>
          {view==="Phân tích"&&<Outlook key={JSON.stringify([owner,exchangeSettings.krwToVndRate])} items={activeSavings} today={today} fx={exchangeSettings.krwToVndRate} save={value=>setExchangeSettings({...exchangeSettings,krwToVndRate:value,updatedAt:new Date().toISOString(),source:"actual"})}/>}
          {view==="Phân tích"&&<Monthly items={filtered} today={today}/>}
          <SavingsOverview key={owner}
            savings={filtered}
            summary={summary}
            today={today}
          />
        </div>
        <details className="mm" hidden={view !== "Phân tích"||!!owner}><summary>Kế hoạch thu nhập từ lãi · Tất cả</summary>
          <InterestGoalPlanner
            currentMonthlyInterestEstimate={currentMonthlyInterestEstimate}
            currentPortfolio={currentPortfolio}
            effectiveGoalRate={effectiveGoalRate}
            goalContribution={goalContribution}
            goalInterestRate={goalInterestRate}
            goalMonthlyContribution={goalMonthlyContribution}
            goalMonthlyInterest={goalMonthlyInterest}
            goalPlan={goalPlan}
            onGoalInterestRateChange={setGoalInterestRate}
            onGoalMonthlyContributionChange={setGoalMonthlyContribution}
            onGoalMonthlyInterestChange={setGoalMonthlyInterest}
            suggestedGoalRate={suggestedGoalRate}
          />
        </details>
        {settlingId !== null && (
          <SettlementModal
            draft={settlementDraft}
            item={savings.find((candidate) => candidate.id === settlingId)}
            onClose={closeSettlement}
            onDraftChange={setSettlementDraft}
            onSubmit={handleSettlement}
          />
        )}
        <footer>
          <p>
            Công cụ lập kế hoạch cá nhân · Kết quả là ước tính và có thể khác
            cách tính của từng ngân hàng.
          </p>
        </footer>
      </div>
      {depositFormOpen &&
        mode === "add" && (
          <div
            className="savings-form-modal-backdrop"
            onMouseDown={(event) => {
              if (event.currentTarget === event.target) closeDepositForm();
            }}
          >
            <div
              className="savings-form-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Thêm khoản gửi mới"
            >
              <button
                type="button"
                className="savings-form-close"
                onClick={closeDepositForm}
                aria-label="Đóng form thêm khoản gửi"
                autoFocus
              >
                ×
              </button>
              {depositFormView}
            </div>
          </div>
        )}
      {savingsEditorOpen && (
        <aside
          className="savings-side-editor"
          role="dialog"
          aria-label={
            mode === "reinvest"
              ? "Tạo kỳ tái đầu tư"
              : "Chỉnh sửa khoản gửi"
          }
        >
          <button
            type="button"
            className="savings-form-close"
            onClick={closeDepositForm}
            aria-label="Đóng form chỉnh sửa khoản gửi"
            autoFocus
          >
            ×
          </button>
          {depositFormView}
        </aside>
      )}
    </main>
  );
}
