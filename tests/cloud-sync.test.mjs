import assert from "node:assert/strict";
import test from "node:test";

import {
  appendSafetySnapshot,
  createBackupPayload,
  displayBackupLabel,
  createSafetySnapshot,
  hasMeaningfulAppState,
  normalizeSafetySnapshots,
  parseBackupPayload,
  SAFETY_SNAPSHOT_LIMIT,
} from "../lib/app-state.ts";
import { createDefaultFinanceState } from "../lib/finance.ts";
import { DEFAULT_EXCHANGE_SETTINGS } from "../lib/planning.ts";
import { isNewerCloudUpdate } from "../lib/supabase-rest.ts";

function createCore() {
  return {
    savings: [],
    prosperity: [],
    interestRates: [9, 8.5, 8, 7.5, 7, 6.5, 6],
    cashLedger: [],
    finance: createDefaultFinanceState(),
    goal: {
      monthlyInterest: "",
      interestRate: "",
      monthlyContribution: "",
    },
    exchange: { ...DEFAULT_EXCHANGE_SETTINGS },
    financialGoals: [],
  };
}

test("accepts the first valid realtime database timestamp", () => {
  assert.equal(
    isNewerCloudUpdate("", "2026-07-15T01:00:00.000Z"),
    true,
  );
});

test("only accepts realtime rows newer than the currently applied row", () => {
  const current = "2026-07-15T01:00:00.000Z";

  assert.equal(
    isNewerCloudUpdate(current, "2026-07-15T01:00:00.001Z"),
    true,
  );
  assert.equal(
    isNewerCloudUpdate(current, "2026-07-15T00:59:59.999Z"),
    false,
  );
  assert.equal(isNewerCloudUpdate(current, current), false);
});

test("rejects invalid realtime timestamps", () => {
  assert.equal(isNewerCloudUpdate("", ""), false);
  assert.equal(isNewerCloudUpdate("", "not-a-date"), false);
});

test("full backup payload preserves every application data section", () => {
  const core = createCore();
  core.savings.push({
    id: 1,
    name: "Tích lũy linh hoạt",
    amount: 10_000_000,
    interestRate: 6,
    term: 0,
    termType: "open-ended",
    startDate: "2026-07-01",
    maturityDate: "",
    interest: 0,
    tax: 0,
    interestAfterTax: 0,
    totalAmount: 10_000_000,
    history: [],
    maturityInstruction: "return",
    status: "active",
  });
  core.finance.accounts[0].openingBalance = 1_000_000;
  core.finance.accounts[0].archived = true;
  core.finance.accounts[0].includeInNetWorth = false;
  const payload = createBackupPayload(
    core,
    [],
    "2026-07-17T08:00:00.000Z",
  );
  const parsed = parseBackupPayload(payload);

  assert.ok(parsed);
  assert.equal(parsed.exportedAt, "2026-07-17T08:00:00.000Z");
  assert.equal(parsed.savings.length, 1);
  assert.equal(parsed.savings[0].termType, "open-ended");
  assert.equal(parsed.savings[0].maturityDate, "");
  assert.deepEqual(parsed.prosperity, []);
  assert.deepEqual(parsed.cashLedger, []);
  assert.equal(parsed.finance.accounts[0].openingBalance, 1_000_000);
  assert.equal(parsed.finance.accounts[0].archived, true);
  assert.equal(parsed.finance.accounts[0].includeInNetWorth, false);
  assert.deepEqual(parsed.financialGoals, []);
  assert.deepEqual(parsed.versionHistory, []);
});

test("safety snapshots keep meaningful data, deduplicate, and retain seven versions", () => {
  const emptyCore = createCore();
  assert.equal(hasMeaningfulAppState(emptyCore), false);

  const meaningfulCore = createCore();
  meaningfulCore.finance.accounts[0].openingBalance = 1_000_000;
  assert.equal(hasMeaningfulAppState(meaningfulCore), true);

  const first = createSafetySnapshot(
    meaningfulCore,
    "Trước khi đồng bộ",
    "2026-07-17T08:00:00.000Z",
  );
  let snapshots = appendSafetySnapshot([], first);
  snapshots = appendSafetySnapshot(snapshots, {
    ...first,
    id: "duplicate",
  });
  assert.equal(snapshots.length, 1);

  for (let index = 1; index <= 9; index += 1) {
    snapshots = appendSafetySnapshot(
      snapshots,
      createSafetySnapshot(
        {
          ...meaningfulCore,
          goal: { ...meaningfulCore.goal, monthlyInterest: String(index) },
        },
        `Bản sao ${index}`,
        `2026-07-${String(17 + index).padStart(2, "0")}T08:00:00.000Z`,
      ),
    );
  }

  assert.equal(snapshots.length, SAFETY_SNAPSHOT_LIMIT);
  assert.equal(snapshots.at(-1).label, "Bản sao 9");
  assert.equal(
    normalizeSafetySnapshots([...snapshots.slice(0, 6), {}]).length,
    6,
  );
});

