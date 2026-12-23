import { calculateTotalsByCurrency } from "./finance.ts";
import type { FinanceCurrency, FinanceState } from "./finance.ts";

export type ExchangeRateSource = "actual" | "reference";

export type ExchangeRateSettings = {
  baseCurrency: FinanceCurrency;
  krwToVndRate: number;
  source: ExchangeRateSource;
  updatedAt: string;
};

export type FinancialGoalType =
  | "emergency"
  | "home"
  | "travel"
  | "education"
  | "custom";

export type ContributionPlan = {
  monthly: number;
  annual: number;
  firstMonth: string;
};

export type FinancialGoal = {
  contributionPlan?: ContributionPlan;
  id: string;
  name: string;
  type: FinancialGoalType;
  targetAmount: number;
  currency: FinanceCurrency;
  deadline?: string;
  linkedAccountIds: string[];
  autoOwner?: string;
  goalOwner?: string;
  excludedSavingsIds?: number[];
  linkedSavingsIds: number[];
  manualAmount: number;
  createdAt: string;
};

export type GoalSavingsSource = {
  id: number;
  name: string;
  currentValueVnd: number;
  startDate?: string;
  amount?: number;
  owner?: string;
  bankName?: string;
};

export type NetWorthSnapshot = {
  accountKrw: number;
  accountVnd: number;
  baseCurrency: FinanceCurrency;
  liquidInBase: number;
  prosperityInBase: number;
  savingsInBase: number;
  totalInBase: number;
};

export type FinancialGoalProgress = {
  currentAmount: number;
  manualAmount: number;
  percentage: number;
  remaining: number;
  savingsValue: number;
};

export const DEFAULT_EXCHANGE_SETTINGS: ExchangeRateSettings = {
  baseCurrency: "VND",
  krwToVndRate: 18,
  source: "reference",
  updatedAt: "",
};

const CURRENCIES = new Set<FinanceCurrency>(["KRW", "VND"]);
const GOAL_TYPES = new Set<FinancialGoalType>([
  "emergency",
  "home",
  "travel",
  "education",
  "custom",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeExchangeSettings(
  value: unknown,
): ExchangeRateSettings {
  if (!isRecord(value)) return { ...DEFAULT_EXCHANGE_SETTINGS };
  const rate = Number(value.krwToVndRate);
  return {
    baseCurrency: CURRENCIES.has(value.baseCurrency as FinanceCurrency)
      ? (value.baseCurrency as FinanceCurrency)
      : DEFAULT_EXCHANGE_SETTINGS.baseCurrency,
    krwToVndRate:
      Number.isFinite(rate) && rate > 0 && rate < 10_000
        ? rate
        : DEFAULT_EXCHANGE_SETTINGS.krwToVndRate,
    source: value.source === "actual" ? "actual" : "reference",
    updatedAt:
      typeof value.updatedAt === "string" ? value.updatedAt.slice(0, 40) : "",
  };
}

export function parseExchangeRateInput(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{0,4})?$/.test(normalized)) return null;
  const rate = Number(normalized);
  return Number.isFinite(rate) && rate > 0 && rate < 10_000 ? rate : null;
}

