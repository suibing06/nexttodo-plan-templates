// "Create a template from a folder": read a folder and its subfolders, keep the tasks still to do
// (and the dependencies between them), and turn them into a template whose durations come from the dates.
import { subtreeIds } from "./board.ts";
import { MAX_DURATION, MAX_TASKS, MIN_DURATION, type Template, type TemplateTask } from "./model.ts";
import { diffDays } from "./schedule.ts";

export type FolderTask = {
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

export type FolderDep = { before: string; after: string };

export type FolderBuild =
  | { ok: true; template: Template; clampedOver: number; clampedUnder: number }
  | { ok: false; error: "missing" | "empty" | "tooMany" };

/**
 * Keys are the tasks' own IDs, so dependencies stay intact; durations are `due - start + 1`
 * (1 when a task has no start or no due), clamped into 1–90 days with a count of what was clamped.
 */
export function templateFromFolder(input: {
  folderId: string;
  folders: { id: string; parent_id: string | null }[];
  tasks: FolderTask[];
  deps: FolderDep[];
  id: string;
  folderName?: string;
}): FolderBuild {
  const folder = input.folders.find((entry) => entry.id === input.folderId);
  if (!folder) return { ok: false, error: "missing" };
  const name = (input.folderName ?? "").trim() || "文件夹";
  const scope = subtreeIds(input.folders, input.folderId);
  const inside = input.tasks.filter((task) => task.folder_id !== null && scope.has(task.folder_id));
  const open = inside.filter((task) => task.done_at === null && !task.dropped).sort((a, b) => a.number - b.number);
  if (!open.length) return { ok: false, error: "empty" };
  if (open.length > MAX_TASKS) return { ok: false, error: "tooMany" };
  const keys = new Set(open.map((task) => task.id));
  let clampedOver = 0;
  let clampedUnder = 0;
  const tasks: TemplateTask[] = open.map((task) => {
    const raw = task.start && task.due ? diffDays(task.start, task.due) + 1 : 1;
    let duration = raw;
    if (duration < MIN_DURATION) {
      duration = MIN_DURATION;
      if (raw < MIN_DURATION) clampedUnder += 1;
    } else if (duration > MAX_DURATION) {
      duration = MAX_DURATION;
      clampedOver += 1;
    }
    const note = task.description.trim().slice(0, 200);
    return { key: task.id, title: task.title, duration, ...(note ? { note } : {}) };
  });
  const deps: [string, string][] = [];
  const seen = new Set<string>();
  for (const dep of input.deps) {
    if (!keys.has(dep.before) || !keys.has(dep.after)) continue;
    const mark = `${dep.before}\u0000${dep.after}`;
    if (seen.has(mark)) continue;
    seen.add(mark);
    deps.push([dep.before, dep.after]);
  }
  return {
    ok: true,
    clampedOver,
    clampedUnder,
    template: {
      id: input.id,
      name: { zh: name, en: name },
      category: "project",
      summary: { zh: `来自文件夹「${name}」，共 ${open.length} 项`, en: `From folder “${name}”, ${open.length} tasks` },
      tasks,
      deps,
      origin: "folder",
    },
  };
}
