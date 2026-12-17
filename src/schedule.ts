// The scheduling engine: pure functions over a template's tasks (key, duration) and dependencies [before, after].
// Forward from a start date, backward from a deadline, with the critical path. No `nt` here, so it can be tested alone.

export type SchedMode = "start" | "deadline";
export type SchedTask = { key: string; duration: number };
export type SchedDep = [string, string];

export type SchedItem = { key: string; start: string; due: string; duration: number; critical: boolean };

export type ScheduleError = { ok: false; error: "empty" | "cycle" | "missing" | "invalid"; keys: string[]; message: string };

export type ScheduleOk = {
  ok: true;
  mode: SchedMode;
  /** The day the schedule actually starts from. */
  anchor: string;
  /** The day the last task finishes. */
  end: string;
  totalDays: number;
  criticalKeys: string[];
  criticalDays: number;
  /** In the template's own task order. */
  items: SchedItem[];
  /** Deadline mode only: the target date asked for. */
  target?: string;
  /** Deadline mode only: the latest day to start and still finish on target. */
  latestStart?: string;
  /** Deadline mode only: days the latest start has already passed (0 when not late). */
  lateDays: number;
  late: boolean;
};

export type ScheduleResult = ScheduleOk | ScheduleError;

const pad2 = (n: number) => String(n).padStart(2, "0");