export function normalizeFinancialGoals(value: unknown): FinancialGoal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const id =
      typeof candidate.id === "string" ? candidate.id.slice(0, 120) : "";
    const name =
      typeof candidate.name === "string"
        ? candidate.name.trim().slice(0, 120)
        : "";
    const targetAmount = Number(candidate.targetAmount);
    const manualAmount = Number(candidate.manualAmount);
    if (!id || !name || !Number.isFinite(targetAmount) || targetAmount <= 0) {
      return [];
    }
    const linkedAccountIds = Array.isArray(candidate.linkedAccountIds)
      ? candidate.linkedAccountIds.flatMap((item) =>
          typeof item === "string" && item ? [item.slice(0, 100)] : [],
        )
      : [];
    const linkedSavingsIds = Array.isArray(candidate.linkedSavingsIds)
      ? candidate.linkedSavingsIds.flatMap((item) => {
          const idValue = Number(item);
          return Number.isFinite(idValue) && idValue > 0 ? [idValue] : [];
        })
      : [];
    const deadline =
      typeof candidate.deadline === "string" && candidate.deadline.length === 10
        ? candidate.deadline
        : undefined;
    const plan = candidate.contributionPlan;
    const validPlan =
      isRecord(plan) &&
      typeof plan.monthly === "number" &&
      Number.isSafeInteger(plan.monthly) &&
      plan.monthly > 0 &&
      typeof plan.annual === "number" &&
      plan.annual >= 0 &&
      plan.annual <= 100 &&
      typeof plan.firstMonth === "string" &&
      /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(plan.firstMonth)
        ? {
            monthly: plan.monthly,
            annual: plan.annual,
            firstMonth: plan.firstMonth,
          }
        : undefined;
    return [
      {
        ...(validPlan ? { contributionPlan: validPlan } : {}),
        id,
        name,
        type: GOAL_TYPES.has(candidate.type as FinancialGoalType)
          ? (candidate.type as FinancialGoalType)
          : "custom",
        targetAmount,
        currency: CURRENCIES.has(candidate.currency as FinanceCurrency)
          ? (candidate.currency as FinanceCurrency)
          : "VND",
        ...(deadline ? { deadline } : {}),
        linkedAccountIds: [...new Set(linkedAccountIds)],
        ...(typeof candidate.goalOwner === "string" &&
        candidate.goalOwner.trim()
          ? { goalOwner: candidate.goalOwner.trim().slice(0, 60) }
          : {}),
        ...(Array.isArray(candidate.excludedSavingsIds) &&
        candidate.excludedSavingsIds.length
          ? {
              excludedSavingsIds: [
                ...new Set(
                  candidate.excludedSavingsIds.filter(
                    (id) => Number.isSafeInteger(id) && id > 0,
                  ),
                ),
              ],
            }
          : {}),
        ...(typeof candidate.autoOwner === "string" &&
        candidate.autoOwner.trim()
          ? { autoOwner: candidate.autoOwner.trim().slice(0, 60) }
          : {}),
        linkedSavingsIds: [...new Set(linkedSavingsIds)],
        manualAmount:
          Number.isFinite(manualAmount) && manualAmount > 0 ? manualAmount : 0,
        createdAt:
          typeof candidate.createdAt === "string"
            ? candidate.createdAt.slice(0, 40)
            : new Date(0).toISOString(),
      },
    ];
  });
}

export function convertCurrency(
  amount: number,
  from: FinanceCurrency,
  to: FinanceCurrency,
  settings: ExchangeRateSettings,
) {
  if (from === to) return amount;
  const rate = Math.max(0.000001, settings.krwToVndRate);
  return from === "KRW" ? amount * rate : amount / rate;
}

export function calculateNetWorth(
  finance: FinanceState,
  savingsValueVnd: number,
  settings: ExchangeRateSettings,
  prosperityValueVnd = 0,
): NetWorthSnapshot {
  const totals = calculateTotalsByCurrency(finance);
  const liquidInBase =
    convertCurrency(totals.KRW, "KRW", settings.baseCurrency, settings) +
    convertCurrency(totals.VND, "VND", settings.baseCurrency, settings);
  const savingsInBase = convertCurrency(
    savingsValueVnd,
    "VND",
    settings.baseCurrency,
    settings,
  );
  const prosperityInBase = convertCurrency(
    prosperityValueVnd,
    "VND",
    settings.baseCurrency,
    settings,
  );
  return {
    accountKrw: totals.KRW,
    accountVnd: totals.VND,
    baseCurrency: settings.baseCurrency,
    liquidInBase,
    prosperityInBase,
    savingsInBase,
    totalInBase: liquidInBase + savingsInBase + prosperityInBase,
  };
}

