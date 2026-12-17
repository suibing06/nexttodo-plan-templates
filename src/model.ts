// The template data model, validation, and the plugin's own storage (myTemplates, projects).
import type { Json } from "@nexttodo/plugin";
import { topoSort } from "./schedule.ts";

export type Category = "study" | "work" | "life" | "project";
export type Localized = { zh: string; en: string };
export type Origin = "new" | "copy" | "import" | "folder";

export type TemplateTask = { key: string; title: string; note?: string; duration: number };

export type Template = {
  id: string;
  name: Localized;
  category: Category;
  summary: Localized;
  tasks: TemplateTask[];
  deps: [string, string][];
  /** Only on "my" templates: how it came about. */
  origin?: Origin;
};

export type Project = {
  id: string;
  name: string;
  folderId: string;
  templateId: string;
  mode: "start" | "deadline";
  date: string;
  createdAt: number;
};

export const CATEGORIES: Category[] = ["study", "work", "life", "project"];
export const KEYS = { myTemplates: "myTemplates", projects: "projects" } as const;

export const MAX_NAME = 40;
export const MAX_SUMMARY = 60;
export const MAX_TASKS = 100;
export const MAX_KEY = 64;
export const MAX_TASK_TITLE = 200;
export const MIN_DURATION = 1;
export const MAX_DURATION = 90;
export const MAX_FOLDER_NAME = 100;

export type TemplateIssue =
  | { code: "notObject" }
  | { code: "noTasks" }
  | { code: "tooManyTasks"; max: number }
  | { code: "badTask"; index: number; reason: "key" | "title" | "duration" | "duplicate"; key?: string }
  | { code: "badDeps"; index: number; reason: "shape" | "missing"; key?: string }
  | { code: "cycle"; keys: string[] };

function localized(value: unknown, fallback: string, max: number): Localized {
  let zh = "";
  let en = "";
  if (typeof value === "string") {
    zh = value.trim();
  } else if (value && typeof value === "object" && !Array.isArray(value)) {
    const source = value as Record<string, unknown>;
    if (typeof source.zh === "string") zh = source.zh.trim();
    if (typeof source.en === "string") en = source.en.trim();
  }
  if (!zh) zh = en || fallback;
  if (!en) en = zh;
  return { zh: zh.slice(0, max), en: en.slice(0, max) };
}

/**
 * Reads a template body (from a stored entry, a paste, or the editor) into a clean Template. Lenient about name,
 * summary, category and extra fields; strict about tasks, durations, dependencies and cycles.
 */
export function validateTemplateBody(
  raw: unknown,
  id: string,
  origin?: Origin,
  fallbackName = "未命名模板",
): { template: Template | null; issues: TemplateIssue[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { template: null, issues: [{ code: "notObject" }] };
  const source = raw as Record<string, unknown>;
  const name = localized(source.name, fallbackName, MAX_NAME);
  const summary = localized(source.summary, "", MAX_SUMMARY);
  const category: Category = CATEGORIES.includes(source.category as Category) ? (source.category as Category) : "project";
  const issues: TemplateIssue[] = [];
  const rawTasks = Array.isArray(source.tasks) ? source.tasks : [];
  if (!rawTasks.length) issues.push({ code: "noTasks" });
  if (rawTasks.length > MAX_TASKS) issues.push({ code: "tooManyTasks", max: MAX_TASKS });
  const tasks: TemplateTask[] = [];
  const seen = new Set<string>();
  rawTasks.slice(0, MAX_TASKS).forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      issues.push({ code: "badTask", index, reason: "title" });
      return;
    }
    const task = entry as Record<string, unknown>;
    const key = typeof task.key === "string" ? task.key.trim() : "";
    const title = typeof task.title === "string" ? task.title.trim() : "";
    const duration = typeof task.duration === "number" ? task.duration : Number.NaN;
    if (!key || key.length > MAX_KEY) return void issues.push({ code: "badTask", index, reason: "key" });
    if (seen.has(key)) return void issues.push({ code: "badTask", index, reason: "duplicate", key });
    if (!title || title.length > MAX_TASK_TITLE) return void issues.push({ code: "badTask", index, reason: "title" });
    if (!Number.isInteger(duration) || duration < MIN_DURATION || duration > MAX_DURATION) {
      return void issues.push({ code: "badTask", index, reason: "duration" });
    }
    seen.add(key);
    const note = typeof task.note === "string" && task.note.trim() ? task.note.trim().slice(0, 200) : undefined;
    tasks.push({ key, title, duration, ...(note ? { note } : {}) });
  });
  const deps: [string, string][] = [];
  if (source.deps !== undefined && !Array.isArray(source.deps)) {
    issues.push({ code: "badDeps", index: 0, reason: "shape" });
  } else {
    const rawDeps = (source.deps as unknown[] | undefined) ?? [];
    rawDeps.forEach((entry, index) => {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" || typeof entry[1] !== "string") {
        issues.push({ code: "badDeps", index, reason: "shape" });
        return;
      }
      const [before, after] = entry as [string, string];
      if (!seen.has(before)) {
        issues.push({ code: "badDeps", index, reason: "missing", key: before });
        return;
      }
      if (!seen.has(after)) {
        issues.push({ code: "badDeps", index, reason: "missing", key: after });
        return;
      }
      deps.push([before, after]);
    });
  }
  if (issues.length) return { template: null, issues };
  const uniqueDeps: [string, string][] = [];
  const depSeen = new Set<string>();
  for (const pair of deps) {
    const mark = `${pair[0]}\u0000${pair[1]}`;
    if (depSeen.has(mark)) continue;
    depSeen.add(mark);
    uniqueDeps.push(pair);
  }
  const { cycle } = topoSort(
    tasks.map((task) => ({ key: task.key, duration: task.duration })),
    uniqueDeps,
  );
  if (cycle.length) return { template: null, issues: [{ code: "cycle", keys: cycle }] };
  return {
    template: { id, name, category, summary, tasks, deps: uniqueDeps, ...(origin ? { origin } : {}) },
    issues: [],
  };
}

