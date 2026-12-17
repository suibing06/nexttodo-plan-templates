// Self-tests for the scheduling engine: the exact numbers from the specification, the five behaviours asked for,
// and a check that the built-in templates are acyclic and their critical paths land near their targets.
// Run with: npm test  (node --test test/schedule.test.ts)
import test from "node:test";
import assert from "node:assert/strict";
import { addDays, schedule, type SchedDep, type SchedTask } from "../src/schedule.ts";
import { BUILTIN_TEMPLATES } from "../src/data/templates.ts";

const TODAY = "2026-12-17";

// The 10-task thesis fixture from the spec.
const fixtureTasks: SchedTask[] = [
  { key: "topic", duration: 2 },
  { key: "proposal", duration: 5 },
  { key: "lit", duration: 7 },
  { key: "survey", duration: 4 },
  { key: "kickoff_ppt", duration: 3 },
  { key: "data", duration: 10 },
  { key: "draft", duration: 9 },
  { key: "revise", duration: 5 },
  { key: "format", duration: 2 },
  { key: "final", duration: 3 },
];
const fixtureDeps: SchedDep[] = [
  ["topic", "proposal"],
  ["proposal", "lit"],
  ["proposal", "survey"],
  ["proposal", "kickoff_ppt"],
  ["lit", "data"],
  ["survey", "data"],
  ["data", "draft"],
  ["draft", "revise"],
  ["revise", "format"],
  ["format", "final"],
];

function pickFixture(keys: string[]): { tasks: SchedTask[]; deps: SchedDep[] } {
  const keep = new Set(keys);
  return {
    tasks: fixtureTasks.filter((task) => keep.has(task.key)),
    deps: fixtureDeps.filter(([before, after]) => keep.has(before) && keep.has(after)),
  };
}

function byKey(result: ReturnType<typeof schedule>) {
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("expected ok");
  return Object.fromEntries(result.items.map((item) => [item.key, `${item.start}→${item.due}`]));
}

test("addDays crosses months and years on the local calendar", () => {
  assert.equal(addDays("2026-12-17", 0), "2026-12-17");
  assert.equal(addDays("2026-12-17", 14), "2026-12-31");
  assert.equal(addDays("2026-12-17", 15), "2027-01-01");
  assert.equal(addDays("2027-01-28", -42), "2026-12-17");
});

test("fixture: forward from 2026-12-17 matches the spec to the day", () => {
  const result = schedule({ tasks: fixtureTasks, deps: fixtureDeps, mode: "start", date: "2026-12-17", today: TODAY });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.totalDays, 43);
  assert.equal(result.end, "2027-01-28");
  assert.equal(result.criticalDays, 43);
  assert.deepEqual(result.criticalKeys, ["topic", "proposal", "lit", "data", "draft", "revise", "format", "final"]);
  assert.deepEqual(byKey(result), {
    topic: "2026-12-17→2026-12-18",
    proposal: "2026-12-19→2026-12-23",
    lit: "2026-12-24→2026-12-30",
    survey: "2026-12-24→2026-12-27",
    kickoff_ppt: "2026-12-24→2026-12-26",
    data: "2026-12-31→2027-01-09",
    draft: "2027-01-10→2027-01-18",
    revise: "2027-01-19→2027-01-23",
    format: "2027-01-24→2027-01-25",
    final: "2027-01-26→2027-01-28",
  });
  // The survey has 3 days of float: its due is 3 days before data starts.
  assert.equal(result.items.find((item) => item.key === "survey")!.critical, false);
  assert.equal(result.items.find((item) => item.key === "lit")!.critical, true);
});

test("fixture: unticking 文献综述 gives 40 days and reroutes the critical path through 问卷", () => {
  const { tasks, deps } = pickFixture(fixtureTasks.map((t) => t.key).filter((key) => key !== "lit"));
  const result = schedule({ tasks, deps, mode: "start", date: "2026-12-17", today: TODAY });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.totalDays, 40);
  assert.equal(result.end, "2027-01-25");
  assert.equal(result.criticalDays, 40);
  assert.deepEqual(result.criticalKeys, ["topic", "proposal", "survey", "data", "draft", "revise", "format", "final"]);
  assert.equal(byKey(result).data, "2026-12-28→2027-01-06");
  assert.equal(byKey(result).draft, "2027-01-07→2027-01-15");
  assert.equal(byKey(result).final, "2027-01-23→2027-01-25");
  assert.equal(result.items.some((item) => item.key === "lit"), false);
});

test("fixture: deadline 2027-01-28 starts exactly on 2026-12-17", () => {
  const result = schedule({ tasks: fixtureTasks, deps: fixtureDeps, mode: "deadline", date: "2027-01-28", today: TODAY });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.latestStart, "2026-12-17");
  assert.equal(result.anchor, "2026-12-17");
  assert.equal(result.target, "2027-01-28");
  assert.equal(result.end, "2027-01-28");
  assert.equal(result.late, false);
  assert.equal(result.lateDays, 0);
  assert.equal(result.totalDays, 43);
  assert.deepEqual(byKey(result), byKey(schedule({ tasks: fixtureTasks, deps: fixtureDeps, mode: "start", date: "2026-12-17", today: TODAY })));
});

test("fixture: deadline 2027-01-10 is 18 days late and lays out from today", () => {
  const result = schedule({ tasks: fixtureTasks, deps: fixtureDeps, mode: "deadline", date: "2027-01-10", today: TODAY });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.latestStart, "2026-11-29");
  assert.equal(result.late, true);
  assert.equal(result.lateDays, 18);
  assert.equal(result.anchor, "2026-12-17");
  assert.equal(result.end, "2027-01-28");
  assert.equal(result.totalDays, 43);
});

