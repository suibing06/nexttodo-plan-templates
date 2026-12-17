// The In-progress board's arithmetic: which tasks belong to a project, what is done or overdue,
// and what the next critical task is. Pure functions over nt.data(); nothing stored but the project record.
import { diffDays, topoSort } from "./schedule.ts";

export type BoardTask = {
  id: string;
  number: number;
  folder_id: string | null;
  title: string;
  description: string;
  done_at: number | null;
  dropped: boolean;
  start: string | null;
  due: string | null;
};

export type BoardDep = { before: string; after: string };

export type NextCritical = { id: string; title: string; start: string | null; due: string | null };

export type BoardStats = {
  total: number;
  done: number;
  overdueCount: number;
  overdueSample: { id: string; title: string; due: string } | null;
  next: NextCritical | null;
};

/** `rootId` and every folder below it, following `parent_id` (any depth). */
export function subtreeIds(folders: { id: string; parent_id: string | null }[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parent_id !== null && ids.has(folder.parent_id) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** A task's length in days from its own dates; 1 when it has no start or no due. */
export function taskSpan(task: { start: string | null; due: string | null }): number {
  if (!task.start || !task.due) return 1;
  return Math.max(1, diffDays(task.start, task.due) + 1);
}

/** A task is finished when `done_at` is set: done, or given up (dropped). */
export const isDone = (task: { done_at: number | null }): boolean => task.done_at !== null;

/** Still to do: neither done nor given up. */
export const isOpen = (task: { done_at: number | null; dropped: boolean }): boolean => task.done_at === null && !task.dropped;

/**
 * The next critical task, recalculated from the project's unfinished tasks and their dependencies:
 * run the critical-path DP over the open tasks (duration = days from a task's own start to its due),
 * take the longest chain, and pick the task on it that starts earliest. Nothing is mapped from the
 * template that was applied, so edits to tasks, dates and dependencies are picked up on the next draw.
 */
export function nextCritical(tasks: BoardTask[], deps: BoardDep[]): NextCritical | null {
  const open = tasks.filter(isOpen);
  if (!open.length) return null;
  const byId = new Map(open.map((task) => [task.id, task]));
  const ids = new Set(byId.keys());
  const edges = deps.filter((dep) => ids.has(dep.before) && ids.has(dep.after));
  const { order } = topoSort(
    open.map((task) => ({ key: task.id, duration: taskSpan(task) })),
    edges.map((dep) => [dep.before, dep.after] as [string, string]),
  );
  const preds = new Map<string, string[]>();
  for (const dep of edges) {
    if (!preds.has(dep.after)) preds.set(dep.after, []);
    preds.get(dep.after)!.push(dep.before);
  }
  const length = new Map<string, number>();
  for (const id of order) {
    let longest = 0;
    for (const pre of preds.get(id) ?? []) longest = Math.max(longest, length.get(pre) ?? 0);
    length.set(id, taskSpan(byId.get(id)!) + longest);
  }
  // Longest chain; on ties the first in the task order (as the schedule engine picks its critical path).
  let tail: string | undefined;
  for (const id of order) {
    if (tail === undefined || (length.get(id) ?? 0) > (length.get(tail) ?? 0)) tail = id;
  }
  if (tail === undefined) {
    // Every unfinished task sits on a cycle: show the earliest starting one rather than nothing.
    const first = earliest(open);
    return first ? pick(first) : null;
  }
  const path: string[] = [];
  let at: string | undefined = tail;
  while (at !== undefined) {
    path.push(at);
    let best: string | undefined;
    let bestLength = 0;
    for (const pre of preds.get(at) ?? []) {
      const len = length.get(pre) ?? 0;
      if (len > bestLength) {
        bestLength = len;
        best = pre;
      }
    }
    at = best;
  }
  path.reverse();
  // The task on the chain that starts earliest; a task with no start goes last.
  let chosen: BoardTask | undefined;
  for (const id of path) {
    const task = byId.get(id)!;
    if (chosen === undefined) {
      chosen = task;
      continue;
    }
    if (task.start !== null && (chosen.start === null || task.start < chosen.start)) chosen = task;
  }
  return chosen ? pick(chosen) : null;
}

function pick(task: BoardTask): NextCritical {
  return { id: task.id, title: task.title, start: task.start, due: task.due };
}

function earliest(tasks: BoardTask[]): BoardTask | undefined {
  let best: BoardTask | undefined;
  for (const task of tasks) {
    if (best === undefined || (task.start !== null && (best.start === null || task.start < best.start))) best = task;
  }
  return best;
}

/** Counts for one project: finished (done_at set), overdue open tasks, and the next critical task. */
export function boardStats(tasks: BoardTask[], deps: BoardDep[], today: string): BoardStats {
  const done = tasks.filter(isDone).length;
  const overdue = tasks
    .filter((task) => isOpen(task) && task.due !== null && task.due < today)
    .sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : a.number - b.number));
  return {
    total: tasks.length,
    done,
    overdueCount: overdue.length,
    overdueSample: overdue.length ? { id: overdue[0].id, title: overdue[0].title, due: overdue[0].due! } : null,
    next: nextCritical(tasks, deps),
  };
}