/** A local date as `YYYY-MM-DD`. Never through toISOString, which is UTC. */
export const ymd = (date: Date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

export const todayLocal = () => ymd(new Date());

/** `date` plus `days`, at noon so that a change of clocks doesn't move it to another day. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return ymd(new Date(year, month - 1, day + days, 12));
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function diffDays(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Stable topological order (Kahn, original order among ready tasks); `cycle` lists the keys of one cycle when there is one. */
export function topoSort(tasks: SchedTask[], deps: SchedDep[]): { order: string[]; cycle: string[] } {
  const keys = tasks.map((task) => task.key);
  const known = new Set(keys);
  const indeg = new Map<string, number>();
  const next = new Map<string, string[]>();
  for (const key of keys) {
    indeg.set(key, 0);
    next.set(key, []);
  }
  for (const [before, after] of deps) {
    if (!known.has(before) || !known.has(after)) continue;
    next.get(before)!.push(after);
    indeg.set(after, indeg.get(after)! + 1);
  }
  const order: string[] = [];
  const done = new Set<string>();
  while (order.length < keys.length) {
    const ready = keys.find((key) => !done.has(key) && indeg.get(key) === 0);
    if (ready === undefined) break;
    done.add(ready);
    order.push(ready);
    for (const after of next.get(ready)!) indeg.set(after, indeg.get(after)! - 1);
  }
  if (order.length === keys.length) return { order, cycle: [] };
  // One cycle among what is left: walk edges between leftovers with a DFS stack.
  const left = new Set(keys.filter((key) => !done.has(key)));
  const color = new Map<string, number>();
  const stack: string[] = [];
  let cycle: string[] = [];
  const walk = (key: string): boolean => {
    color.set(key, 1);
    stack.push(key);
    for (const after of next.get(key) ?? []) {
      if (!left.has(after)) continue;
      if (color.get(after) === 1) {
        cycle = stack.slice(stack.indexOf(after)).concat(after);
        return true;
      }
      if (!color.get(after) && walk(after)) return true;
    }
    stack.pop();
    color.set(key, 2);
    return false;
  };
  for (const key of keys) {
    if (left.has(key) && !color.get(key) && walk(key)) break;
  }
  if (!cycle.length && left.size) cycle = [...left];
  return { order, cycle };
}

/** The whole schedule for one template (already filtered to the tasks ticked), at a start date or a deadline. */
export function schedule(input: {
  tasks: SchedTask[];
  deps: SchedDep[];
  mode: SchedMode;
  /** Start date for `start`; the target deadline for `deadline`. */
  date: string;
  /** The day to count from when a deadline has already passed; default today. */
  today?: string;
}): ScheduleResult {
  const today = input.today ?? todayLocal();
  const { tasks, mode, date } = input;
  if (!tasks.length) return { ok: false, error: "empty", keys: [], message: "没有勾选任何任务" };
  for (const task of tasks) {
    if (!Number.isInteger(task.duration) || task.duration < 1 || task.duration > 90) {
      return { ok: false, error: "invalid", keys: [task.key], message: `“${task.key}”的工期必须是 1–90 的整数天` };
    }
  }
  const keySet = new Set(tasks.map((task) => task.key));
  const missing = [...new Set(input.deps.flat().filter((key) => !keySet.has(key)))];
  if (missing.length) {
    return { ok: false, error: "missing", keys: missing, message: `依赖引用了不存在的任务：${missing.join("、")}` };
  }
  const { order, cycle } = topoSort(tasks, input.deps);
  if (cycle.length) return { ok: false, error: "cycle", keys: cycle, message: `有循环依赖：${cycle.join(" → ")}` };
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const preds = new Map<string, string[]>();
  for (const [before, after] of input.deps) {
    if (!preds.has(after)) preds.set(after, []);
    preds.get(after)!.push(before);
  }
  const forward = (anchor: string) => {
    const start = new Map<string, string>();
    const due = new Map<string, string>();
    for (const key of order) {
      let day = anchor;
      for (const before of preds.get(key) ?? []) {
        const next = addDays(due.get(before)!, 1);
        if (next > day) day = next;
      }
      start.set(key, day);
      due.set(key, addDays(day, byKey.get(key)!.duration - 1));
    }
    return { start, due };
  };
  // totalDays does not depend on the anchor: do one forward pass from today to measure the chain.
  const measure = forward(today);
  let last = today;
  for (const key of order) {
    const due = measure.due.get(key)!;
    if (due > last) last = due;
  }
  const totalDays = Math.abs(diffDays(today, last)) + 1;

  let anchor: string;
  let target: string | undefined;
  let latestStart: string | undefined;
  let lateDays = 0;
  if (mode === "deadline") {
    target = date;
    latestStart = addDays(date, -(totalDays - 1));
    if (latestStart >= today) {
      anchor = latestStart;
    } else {
      // Already too late: lay the plan out from today rather than putting tasks in the past.
      anchor = today;
      lateDays = diffDays(latestStart, today);
    }
  } else {
    anchor = date;
  }
  const run = anchor === today ? measure : forward(anchor);

  // Critical path: L(t) = duration(t) + max(0, max L(predecessors)), longest first in the template's order.
  const length = new Map<string, number>();
  for (const key of order) {
    let longest = 0;
    for (const before of preds.get(key) ?? []) longest = Math.max(longest, length.get(before) ?? 0);
    length.set(key, byKey.get(key)!.duration + longest);
  }
  let tail = order[0];
  for (const key of order) if ((length.get(key) ?? 0) > (length.get(tail) ?? 0)) tail = key;
  const criticalDays = length.get(tail)!;
  const path: string[] = [];
  let at: string | undefined = tail;
  while (at !== undefined) {
    path.push(at);
    let pick: string | undefined;
    let best = 0;
    for (const before of preds.get(at) ?? []) {
      const len = length.get(before) ?? 0;
      if (len > best) {
        best = len;
        pick = before;
      }
    }
    at = pick;
  }
  path.reverse();
  const critical = new Set(path);
  let end = anchor;
  const items: SchedItem[] = tasks.map((task) => {
    const start = run.start.get(task.key)!;
    const due = run.due.get(task.key)!;
    if (due > end) end = due;
    return { key: task.key, start, due, duration: task.duration, critical: critical.has(task.key) };
  });
  return {
    ok: true,
    mode,
    anchor,
    end,
    totalDays,
    criticalKeys: path,
    criticalDays,
    items,
    lateDays,
    late: lateDays > 0,
    ...(target !== undefined ? { target } : {}),
    ...(latestStart !== undefined ? { latestStart } : {}),
  };
}