test("linear chain: each task starts the day after the one before", () => {
  const result = schedule({
    tasks: [
      { key: "a", duration: 3 },
      { key: "b", duration: 2 },
      { key: "c", duration: 1 },
    ],
    deps: [
      ["a", "b"],
      ["b", "c"],
    ],
    mode: "start",
    date: "2026-01-01",
    today: "2026-01-01",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(byKey(result), { a: "2026-01-01→2026-01-03", b: "2026-01-04→2026-01-05", c: "2026-01-06→2026-01-06" });
  assert.equal(result.totalDays, 6);
  assert.equal(result.criticalDays, 6);
  assert.deepEqual(result.criticalKeys, ["a", "b", "c"]);
});

test("parallel fork: the longer branch is critical, the shorter one floats", () => {
  const result = schedule({
    tasks: [
      { key: "a", duration: 2 },
      { key: "b", duration: 3 },
      { key: "c", duration: 1 },
      { key: "d", duration: 2 },
    ],
    deps: [
      ["a", "b"],
      ["a", "c"],
      ["b", "d"],
      ["c", "d"],
    ],
    mode: "start",
    date: "2026-01-01",
    today: "2026-01-01",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(byKey(result), {
    a: "2026-01-01→2026-01-02",
    b: "2026-01-03→2026-01-05",
    c: "2026-01-03→2026-01-03",
    d: "2026-01-06→2026-01-07",
  });
  assert.equal(result.totalDays, 7);
  assert.deepEqual(result.criticalKeys, ["a", "b", "d"]);
  assert.equal(result.items.find((item) => item.key === "c")!.critical, false);
});

test("cycle: reports the keys on the loop and refuses to schedule", () => {
  const result = schedule({
    tasks: [
      { key: "a", duration: 1 },
      { key: "b", duration: 1 },
      { key: "c", duration: 1 },
    ],
    deps: [
      ["a", "b"],
      ["b", "c"],
      ["c", "a"],
    ],
    mode: "start",
    date: "2026-01-01",
    today: "2026-01-01",
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.error, "cycle");
  for (const key of ["a", "b", "c"]) assert.ok(result.keys.includes(key), `cycle should mention ${key}`);
});

test("empty selection and missing dependency keys are refused", () => {
  const empty = schedule({ tasks: [], deps: [], mode: "start", date: TODAY, today: TODAY });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.error, "empty");
  const missing = schedule({
    tasks: [{ key: "a", duration: 1 }],
    deps: [["a", "ghost"]],
    mode: "start",
    date: TODAY,
    today: TODAY,
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.error, "missing");
    assert.deepEqual(missing.keys, ["ghost"]);
  }
});

test("built-in templates: 8 sets, 10–20 tasks, 15–40 dependencies, acyclic, a parallel branch, critical path near target", () => {
  const targets: Record<string, number> = { thesis: 90, job: 60, moving: 14, travel: 30, kaoyan: 150, wedding: 120, fitness: 90, renovation: 90 };
  assert.deepEqual(
    BUILTIN_TEMPLATES.map((tpl) => tpl.id).sort(),
    ["fitness", "job", "kaoyan", "moving", "renovation", "thesis", "travel", "wedding"],
  );
  for (const tpl of BUILTIN_TEMPLATES) {
    const tasks = tpl.tasks.map((task) => ({ key: task.key, duration: task.duration }));
    const result = schedule({ tasks, deps: tpl.deps, mode: "start", date: TODAY, today: TODAY });
    assert.equal(result.ok, true, `${tpl.id} should schedule`);
    if (!result.ok) continue;
    assert.ok(tpl.tasks.length >= 10 && tpl.tasks.length <= 20, `${tpl.id} has ${tpl.tasks.length} tasks`);
    assert.ok(tpl.deps.length >= 15 && tpl.deps.length <= 40, `${tpl.id} has ${tpl.deps.length} deps`);
    assert.equal(result.criticalDays, result.totalDays, `${tpl.id} critical days equal total days`);
    const target = targets[tpl.id];
    assert.ok(
      result.criticalDays >= target * 0.8 && result.criticalDays <= target * 1.2,
      `${tpl.id} critical path ${result.criticalDays} should be within 20% of ${target}`,
    );
    // At least one task is off the critical path, so the plan has a parallel branch.
    assert.ok(result.criticalKeys.length < tpl.tasks.length, `${tpl.id} should have a non-critical branch`);
    const keys = new Set(tpl.tasks.map((task) => task.key));
    assert.equal(keys.size, tpl.tasks.length, `${tpl.id} keys are unique`);
    for (const [before, after] of tpl.deps) {
      assert.ok(keys.has(before) && keys.has(after), `${tpl.id} dep ${before}→${after}`);
    }
    for (const key of result.criticalKeys) assert.ok(keys.has(key));
    for (const task of tpl.tasks) {
      assert.ok(Number.isInteger(task.duration) && task.duration >= 1 && task.duration <= 90, `${tpl.id}.${task.key} duration`);
      assert.ok(task.title.trim().length > 0 && task.title.length <= 40, `${tpl.id}.${task.key} title`);
    }
  }
  const counts = Object.fromEntries(BUILTIN_TEMPLATES.map((tpl) => [tpl.id, tpl.tasks.length]));
  assert.equal(counts.thesis, 18);
  assert.equal(counts.job, 14);
  assert.equal(counts.moving, 10);
  assert.equal(counts.travel, 12);
  assert.equal(counts.kaoyan, 20);
  assert.equal(counts.wedding, 18);
  assert.equal(counts.fitness, 13);
  assert.equal(counts.renovation, 18);
});