test("restoring a legacy backup preserves archived deposits without creating transactions", () => {
  const core = createCore();
  core.prosperity.push({
    id: "old", name: "Sổ cũ", amount: 5000000, annualInterestRate: 6,
    termWeeks: 4, startDate: "2026-07-01", status: "growing",
    fundingAccountId: core.finance.accounts[0].id,
  });
  const restored = parseBackupPayload(createBackupPayload(core, []));
  assert.equal(restored.prosperity[0].amount, 5000000);
  assert.deepEqual(restored.finance.transactions, []);
  assert.equal(displayBackupLabel("Cập nhật thu chi"), "Bản lưu trước đây");
  assert.equal(displayBackupLabel("Cập nhật mục tiêu"), "Cập nhật mục tiêu");
});

import { queueGoals, resumeGoals, acknowledgeGoals, confirmGoalWrite } from "../lib/goal-changes.ts";
import { matchesGoalSource, goalSearchKey, selectGoalSources } from "../lib/planning.ts";
import { createCloudAppState, parseCloudAppState } from "../lib/app-state.ts";

function memoryStore() {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k,v) => data.set(k,v),
    removeItem: k => data.delete(k),
  };
}
const sampleGoal = {id:"one",name:"Gia đình",currency:"VND",type:"home",
  linkedSavingsIds:[11,12],linkedAccountIds:[],targetAmount:50000000,createdAt:"2026-12-23T00:00:00Z"};

test("reload before cloud write recovers the correct user's goals and linked deposits", () => {
  const store = memoryStore();
  queueGoals(store,"a",[],[sampleGoal]);
  assert.deepEqual(resumeGoals(store,"b",[]),{goals:[],status:"saved"});
  const result = resumeGoals(store,"a",[]);
  assert.equal(result.status,"retry");
  assert.deepEqual(result.goals,[sampleGoal]);
  const state = createCloudAppState({...createCore(), financialGoals:result.goals}, []);
  const remote = parseCloudAppState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(remote.financialGoals,[sampleGoal]);
  assert.equal(resumeGoals(store,"a",remote.financialGoals).status,"saved");
  assert.deepEqual(resumeGoals(store,"a",[]).goals,[]);
});

test("edits, stale acknowledgements, deletion and conflicting devices survive reload", () => {
  const store = memoryStore();
  const edited = {...sampleGoal, name:"Nhà mới"};
  queueGoals(store,"a",[sampleGoal],[edited]);
  acknowledgeGoals(store,"a",[sampleGoal]);
  assert.deepEqual(resumeGoals(store,"a",[sampleGoal]).goals,[edited]);
  assert.equal(resumeGoals(store,"a",[{...sampleGoal,name:"Khác"}]).status,"conflict");
  acknowledgeGoals(store,"a",[edited]);
  queueGoals(store,"a",[edited],[]);
  assert.deepEqual(resumeGoals(store,"a",[edited]),{goals:[],status:"retry"});
  acknowledgeGoals(store,"a",[]);
  assert.equal(resumeGoals(store,"a",[edited]).status,"saved");
});

test("search ignores accents, matches principal and preserves other selected groups", () => {
  const item = {name:"Tiền của Thuý",amount:1690000,bankName:"Ngân hàng Đông"};
  assert.equal(goalSearchKey(item.name),goalSearchKey("Tiền của Thúy"));
  for (const q of ["thuy","TIEN CUA","1.690.000","dong"]) assert.ok(matchesGoalSource(item,q));
  assert.equal(matchesGoalSource(item,"Linh"),false);
  assert.deepEqual(selectGoalSources([1,2],[2,3],true),[1,2,3]);
  assert.deepEqual(selectGoalSources([1,2,3],[2,3],false),[1]);
});

test("a second quick edit can be resumed after the first write completes", () => {
  const store = memoryStore();
  const second = {...sampleGoal, linkedSavingsIds:[11,12,13]};
  queueGoals(store, "a", [], [sampleGoal]);
  queueGoals(store, "a", [sampleGoal], [second]);
  confirmGoalWrite(store, "a", [sampleGoal], [second]);
  assert.deepEqual(resumeGoals(store, "a", [sampleGoal]), {goals:[second],status:"retry"});
  confirmGoalWrite(store, "a", [second], [second]);
  assert.equal(resumeGoals(store, "a", [second]).status, "saved");
});

test("cloud v8 protects plan and exclusion fields and still reads previous snapshots",()=>{
 const plan={monthly:200000,annual:7.5,firstMonth:"2027-01"};
 const goal={...sampleGoal,autoOwner:"An",linkedSavingsIds:[],excludedSavingsIds:[12],contributionPlan:plan};
 const state=createCloudAppState({...createCore(),financialGoals:[goal]},[]);
 assert.equal(state.schemaVersion,8);
 assert.deepEqual(parseCloudAppState(JSON.parse(JSON.stringify(state))).financialGoals,[goal]);
 assert.deepEqual(parseCloudAppState({...state,schemaVersion:7,financialGoals:[sampleGoal]}).financialGoals,[sampleGoal]);
 assert.equal(parseCloudAppState({...state,schemaVersion:9}),null);
});

test("old cash entries cannot inflate goals after restore or cloud sync", () => {
  const core = {...createCore(), financialGoals:[{...sampleGoal, manualAmount:123456}]};
  assert.deepEqual(parseBackupPayload(createBackupPayload(core, [])).financialGoals,[sampleGoal]);
  assert.deepEqual(parseCloudAppState(createCloudAppState(core, [])).financialGoals,[sampleGoal]);
});
