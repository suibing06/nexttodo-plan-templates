// Checks every built-in template: task count 10–20, dependency count 15–40, acyclic, at least one
// non-critical task, and the critical path within ±20% of its target. Run with `npm run verify:templates`.
import { BUILTIN_TEMPLATES } from "../src/data/templates.ts";
import { schedule } from "../src/schedule.ts";

const targets: Record<string, number> = {
  thesis: 90,
  job: 60,
  moving: 14,
  travel: 30,
  kaoyan: 150,
  wedding: 120,
  fitness: 90,
  renovation: 90,
};
const today = "2026-12-17";
let bad = 0;
console.log("id          tasks  deps  cycle  critical  target  range(±20%)  non-critical");
for (const tpl of BUILTIN_TEMPLATES) {
  const result = schedule({
    tasks: tpl.tasks.map((task) => ({ key: task.key, duration: task.duration })),
    deps: tpl.deps,
    mode: "start",
    date: today,
    today,
  });
  const target = targets[tpl.id] ?? 0;
  const low = Math.ceil(target * 0.8);
  const high = Math.floor(target * 1.2);
  const cycle = result.ok ? "no" : result.error === "cycle" ? "YES" : result.error;
  const critical = result.ok ? result.criticalDays : 0;
  const nonCritical = result.ok ? tpl.tasks.length - result.criticalKeys.length : 0;
  const inRange = result.ok && critical >= target * 0.8 && critical <= target * 1.2;
  const ok = result.ok && tpl.tasks.length >= 10 && tpl.tasks.length <= 20 && tpl.deps.length >= 15 && tpl.deps.length <= 40 && nonCritical >= 1 && inRange && target > 0;
  if (!ok) bad += 1;
  console.log(
    `${tpl.id.padEnd(11)} ${String(tpl.tasks.length).padStart(5)} ${String(tpl.deps.length).padStart(5)}  ${cycle.padEnd(5)} ${String(critical).padStart(8)} ${String(target).padStart(7)}  ${String(low).padStart(4)}–${String(high).padEnd(4)}    ${String(nonCritical).padStart(2)}  ${ok ? "OK" : "FAIL"}`,
  );
}
if (bad) {
  console.error(`\n${bad} template(s) failed the checks`);
  process.exit(1);
}
console.log(`\nAll ${BUILTIN_TEMPLATES.length} templates OK.`);