/** The template JSON shown for copying or saving as a file: no origin, and every field of the public Template shape. */
export function exportTemplate(template: Template) {
  return {
    id: template.id,
    name: template.name,
    category: template.category,
    summary: template.summary,
    tasks: template.tasks,
    deps: template.deps,
  };
}

const isOrigin = (value: unknown): value is Origin => value === "new" || value === "copy" || value === "import" || value === "folder";

/** The user's own templates kept in storage; unreadable entries are skipped, never thrown. */
export async function readMyTemplates(): Promise<Template[]> {
  let raw: unknown;
  try {
    raw = await nt.storage.get(KEYS.myTemplates);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const templates: Template[] = [];
  const ids = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const source = entry as Record<string, unknown>;
    const id = typeof source.id === "string" ? source.id.trim() : "";
    if (!id || ids.has(id)) continue;
    const { template } = validateTemplateBody(source, id, isOrigin(source.origin) ? source.origin : undefined);
    if (template) {
      ids.add(id);
      templates.push(template);
    }
  }
  return templates;
}

export async function writeMyTemplates(templates: Template[]): Promise<void> {
  await nt.storage.set(KEYS.myTemplates, templates as unknown as NonNullable<Json>);
}

/** Reads the list kept, appends or replaces one template by id, and writes it back. */
export async function saveMyTemplate(template: Template): Promise<void> {
  const latest = await readMyTemplates();
  const index = latest.findIndex((other) => other.id === template.id);
  if (index === -1) latest.push(template);
  else latest[index] = template;
  await writeMyTemplates(latest);
}

export async function removeMyTemplate(id: string): Promise<void> {
  const latest = await readMyTemplates();
  await writeMyTemplates(latest.filter((other) => other.id !== id));
}

export async function readProjects(): Promise<Project[]> {
  let raw: unknown;
  try {
    raw = await nt.storage.get(KEYS.projects);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const projects: Project[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const source = entry as Record<string, unknown>;
    if (typeof source.id !== "string" || !source.id) continue;
    if (typeof source.name !== "string" || !source.name) continue;
    if (typeof source.folderId !== "string" || !source.folderId) continue;
    if (typeof source.templateId !== "string") continue;
    if (source.mode !== "start" && source.mode !== "deadline") continue;
    if (typeof source.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) continue;
    if (typeof source.createdAt !== "number") continue;
    projects.push({
      id: source.id,
      name: source.name,
      folderId: source.folderId,
      templateId: source.templateId,
      mode: source.mode,
      date: source.date,
      createdAt: source.createdAt,
    });
  }
  return projects;
}

export async function writeProjects(projects: Project[]): Promise<void> {
  await nt.storage.set(KEYS.projects, projects as unknown as NonNullable<Json>);
}

export async function addProject(project: Project): Promise<void> {
  const latest = await readProjects();
  if (!latest.some((other) => other.id === project.id)) latest.push(project);
  await writeProjects(latest);
}

/** `M/D` on the device's calendar, for the compact date ranges in the preview. */
export function md(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

/** The first free root folder name: `name`, then `name 2`, `name 3`… (root folders only). */
export function uniqueFolderName(base: string, folders: { parent_id: string | null; name: string }[]): string {
  const clean = base.trim().slice(0, MAX_FOLDER_NAME) || "计划";
  const roots = new Set(folders.filter((folder) => folder.parent_id === null).map((folder) => folder.name));
  if (!roots.has(clean)) return clean;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${clean} ${n}`.slice(0, MAX_FOLDER_NAME);
    if (!roots.has(candidate)) return candidate;
  }
  return `${clean} ${Date.now()}`.slice(0, MAX_FOLDER_NAME);
}
