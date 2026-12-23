import { normalizeFinancialGoals, type FinancialGoal } from "./planning.ts";

type Pending = { base: FinancialGoal[]; next: FinancialGoal[] };
const key = (user: string) => "moneymind.pendingGoals.v1." + user;
const same = (a: FinancialGoal[], b: FinancialGoal[]) =>
  JSON.stringify(normalizeFinancialGoals(a)) === JSON.stringify(normalizeFinancialGoals(b));

function read(storage: Storage, user: string): Pending | null {
  try {
    const value = JSON.parse(storage.getItem(key(user)) ?? "null");
    if (!Array.isArray(value?.next) || !Array.isArray(value?.base)) return null;
    const base = normalizeFinancialGoals(value.base);
    const next = normalizeFinancialGoals(value.next);
    if (base.length !== value.base.length || next.length !== value.next.length) return null;
    return {base, next};
  } catch { return null; }
}

// Save before returning from the form event, including when removing the last goal.
export function queueGoals(storage: Storage, user: string, current: FinancialGoal[], next: FinancialGoal[]) {
  const pending = read(storage, user);
  const base = pending && same(pending.next, current) ? pending.base : current;
  storage.setItem(key(user), JSON.stringify({base, next}));
}

export function acknowledgeGoals(storage: Storage, user: string, saved: FinancialGoal[]) {
  const pending = read(storage, user);
  if (pending && same(pending.next, saved)) storage.removeItem(key(user));
}

export function resumeGoals(storage: Storage, user: string, remote: FinancialGoal[]) {
  const pending = read(storage, user);
  if (!pending || same(pending.next, remote)) {
    if (pending) acknowledgeGoals(storage, user, remote);
    return { goals: remote, status: "saved" as const };
  }
  return {
    goals: pending.next,
    status: same(pending.base, remote) ? "retry" as const : "conflict" as const,
  };
}

// A successful older request may finish after the user has edited the same goal again.
export function confirmGoalWrite(storage: Storage, user: string, saved: FinancialGoal[], current: FinancialGoal[]) {
  const pending = read(storage, user);
  if (!pending || !same(pending.next, current)) return;
  if (same(pending.next, saved)) {
    storage.removeItem(key(user));
  } else {
    storage.setItem(key(user), JSON.stringify({base: saved, next: pending.next}));
  }
}