// Convert old goals for display without rewriting stored amounts on load.
export function goalInVnd(
  goal: FinancialGoal,
  settings: ExchangeRateSettings,
): FinancialGoal {
  if (goal.currency === "VND") return goal;
  const toVnd = (value: number) =>
    Math.round(convertCurrency(value, goal.currency, "VND", settings));
  return {
    ...goal,
    currency: "VND",
    targetAmount: Math.max(1, toVnd(goal.targetAmount)),
    manualAmount: toVnd(goal.manualAmount),
  };
}

export function calculateFinancialGoalProgress(
  storedGoal: FinancialGoal,
  savingsSources: GoalSavingsSource[],
  settings: ExchangeRateSettings,
): FinancialGoalProgress {
  const goal = goalInVnd(storedGoal, settings);

  const savingsValue = savingsSources.reduce((sum, item) => {
    if (!matchesGoal(goal, item)) return sum;
    return sum + item.currentValueVnd;
  }, 0);
  const currentAmount = savingsValue + goal.manualAmount;
  return {
    currentAmount,
    manualAmount: goal.manualAmount,
    percentage: Math.min(
      100,
      Math.max(0, (currentAmount / goal.targetAmount) * 100),
    ),
    remaining: Math.max(0, goal.targetAmount - currentAmount),
    savingsValue,
  };
}

export function goalSearchKey(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[.,\s]/g, "");
}

export function matchesGoalSource(item: GoalSavingsSource, query: string) {
  const term = goalSearchKey(query);
  return (
    !term ||
    [item.name, item.bankName ?? "", String(item.amount ?? "")].some((value) =>
      goalSearchKey(value).includes(term),
    )
  );
}

export function selectGoalSources(
  current: number[],
  ids: number[],
  checked: boolean,
) {
  const selected = new Set(current);
  for (const id of ids) {
    if (checked) selected.add(id);
    else selected.delete(id);
  }
  return [...selected];
}

export function matchesGoal(goal: FinancialGoal, item: GoalSavingsSource) {
  if (goal.autoOwner)
    return (
      goal.autoOwner === item.owner &&
      !goal.excludedSavingsIds?.includes(item.id)
    );
  return (
    (!goal.goalOwner || goal.goalOwner === (item.owner || ":none:")) &&
    goal.linkedSavingsIds.includes(item.id)
  );
}

// Resolve old overlapping records for display without rewriting the original goals.
// Explicit links take priority, then the oldest goal wins.
export function allocateSources(
  goals: FinancialGoal[],
  sources: GoalSavingsSource[],
) {
  const sorted = [...goals].sort(
    (a, b) =>
      Number(!!a.autoOwner) - Number(!!b.autoOwner) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
  const assignment = new Map<number, FinancialGoal>();
  for (const source of sources) {
    const match = sorted.find((goal) => matchesGoal(goal, source));
    if (match) assignment.set(source.id, match);
  }
  return assignment;
}

export function ownerOfGoal(goal: FinancialGoal, sources: GoalSavingsSource[]) {
  if (goal.autoOwner || goal.goalOwner) return goal.autoOwner || goal.goalOwner;
  const names = new Set(
    sources
      .filter((i) => goal.linkedSavingsIds.includes(i.id))
      .map((i) => i.owner || ":none:"),
  );
  return names.size === 1 ? [...names][0] : undefined;
}

export function linkConflict(
  goal: FinancialGoal,
  goals: FinancialGoal[],
  sources: GoalSavingsSource[],
) {
  const other = goals.filter((g) => g.id !== goal.id);
  if (goal.autoOwner && other.some((g) => g.autoOwner === goal.autoOwner))
    return true;
  const assigned = allocateSources(goals, sources);
  return sources.some(
    (i) =>
      matchesGoal(goal, i) &&
      assigned.has(i.id) &&
      assigned.get(i.id)?.id !== goal.id,
  );
}
