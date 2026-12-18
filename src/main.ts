// The plan templates page: pick a template (built-in or your own), preview it forwards or from a deadline,
// tick tasks on and off, edit templates, and apply one as a folder of scheduled, linked tasks.
import "./style.css";
import type { Data, Folder, PluginOp } from "@nexttodo/plugin";
import { generatePlanLive, type PlanRequest } from "./ai";
import { boardStats, subtreeIds, type BoardStats } from "./board";
import { BUILTIN_TEMPLATES } from "./data/templates";
import { templateFromFolder } from "./folder-template";
import {
  CATEGORIES,
  MAX_DURATION,
  MAX_FOLDER_NAME,
  MAX_NAME,
  MAX_SUMMARY,
  MAX_TASKS,
  MIN_DURATION,
  type Category,
  type Origin,
  type Project,
  type Template,
  type TemplateTask,
  exportTemplate,
  md,
  readMyTemplates,
  readProjects,
  removeMyTemplate,
  saveMyTemplate,
  uniqueFolderName,
  validateTemplateBody,
  writeProjects,
} from "./model";
import { addDays, schedule, todayLocal, topoSort, type ScheduleResult, type SchedMode } from "./schedule";
import { type Text, issueText, say } from "./text";

type Tab = "templates" | "active" | "mine";
type Filter = Category | "all";
type NtSegmented = HTMLElement & { value: string };
type NtSelect = HTMLElement & { value: string };

type EditorTask = { key: string; title: string; note: string; duration: number; prereqs: string[] };
type EditorState = {
  mode: "new" | "edit" | "copy";
  id: string | null;
  origin: Origin;
  nameZh: string;
  nameEn: string;
  category: Category;
  summaryZh: string;
  summaryEn: string;
  tasks: EditorTask[];
  nextKey: number;
  errors: string[];
  openPre: Set<string>;
};

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const mainEl = $<HTMLElement>("main");
const subtitleEl = $("#subtitle");
const aiEl = $("#ai-note");
const tabsEl = $<NtSegmented>("#tabs");
const viewEl = $("#view");

let myTemplates: Template[] = [];
let dataFolders: Folder[] = [];
let tab: Tab = "templates";
let filter: Filter = "all";
let selectedId: string | null = BUILTIN_TEMPLATES[0]?.id ?? null;
let checkedKeys: Set<string> | null = null;
let selectedSig = "";
let mode: SchedMode = "start";
let startDate = todayLocal();
let deadlineDate = addDays(todayLocal(), 30);
let pickedFolderId: string | null = null;
let folderName = "";
let folderTouched = false;
let applying = false;
let editor: EditorState | null = null;
let importOpen = false;
let importText = "";
let importIssues: string[] = [];
let jsonShown: { id: string; text: string; file: string } | null = null;
let tabsLang = "";
let renderSeq = 0;
let notice: string | null = null;
let noticeWarn = false;
let creatingFromFolder = false;

// AI-custom plans: capability is probed at runtime so an older client that loaded the page anyway
// (e.g. a synced plugin not yet loadsable) never crashes on a missing nt.ai.
let aiAvailable: boolean | null = null;
let aiModel: string | null = null;
let aiOpen = false;
let aiPrompt = "";
let aiDays = "";
let aiDeadline = "";
let aiBusy = false;
let aiIssues: string[] = [];
let aiError: string | null = null;
let aiUnsaved: Template | null = null;

// ---------------------------------------------------------------- small helpers

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function ntButton(label: string, variant?: string, className = ""): HTMLElement {
  const node = document.createElement("nt-button");
  if (variant) node.setAttribute("variant", variant);
  if (className) node.className = className;
  node.textContent = label;
  return node;
}

function localized(text: { zh: string; en: string }, lang: "zh" | "en" = nt.context.language): string {
  return lang === "en" ? text.en || text.zh : text.zh;
}

function allTemplates(): Template[] {
  // An unsaved AI draft must stay selectable: it lives only in memory until the user saves it.
  const unsaved = aiUnsaved;
  const draft = unsaved && !myTemplates.some((entry) => entry.id === unsaved.id) ? [unsaved] : [];
  return [...BUILTIN_TEMPLATES, ...myTemplates, ...draft];
}

function findTemplate(id: string | null): Template | undefined {
  return id === null ? undefined : allTemplates().find((template) => template.id === id);
}

/** Keys of the selected template that are ticked: all of them while `checkedKeys` is null. */
function includedKeys(template: Template): Set<string> {
  if (checkedKeys === null) return new Set(template.tasks.map((task) => task.key));
  return new Set(template.tasks.map((task) => task.key).filter((key) => checkedKeys!.has(key)));
}

function selectTemplate(id: string): void {
  selectedId = id;
  checkedKeys = null;
  pickedFolderId = null;
  folderTouched = false;
  folderName = "";
  notice = null;
  noticeWarn = false;
}

/** All tasks ticked; if the selected template is gone, fall back to the first built-in one. */
function ensureSelection(): void {
  if (selectedId === null) return;
  if (!findTemplate(selectedId)) {
    const first = allTemplates()[0];
    selectedId = first?.id ?? null;
    checkedKeys = null;
    pickedFolderId = null;
    folderTouched = false;
    folderName = "";
  }
}

function cycleOf(rows: { key: string; prereqs: string[] }[]): string[] {
  const deps: [string, string][] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const pre of row.prereqs) {
      const mark = `${pre}\u0000${row.key}`;
      if (seen.has(mark)) continue;
      seen.add(mark);
      deps.push([pre, row.key]);
    }
  }
  return topoSort(
    rows.map((row) => ({ key: row.key, duration: 1 })),
    deps,
  ).cycle;
}

function scheduleErrorText(result: ScheduleResult & { ok: false }, t: Text): string {
  if (result.error === "cycle") return t.scheduleCycle(result.keys.join(" → "));
  if (result.error === "missing") return t.scheduleMissing(result.keys.join("、"));
  if (result.error === "invalid") return t.scheduleInvalid(result.keys[0] ?? "");
  return t.scheduleEmpty;
}

function errorText(error: unknown, t: Text): string {
  const code = error !== null && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
  if (code === "forbidden") return t.readonly;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return message || (typeof code === "string" ? code : t.genericError);
}

/** The schedule for the selected template with the current ticks, mode and date. */
function currentSchedule(template: Template): ScheduleResult {
  const keys = includedKeys(template);
  const tasks = template.tasks.filter((task) => keys.has(task.key)).map((task) => ({ key: task.key, duration: task.duration }));
  const deps = template.deps.filter(([before, after]) => keys.has(before) && keys.has(after));
  return schedule({
    tasks,
    deps,
    mode,
    date: mode === "start" ? startDate : deadlineDate,
    today: todayLocal(),
  });
}

/** Critical-path days of a template with every task ticked, for the cards; null when it can't be scheduled. */
function fullDays(template: Template): number | null {
  const today = todayLocal();
  const result = schedule({
    tasks: template.tasks.map((task) => ({ key: task.key, duration: task.duration })),
    deps: template.deps,
    mode: "start",
    date: today,
    today,
  });
  return result.ok ? result.criticalDays : null;
}

// ---------------------------------------------------------------- rendering: chrome

function drawTabs(t: Text): void {
  if (tabsLang === nt.context.language) return;
  tabsLang = nt.context.language;
  tabsEl.replaceChildren(new Option(t.tabs.templates, "templates"), new Option(t.tabs.active, "active"), new Option(t.tabs.mine, "mine"));
}

async function render(): Promise<void> {
  const seq = ++renderSeq;
  const t = say();
  document.documentElement.lang = nt.context.language;
  mainEl.dataset.layout = nt.context.layout;
  const narrow = nt.context.layout === "narrow";
  subtitleEl.textContent = t.subtitle;
  // Probe nt.ai once: this client may be too old to expose the interface even if the page was loaded.
  if (aiAvailable === null) {
    const probe = (nt as unknown as { ai?: { available?: () => Promise<unknown> } }).ai;
    aiAvailable = typeof probe?.available === "function";
  }
  if (aiAvailable && aiModel === null) {
    try {
      const info = await (nt as unknown as { ai: { available: () => Promise<{ model: string } | null> } }).ai.available();
      aiModel = info?.model ?? null;
    } catch {
      aiModel = null;
    }
  }
  const canUseAi = aiAvailable && aiModel !== null;
  aiEl.removeAttribute("title");
  aiEl.replaceChildren();
  if (canUseAi) {
    const toggle = ntButton(aiOpen ? t.aiClose : t.aiOpen, "text", "ai-entry");
    toggle.dataset.key = "ai-toggle";
    toggle.addEventListener("click", () => {
      aiOpen = !aiOpen;
      if (aiOpen) {
        aiError = null;
        aiIssues = [];
      }
      void render();
    });
    aiEl.append(toggle, el("span", "ai-status", t.aiStatusModel(aiModel!)));
  } else {
    aiEl.textContent = narrow ? t.aiNoteShort : t.aiNote;
    aiEl.title = t.aiNoteTitle;
  }
  drawTabs(t);
  tabsEl.value = tab;
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.key : undefined;

  let data: Data | null = null;
  try {
    data = await nt.data();
    dataFolders = data.folders ?? [];
  } catch {
    dataFolders = [];
  }
  let latest: Template[];
  try {
    latest = await readMyTemplates();
  } catch {
    latest = myTemplates;
  }
  let projects: Project[] = [];
  try {
    projects = await readProjects();
  } catch {
    projects = [];
  }
  if (seq !== renderSeq) return;
  myTemplates = latest;
  ensureSelection();

  viewEl.replaceChildren();
  if (tab === "templates") {
    const content = await renderTemplates(t);
    if (seq !== renderSeq) return;
    viewEl.append(content);
  } else if (tab === "active") {
    viewEl.append(boardView(t, data, projects));
  } else if (editor) {
    renderEditor(viewEl, t);
  } else {
    renderMine(viewEl, t);
  }
  if (focused) viewEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

function emptyState(title: string, sub: string): HTMLElement {
  const box = el("div", "empty-wrap");
  const empty = document.createElement("nt-empty");
  empty.setAttribute("icon", "target");
  const subEl = el("span");
  subEl.slot = "sub";
  subEl.textContent = sub;
  empty.append(title, subEl);
  box.append(empty);
  return box;
}

// ---------------------------------------------------------------- in progress (project board)

type ProjectRow = { project: Project; folder: Folder | null; stats: BoardStats | null; pct: number; completed: boolean; source: string };

function templateSourceLabel(templateId: string, t: Text): string {
  const builtin = BUILTIN_TEMPLATES.find((template) => template.id === templateId);
  if (builtin) return `${t.sourceTemplate} · ${localized(builtin.name)}`;
  const mine = myTemplates.find((template) => template.id === templateId);
  if (mine) return `${t.sourceMine} · ${localized(mine.name)}`;
  if (templateId.startsWith("ai-")) return t.sourceAi;
  return t.sourceTemplate;
}

function metricCard(label: string, value: string, warn: boolean): HTMLElement {
  const card = el("div", "metric");
  card.append(el("span", "metric-label", label));
  card.append(el("span", `metric-value${warn ? " warn" : ""}`, value));
  return card;
}

/**
 * The In-progress tab: count finished and overdue tasks per project from nt.data() (the folder and every
 * folder below it), plus the next critical task recalculated from the unfinished tasks and dependencies.
 * Nothing here is written; the only stored thing is the project record itself.
 */
function boardView(t: Text, data: Data | null, projects: Project[]): HTMLElement {
  const root = el("div", "board-view");
  const today = todayLocal();
  const folders = data?.folders ?? [];
  const allTasks = data?.tasks ?? [];
  const allDeps = data?.dependencies ?? [];
  const rows: ProjectRow[] = projects.map((project) => {
    const folder = folders.find((entry) => entry.id === project.folderId) ?? null;
    const source = templateSourceLabel(project.templateId, t);
    if (!folder) return { project, folder: null, stats: null, pct: 0, completed: false, source };
    const scope = subtreeIds(folders, project.folderId);
    const tasks = allTasks.filter((task) => task.folder_id !== null && scope.has(task.folder_id)).sort((a, b) => a.number - b.number);
    const ids = new Set(tasks.map((task) => task.id));
    const deps = allDeps.filter((dep) => ids.has(dep.before) && ids.has(dep.after)).map((dep) => ({ before: dep.before, after: dep.after }));
    const stats = boardStats(
      tasks.map((task) => ({
        id: task.id,
        number: task.number,
        folder_id: task.folder_id,
        title: task.title,
        description: task.description,
        done_at: task.done_at,
        dropped: task.dropped,
        start: task.start,
        due: task.due?.date ?? null,
      })),
      deps,
      today,
    );
    const completed = stats.total > 0 && stats.done === stats.total;
    const pct = stats.total > 0 ? (completed ? 100 : Math.round((stats.done / stats.total) * 100)) : 0;
    return { project, folder, stats, pct, completed, source };
  });

  const activeCount = rows.filter((row) => row.folder === null || !row.completed).length;
  const doneCount = rows.filter((row) => row.folder !== null && row.completed).length;
  const overdueCount = rows.reduce((sum, row) => sum + (row.stats?.overdueCount ?? 0), 0);
  const metrics = el("div", "metrics");
  metrics.append(metricCard(t.boardActive, String(activeCount), false), metricCard(t.boardDone, String(doneCount), false), metricCard(t.boardOverdue, String(overdueCount), overdueCount > 0));
  root.append(metrics);

  if (!rows.length) {
    root.append(emptyState(t.boardEmpty, t.boardEmptySub));
    return root;
  }
  const list = el("div", "proj-list");
  for (const row of rows) list.append(projectCard(row, t));
  root.append(list);
  root.append(el("p", "hint", t.boardHintDone));
  root.append(el("p", "hint", t.boardHintRemove));
  return root;
}

function projectCard(row: ProjectRow, t: Text): HTMLElement {
  const card = el("article", "proj-card");
  const head = el("div", "proj-head");
  const titleBox = el("div", "proj-title");
  titleBox.append(el("span", "proj-name", row.folder ? row.folder.name : row.project.name));
  titleBox.append(el("span", "tag", row.source));
  head.append(titleBox, el("span", "proj-date", t.projectDate(row.project.date, row.project.mode === "start" ? t.modeStart : t.modeDeadline)));
  card.append(head);

  const remove = ntButton(t.removeRecord, "text", "small-btn");
  remove.addEventListener("click", () => void removeRecord(row.project, row.folder?.name ?? row.project.name, t));

  const stats = row.stats;
  if (!row.folder || !stats) {
    const body = el("div", "proj-body");
    const actions = el("div", "proj-actions");
    actions.append(remove);
    body.append(el("p", "proj-missing", t.folderMissing), actions);
    card.append(body);
    return card;
  }

  const bar = el("div", `proj-bar${row.completed ? " done" : ""}`);
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", String(row.pct));
  bar.setAttribute("aria-label", t.progressLabel(row.pct));
  const fill = el("div", "proj-fill");
  fill.style.width = `${row.pct}%`;
  bar.append(fill);
  card.append(bar);

  const body = el("div", "proj-body");
  const meta = el("div", "proj-meta");
  meta.append(el("span", "proj-done", t.doneCount(stats.done, stats.total)));
  if (row.completed) meta.append(el("span", "proj-complete", t.completePct));
  if (stats.overdueCount > 0) {
    const overdue = el("span", "proj-overdue");
    overdue.append(el("span", "proj-overdue-count", t.overdueMeta(stats.overdueCount)));
    if (stats.overdueSample) overdue.append(el("span", "proj-overdue-item", t.overdueSample(stats.overdueSample.title, md(stats.overdueSample.due))));
    meta.append(overdue);
  }
  if (stats.next) {
    const next = el("span", "proj-next");
    next.append(el("span", "proj-next-title", t.nextCritical(stats.next.title)));
    const range = t.nextRange(stats.next.start ? md(stats.next.start) : null, stats.next.due ? md(stats.next.due) : null);
    if (range) next.append(el("span", "proj-next-range", range));
    meta.append(next);
  }
  const actions = el("div", "proj-actions");
  const open = ntButton(t.openFolder, undefined, "small-btn");
  open.addEventListener("click", () => void nt.ui.open(row.project.folderId));
  actions.append(remove, open);
  body.append(meta, actions);
  card.append(body);
  return card;
}

async function removeRecord(project: Project, name: string, t: Text): Promise<void> {
  if (!(await nt.ui.confirm(t.removeAsk(name)))) return;
  try {
    const latest = await readProjects();
    await writeProjects(latest.filter((entry) => entry.id !== project.id));
  } catch (error) {
    void nt.ui.toast(errorText(error, t));
    return;
  }
  void nt.ui.toast(t.removed);
  void render();
}

/** Pick a folder and turn its unfinished tasks (subfolders included) into a template, then preview it. */
async function createFromFolder(t: Text): Promise<void> {
  if (creatingFromFolder) return;
  creatingFromFolder = true;
  try {
    const folderId = await nt.ui.pickFolder();
    if (!folderId) return;
    const data = await nt.data().catch(() => null);
    if (!data) {
      void nt.ui.toast(t.genericError);
      return;
    }
    const folder = data.folders.find((entry) => entry.id === folderId);
    if (!folder) {
      void nt.ui.toast(t.folderTemplateMissing);
      return;
    }
    const build = templateFromFolder({
      folderId,
      folders: data.folders,
      tasks: data.tasks.map((task) => ({
        id: task.id,
        number: task.number,
        folder_id: task.folder_id,
        title: task.title,
        description: task.description,
        done_at: task.done_at,
        dropped: task.dropped,
        start: task.start,
        due: task.due?.date ?? null,
      })),
      deps: data.dependencies.map((dep) => ({ before: dep.before, after: dep.after })),
      id: `my-${nt.id()}`,
      folderName: folder.name,
    });
    if (!build.ok) {
      void nt.ui.toast(build.error === "empty" ? t.folderTemplateEmpty : build.error === "tooMany" ? t.folderTemplateTooMany : t.folderTemplateMissing);
      return;
    }
    try {
      await saveMyTemplate(build.template);
    } catch (error) {
      void nt.ui.toast(t.folderTemplateFailed(errorText(error, t)));
      return;
    }
    myTemplates = await readMyTemplates();
    const warnings: string[] = [];
    if (build.clampedOver > 0) warnings.push(t.folderTemplateClampedOver(build.clampedOver));
    if (build.clampedUnder > 0) warnings.push(t.folderTemplateClampedUnder(build.clampedUnder));
    tab = "templates";
    filter = "all";
    editor = null;
    importOpen = false;
    jsonShown = null;
    selectTemplate(build.template.id);
    notice = warnings.length ? warnings.join(" ") : null;
    noticeWarn = warnings.length > 0;
    void nt.ui.toast(t.folderTemplateCreated(folder.name));
    void render();
  } finally {
    creatingFromFolder = false;
  }
}

// ---------------------------------------------------------------- AI-custom plans

/** The AI panel: one sentence in, a validated template out, then the normal preview takes over. */
function aiPanel(t: Text): HTMLElement {
  const panel = el("div", "panel ai-panel");
  panel.append(el("h3", "panel-title", t.aiOpen));

  // Create the button first so input handlers can keep its disabled state in sync.
  const generate = ntButton(aiBusy ? t.aiGenerating : t.aiGenerate, undefined, "small-btn");
  generate.dataset.key = "ai-generate";
  const syncGenerate = () => generate.toggleAttribute("disabled", aiBusy || !aiPrompt.trim());
  generate.addEventListener("click", () => void runGenerate(t));

  const goal = el("textarea", "ai-goal");
  goal.rows = 3;
  goal.maxLength = 500;
  goal.value = aiPrompt;
  goal.placeholder = t.aiGoalPlaceholder;
  goal.setAttribute("aria-label", t.aiGoalLabel);
  goal.dataset.key = "ai-goal";
  goal.addEventListener("input", () => {
    aiPrompt = goal.value;
    syncGenerate();
  });
  const goalLabel = el("label", "ed-field");
  goalLabel.append(el("span", "ed-label", t.aiGoalLabel), goal);
  panel.append(goalLabel);

  const row = el("div", "ed-two");
  const days = el("input");
  days.type = "number";
  days.min = "1";
  days.max = "365";
  days.inputMode = "numeric";
  days.value = aiDays;
  days.placeholder = t.aiDaysPlaceholder;
  days.setAttribute("aria-label", t.aiDaysLabel);
  days.addEventListener("input", () => {
    aiDays = days.value;
  });
  const daysLabel = el("label", "ed-field");
  daysLabel.append(el("span", "ed-label", t.aiDaysLabel), days);

  const deadline = el("input");
  deadline.type = "date";
  deadline.value = aiDeadline;
  deadline.setAttribute("aria-label", t.aiDeadlineLabel);
  deadline.addEventListener("input", () => {
    aiDeadline = deadline.value;
  });
  const deadlineLabel = el("label", "ed-field");
  deadlineLabel.append(el("span", "ed-label", t.aiDeadlineLabel), deadline);
  row.append(daysLabel, deadlineLabel);
  panel.append(row);

  panel.append(el("p", "hint", t.aiHint));

  if (aiError) panel.append(el("p", "error-text", aiError));
  if (aiIssues.length) {
    panel.append(el("p", "error-text", t.aiIssues));
    const list = el("ul", "err-list");
    for (const message of aiIssues) list.append(el("li", "", message));
    panel.append(list);
    panel.append(el("p", "hint", t.aiRetryHint));
  }

  syncGenerate();
  const actions = el("div", "panel-actions");
  actions.append(generate);
  panel.append(actions);
  return panel;
}

async function runGenerate(t: Text): Promise<void> {
  if (aiBusy || !aiPrompt.trim()) return;
  const req: PlanRequest = { goal: aiPrompt.trim() };
  const days = Number(aiDays);
  if (aiDays.trim() && Number.isFinite(days) && days >= 1 && days <= 365) req.days = Math.round(days);
  if (/^\d{4}-\d{2}-\d{2}$/.test(aiDeadline)) req.deadline = aiDeadline;
  aiBusy = true;
  aiIssues = [];
  aiError = null;
  void render();

  const labels = {
    tooFast: t.aiTooFast,
    forbidden: t.aiForbidden,
    unsupported: t.aiUnsupported,
    failed: t.aiFailed,
    invalid: t.aiInvalid,
    noModel: t.aiNoModel,
  };
  const result = await generatePlanLive(req, labels, (issue) => issueText(issue, t));
  aiBusy = false;

  if (!result.ok) {
    if (result.kind === "noModel" || result.kind === "forbidden") aiModel = null;
    if (result.issues) aiIssues = result.issues;
    aiError = result.message;
    aiOpen = true; // keep the panel open so the user can read the error and retry
    void nt.ui.toast(result.message);
    void render();
    return;
  }

  aiModel = result.model;
  aiUnsaved = result.template;
  aiOpen = false;
  aiIssues = [];
  aiError = null;
  tab = "templates";
  filter = "all";
  selectTemplate(result.template.id);
  void nt.ui.toast(t.aiCreated(result.model));
  void render();
}

/** Persist an AI draft into My templates; from then on it behaves like any other saved template. */
async function saveAiTemplate(t: Text): Promise<void> {
  if (!aiUnsaved) return;
  const template = aiUnsaved;
  try {
    await saveMyTemplate(template);
  } catch (error) {
    void nt.ui.toast(t.folderTemplateFailed(errorText(error, t)));
    return;
  }
  myTemplates = await readMyTemplates();
  aiUnsaved = null;
  void nt.ui.toast(t.aiSavedMine);
  void render();
}

// ---------------------------------------------------------------- templates tab

function templateCard(template: Template, t: Text, narrow: boolean): HTMLElement {
  const card = el("div", "tpl-card");
  card.setAttribute("role", "button");
  card.tabIndex = 0;
  card.setAttribute("aria-pressed", String(template.id === selectedId));
  card.dataset.key = `card:${template.id}`;
  card.classList.toggle("on", template.id === selectedId);
  const top = el("div", "tpl-card-top");
  top.append(el("span", "tpl-card-name", localized(template.name)));
  top.append(el("span", `tag ${template.origin ? "tag-mine" : "tag-builtin"}`, template.origin ? t.mineTag : t.builtIn));
  if (template.origin) {
    const edit = el("button", "mini", t.edit);
    edit.type = "button";
    edit.dataset.key = `card-edit:${template.id}`;
    edit.addEventListener("click", (event) => {
      event.stopPropagation();
      openEditor("edit", template);
    });
    top.append(edit);
  }
  card.append(top);
  const days = fullDays(template);
  card.append(
    el(
      "div",
      "tpl-card-meta",
      days === null ? t.cardMetaNoDays(t.categories[template.category], template.tasks.length) : t.cardMeta(t.categories[template.category], template.tasks.length, days),
    ),
  );
  card.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest(".mini")) return;
    if (narrow && selectedId === template.id) {
      selectedId = null;
      void render();
      return;
    }
    selectTemplate(template.id);
    void render();
  });
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      card.click();
    }
  });
  return card;
}

async function renderTemplates(t: Text): Promise<HTMLElement> {
  const root = el("div", "templates-view");
  const all = allTemplates();
  const filters = el("div", "filters");
  const choices: [Filter, string][] = [["all", t.filterAll], ...CATEGORIES.map((category): [Filter, string] => [category, t.categories[category]])];
  for (const [value, label] of choices) {
    const chip = el("button", "chip", label);
    chip.type = "button";
    chip.classList.toggle("on", filter === value);
    chip.setAttribute("aria-pressed", String(filter === value));
    chip.addEventListener("click", () => {
      filter = value;
      const visible = all.filter((template) => filter === "all" || template.category === filter);
      if (selectedId !== null && !visible.some((template) => template.id === selectedId)) {
        selectTemplate(visible[0]?.id ?? "");
        if (!visible.length) selectedId = null;
      }
      void render();
    });
    filters.append(chip);
  }
  root.append(filters);
  if (notice) root.append(el("p", `notice${noticeWarn ? " warn" : ""}`, notice));
  if (aiAvailable && aiOpen) root.append(aiPanel(t));

  const visible = all.filter((template) => filter === "all" || template.category === filter);
  const selected = visible.find((template) => template.id === selectedId) ?? null;
  const narrow = nt.context.layout === "narrow";
  const wrap = el("div", `tpl-wrap${narrow ? " narrow" : ""}`);
  if (narrow) {
    for (const template of visible) {
      wrap.append(templateCard(template, t, true));
      if (template.id === selectedId) wrap.append(await templateDetail(template, t));
    }
  } else {
    const list = el("div", "tpl-list");
    for (const template of visible) list.append(templateCard(template, t, false));
    wrap.append(list);
    if (selected) wrap.append(await templateDetail(selected, t));
  }
  root.append(wrap);
  return root;
}

async function templateDetail(template: Template, t: Text): Promise<HTMLElement> {
  const box = el("section", "tpl-detail");
  const sig = template.tasks.map((task) => task.key).join("\u0000");
  if (sig !== selectedSig) {
    selectedSig = sig;
    checkedKeys = null;
  }
  if (pickedFolderId && !dataFolders.some((folder) => folder.id === pickedFolderId)) pickedFolderId = null;
  const keys = includedKeys(template);
  const sched = currentSchedule(template);

  // Title row.
  const head = el("div", "detail-head");
  const titleBox = el("div", "detail-title");
  titleBox.append(el("h2", "detail-name", localized(template.name)));
  titleBox.append(el("span", "tag", t.categories[template.category]));
  if (aiUnsaved !== null && template.id === aiUnsaved.id && !myTemplates.some((entry) => entry.id === template.id)) {
    titleBox.append(el("span", "tag tag-ai", t.aiUnsavedBadge));
  }
  head.append(titleBox);
  head.append(el("span", "detail-meta", sched.ok ? t.detailMeta(sched.items.length, sched.criticalDays) : t.detailMetaNoDays(keys.size)));
  box.append(head);
  box.append(el("p", "detail-summary", localized(template.summary)));

  // Mode + date.
  const modeRow = el("div", "mode-row");
  const seg = document.createElement("nt-segmented") as NtSegmented;
  seg.append(new Option(t.modeStart, "start"), new Option(t.modeDeadline, "deadline"));
  seg.setAttribute("value", mode);
  seg.setAttribute("aria-label", t.modeStart);
  seg.addEventListener("change", () => {
    mode = seg.value as SchedMode;
    void render();
  });
  const dateBtn = el("button", "date-btn");
  dateBtn.type = "button";
  dateBtn.dataset.key = "date-btn";
  dateBtn.textContent = `${mode === "start" ? t.startLabel : t.deadlineLabel} ${mode === "start" ? startDate : deadlineDate}`;
  dateBtn.addEventListener("click", async () => {
    const picked = await nt.ui.pickDate();
    if (!picked) return;
    if (mode === "start") startDate = picked;
    else deadlineDate = picked;
    void render();
  });
  modeRow.append(seg, dateBtn);
  box.append(modeRow);

  // Summary, or the reason it can't be scheduled.
  const summary = el("div", "summary");
  if (sched.ok) {
    const pathNames = sched.criticalKeys.map((key) => template.tasks.find((task) => task.key === key)?.title ?? key).join(" → ");
    let line = "";
    if (mode === "start") {
      line = t.summaryStart(sched.items.length, sched.totalDays, md(sched.anchor), md(sched.end));
    } else if (!sched.late) {
      const [latest, target] = await Promise.all([nt.format.date(sched.latestStart!), nt.format.date(sched.target!)]);
      line = `${t.summaryDeadline(latest, target)} · ${t.totalDaysLine(sched.items.length, sched.totalDays)}`;
    } else {
      const [latest, end] = await Promise.all([nt.format.date(sched.latestStart!), nt.format.date(sched.end)]);
      line = t.summaryDeadlineLate(latest, sched.lateDays, end);
    }
    summary.append(el("div", "summary-line", line));
    summary.append(el("div", "summary-sub", t.criticalPath(pathNames)));
  } else {
    summary.classList.add("error");
    summary.append(el("div", "summary-line", scheduleErrorText(sched, t)));
  }
  box.append(summary);

  // Task rows, in the template's order.
  const list = el("div", "tasks");
  for (const task of template.tasks) {
    const on = keys.has(task.key);
    const item = sched.ok ? sched.items.find((entry) => entry.key === task.key) : undefined;
    const row = el("div", `task-row${on ? "" : " off"}`);
    const label = el("label", "task-check");
    label.dataset.key = `task:${task.key}`;
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = on;
    check.setAttribute("aria-label", task.title);
    check.addEventListener("change", () => {
      if (checkedKeys === null) checkedKeys = new Set(template.tasks.map((entry) => entry.key));
      if (check.checked) checkedKeys.add(task.key);
      else checkedKeys.delete(task.key);
      void render();
    });
    label.append(check);
    const main = el("div", "task-main");
    const titleLine = el("div", "task-title-line");
    titleLine.append(el("span", "task-title", task.title));
    if (on && item?.critical) {
      const badge = document.createElement("nt-badge");
      badge.setAttribute("color", "primary");
      badge.textContent = t.criticalBadge;
      titleLine.append(badge);
    }
    main.append(titleLine);
    if (task.note) main.append(el("div", "task-note", task.note));
    const right = el("div", "task-right", on && item ? t.taskRange(item.duration, md(item.start), md(item.due)) : t.taskOff);
    row.append(label, main, right);
    list.append(row);
  }
  box.append(list);

  // Destination folder + apply.
  const foot = el("div", "apply-row");
  const folderBox = el("div", "folder-box");
  folderBox.append(el("span", "folder-label", t.folderLabel));
  if (pickedFolderId) {
    const chosenFolder = dataFolders.find((folder) => folder.id === pickedFolderId);
    folderBox.append(el("span", "folder-chosen", `${t.existingFolder}：${chosenFolder?.name ?? "?"}`));
    const back = ntButton(t.backToNew, "text", "small-btn");
    back.addEventListener("click", () => {
      pickedFolderId = null;
      folderTouched = false;
      void render();
    });
    folderBox.append(back);
  } else {
    const defaultName = uniqueFolderName(template.name.zh, dataFolders);
    const input = el("input", "folder-input");
    input.type = "text";
    input.maxLength = MAX_FOLDER_NAME;
    input.placeholder = t.folderPlaceholder;
    input.setAttribute("aria-label", t.folderLabel);
    input.dataset.key = "folder-input";
    input.value = folderTouched ? folderName : defaultName;
    input.addEventListener("input", () => {
      folderName = input.value;
      folderTouched = true;
      refreshFolderHint(template, t);
    });
    input.addEventListener("change", () => {
      if (!input.value.trim()) {
        folderTouched = false;
        folderName = "";
        input.value = defaultName;
      }
      refreshFolderHint(template, t);
    });
    const choose = ntButton(t.chooseFolder, "text", "small-btn");
    choose.addEventListener("click", async () => {
      const id = await nt.ui.pickFolder();
      if (!id) return;
      const data = await nt.data().catch(() => null);
      if (!data?.folders.some((folder) => folder.id === id)) {
        void nt.ui.toast(t.folderGone);
        return;
      }
      pickedFolderId = id;
      void render();
    });
    folderBox.append(input, choose);
  }
  foot.append(folderBox);
  const applyBtn = ntButton(applying ? t.applying : t.apply, undefined, "primary-btn");
  applyBtn.dataset.key = "apply";
  applyBtn.toggleAttribute("disabled", applying || !sched.ok);
  applyBtn.addEventListener("click", () => void applyTemplate(template));
  foot.append(applyBtn);
  box.append(foot);

  // Folder hint.
  const hint = el("p", "hint");
  hint.dataset.key = "folder-hint";
  if (pickedFolderId) hint.hidden = true;
  else {
    const base = ((folderTouched ? folderName : "").trim() || template.name.zh).slice(0, MAX_FOLDER_NAME);
    const finalName = uniqueFolderName(base, dataFolders);
    hint.textContent = folderTouched && finalName !== base ? t.folderSaveAs(finalName) : t.folderHint;
  }
  box.append(hint);

  // Built-in copy / my-template edit / AI draft save, and the hint about what the dates mean.
  const actions = el("div", "detail-actions");
  const isAiDraft = aiUnsaved !== null && template.id === aiUnsaved.id && !myTemplates.some((entry) => entry.id === template.id);
  if (isAiDraft) {
    const save = ntButton(t.aiSaveMine, "tonal", "small-btn");
    save.dataset.key = "ai-save-mine";
    save.addEventListener("click", () => void saveAiTemplate(t));
    actions.append(save);
  } else if (template.origin) {
    const edit = ntButton(t.editTemplate, "text", "small-btn");
    edit.addEventListener("click", () => openEditor("edit", template));
    actions.append(edit);
  } else {
    const copy = ntButton(t.copyBuiltin, "text", "small-btn");
    copy.addEventListener("click", () => openEditor("copy", template));
    actions.append(copy);
  }
  box.append(actions);
  box.append(el("p", "hint", t.applyHint));
  return box;
}

function refreshFolderHint(template: Template, t: Text): void {
  const hint = viewEl.querySelector<HTMLElement>('[data-key="folder-hint"]');
  if (!hint) return;
  const typed = folderName.trim();
  const base = (typed || template.name.zh).slice(0, MAX_FOLDER_NAME);
  const finalName = uniqueFolderName(base, dataFolders);
  hint.hidden = false;
  hint.textContent = typed && finalName !== base ? t.folderSaveAs(finalName) : t.folderHint;
}

// ---------------------------------------------------------------- applying

async function applyTemplate(template: Template): Promise<void> {
  if (applying) return;
  const t = say();
  const keys = includedKeys(template);
  const sched = currentSchedule(template);
  if (!sched.ok) {
    void nt.ui.toast(scheduleErrorText(sched, t));
    return;
  }
  const data = await nt.data().catch(() => null);
  if (!data) {
    void nt.ui.toast(t.genericError);
    return;
  }
  const folders = data.folders ?? [];
  let folderId: string;
  let finalName: string;
  let newFolder = false;
  if (pickedFolderId) {
    const chosen = folders.find((folder) => folder.id === pickedFolderId);
    if (!chosen) {
      pickedFolderId = null;
      void nt.ui.toast(t.folderGone);
      void render();
      return;
    }
    folderId = chosen.id;
    finalName = chosen.name;
  } else {
    const base = ((folderTouched ? folderName : "").trim() || template.name.zh).slice(0, MAX_FOLDER_NAME);
    finalName = uniqueFolderName(base, folders);
    folderId = nt.id();
    newFolder = true;
  }
  const ops: PluginOp[] = [];
  if (newFolder) ops.push({ op: "folder.create", id: folderId, name: finalName });
  const idByKey: Record<string, string> = {};
  for (const task of template.tasks) {
    if (!keys.has(task.key)) continue;
    const item = sched.items.find((entry) => entry.key === task.key)!;
    const id = nt.id();
    idByKey[task.key] = id;
    ops.push({
      op: "task.create",
      id,
      folder_id: folderId,
      title: task.title,
      start: item.start,
      due: { date: item.due },
      ...(task.note ? { description: task.note } : {}),
    });
  }
  for (const [before, after] of template.deps) {
    if (keys.has(before) && keys.has(after)) ops.push({ op: "dep.add", before: idByKey[before], after: idByKey[after] });
  }

  applying = true;
  const button = viewEl.querySelector<HTMLElement>('[data-key="apply"]');
  if (button) {
    button.textContent = t.applying;
    button.setAttribute("disabled", "");
  }
  try {
    await nt.apply(ops);
  } catch (error) {
    applying = false;
    const code = error !== null && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
    if (code === "forbidden") void nt.ui.toast(t.readonly);
    else if (code === "not_found" && pickedFolderId) {
      pickedFolderId = null;
      void nt.ui.toast(t.folderGone);
    } else void nt.ui.toast(t.applyFailed(errorText(error, t)));
    void render();
    return;
  }
  applying = false;
  // Remember the project for the board (best effort: the tasks exist already).
  try {
    const projects = await readProjects();
    projects.push({
      id: nt.id(),
      name: finalName,
      folderId,
      templateId: template.id,
      mode,
      date: mode === "start" ? startDate : deadlineDate,
      createdAt: Date.now(),
    });
    await writeProjects(projects);
  } catch {
    // The board record is a convenience; nothing to undo in the tasks.
  }
  checkedKeys = null;
  pickedFolderId = null;
  folderTouched = false;
  folderName = "";
  void nt.ui.toast(t.applied(sched.items.length));
  void render();
  void nt.ui.open(folderId);
}

// ---------------------------------------------------------------- my templates tab

function renderMine(view: HTMLElement, t: Text): void {
  const top = el("div", "mine-top");
  const newBtn = ntButton(t.newTemplate, "tonal", "small-btn");
  newBtn.addEventListener("click", () => openEditor("new"));
  const fromBtn = ntButton(t.fromFolder, "text", "small-btn");
  fromBtn.title = t.fromFolderHint;
  fromBtn.addEventListener("click", () => void createFromFolder(t));
  const importBtn = ntButton(importOpen ? t.cancel : t.importTemplate, "text", "small-btn");
  importBtn.addEventListener("click", () => {
    importOpen = !importOpen;
    importIssues = [];
    if (!importOpen) importText = "";
    void render();
  });
  top.append(newBtn, fromBtn, importBtn);
  view.append(top);

  if (importOpen) view.append(importPanel(t));
  if (jsonShown) view.append(jsonPanel(t));

  if (!myTemplates.length) {
    const empty = document.createElement("nt-empty");
    empty.setAttribute("icon", "target");
    const sub = el("span");
    sub.slot = "sub";
    sub.textContent = t.mineEmptySub;
    empty.append(t.mineEmpty, sub);
    view.append(empty);
    return;
  }
  const list = el("div", "mine-list");
  for (const template of myTemplates) {
    const card = el("div", "mine-card");
    const head = el("div", "mine-head");
    const nameWrap = el("div", "mine-name-wrap");
    nameWrap.append(el("span", "mine-name", localized(template.name)));
    nameWrap.append(el("span", "tag tag-mine", t.mineTag));
    head.append(nameWrap, el("span", "mine-origin", t.origin[template.origin ?? "new"]));
    card.append(head);
    const days = fullDays(template);
    card.append(
      el(
        "div",
        "tpl-card-meta",
        days === null ? t.cardMetaNoDays(t.categories[template.category], template.tasks.length) : t.cardMeta(t.categories[template.category], template.tasks.length, days),
      ),
    );
    const acts = el("div", "mine-actions");
    const use = ntButton(t.use, undefined, "small-btn");
    use.addEventListener("click", () => {
      selectTemplate(template.id);
      tab = "templates";
      filter = "all";
      void render();
    });
    const edit = ntButton(t.edit, "text", "small-btn");
    edit.addEventListener("click", () => openEditor("edit", template));
    const copy = ntButton(t.copyJson, "text", "small-btn");
    copy.addEventListener("click", () => {
      jsonShown = { id: template.id, text: JSON.stringify(exportTemplate(template), null, 2), file: `template-${template.id}.json` };
      importOpen = false;
      void render();
    });
    const del = ntButton(t.delete, "danger", "small-btn");
    del.addEventListener("click", () => void deleteTemplate(template));
    acts.append(use, edit, copy, del);
    card.append(acts);
    list.append(card);
  }
  view.append(list);
}

function importPanel(t: Text): HTMLElement {
  const panel = el("div", "panel");
  panel.append(el("h3", "panel-title", t.importTitle));
  panel.append(el("p", "hint", t.importHint));
  const ta = el("textarea", "code");
  ta.rows = 8;
  ta.placeholder = t.importPlaceholder;
  ta.value = importText;
  ta.setAttribute("aria-label", t.importHint);
  ta.addEventListener("input", () => {
    importText = ta.value;
  });
  panel.append(ta);
  if (importIssues.length) {
    panel.append(el("p", "error-text", t.importFailed));
    const list = el("ul", "err-list");
    for (const message of importIssues) list.append(el("li", "", message));
    panel.append(list);
  }
  const actions = el("div", "panel-actions");
  const ok = ntButton(t.importBtn, undefined, "small-btn");
  ok.addEventListener("click", () => void doImport(t));
  const cancel = ntButton(t.cancel, "text", "small-btn");
  cancel.addEventListener("click", () => {
    importOpen = false;
    importText = "";
    importIssues = [];
    void render();
  });
  actions.append(ok, cancel);
  panel.append(actions);
  return panel;
}

function jsonPanel(t: Text): HTMLElement {
  if (!jsonShown) return el("div");
  const shown = jsonShown;
  const panel = el("div", "panel");
  panel.append(el("h3", "panel-title", t.jsonTitle));
  panel.append(el("p", "hint", t.jsonHint(shown.file)));
  const ta = el("textarea", "code");
  ta.rows = 10;
  ta.readOnly = true;
  ta.value = shown.text;
  ta.setAttribute("aria-label", t.jsonTitle);
  ta.addEventListener("focus", () => ta.select());
  panel.append(ta);
  const actions = el("div", "panel-actions");
  const close = ntButton(t.close, "text", "small-btn");
  close.addEventListener("click", () => {
    jsonShown = null;
    void render();
  });
  actions.append(close);
  panel.append(actions);
  return panel;
}

async function doImport(t: Text): Promise<void> {
  const raw = importText.trim();
  if (!raw) {
    importIssues = [t.issueNotObject];
    void render();
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    importIssues = [t.issueNotObject];
    void render();
    return;
  }
  const { template, issues } = validateTemplateBody(parsed, `my-${nt.id()}`, "import");
  if (!template) {
    importIssues = issues.map((issue) => issueText(issue, t));
    void render();
    return;
  }
  try {
    await saveMyTemplate(template);
  } catch (error) {
    importIssues = [errorText(error, t)];
    void render();
    return;
  }
  myTemplates = await readMyTemplates();
  importOpen = false;
  importText = "";
  importIssues = [];
  void nt.ui.toast(t.imported);
  void render();
}

async function deleteTemplate(template: Template): Promise<void> {
  const t = say();
  if (!(await nt.ui.confirm(t.deleteAsk(localized(template.name))))) return;
  try {
    await removeMyTemplate(template.id);
  } catch (error) {
    void nt.ui.toast(errorText(error, t));
    return;
  }
  myTemplates = await readMyTemplates();
  if (selectedId === template.id) {
    const first = allTemplates()[0];
    selectedId = first?.id ?? null;
    checkedKeys = null;
    pickedFolderId = null;
    folderTouched = false;
    folderName = "";
  }
  if (jsonShown?.id === template.id) jsonShown = null;
  void nt.ui.toast(t.deleted);
  void render();
}

// ---------------------------------------------------------------- template editor

function nextFreeKey(ed: EditorState): string {
  const used = new Set(ed.tasks.map((task) => task.key));
  let n = ed.nextKey;
  while (used.has(`t${n}`)) n++;
  ed.nextKey = n + 1;
  return `t${n}`;
}

function openEditor(kind: "new" | "edit" | "copy", template?: Template): void {
  let state: EditorState;
  if (kind === "new" || !template) {
    state = {
      mode: "new",
      id: null,
      origin: "new",
      nameZh: "",
      nameEn: "",
      category: "project",
      summaryZh: "",
      summaryEn: "",
      tasks: [{ key: "t1", title: "", note: "", duration: 1, prereqs: [] }],
      nextKey: 2,
      errors: [],
      openPre: new Set(),
    };
  } else {
    const before = new Map<string, string[]>();
    for (const [pre, after] of template.deps) {
      if (!before.has(after)) before.set(after, []);
      before.get(after)!.push(pre);
    }
    const tasks: EditorTask[] = template.tasks.map((task) => ({
      key: task.key,
      title: task.title,
      note: task.note ?? "",
      duration: task.duration,
      prereqs: [...(before.get(task.key) ?? [])],
    }));
    const sameEn = (pair: { zh: string; en: string }) => !pair.en || pair.en === pair.zh;
    state = {
      mode: kind,
      id: kind === "edit" ? template.id : null,
      origin: kind === "edit" ? (template.origin ?? "new") : "copy",
      nameZh: kind === "copy" ? `${template.name.zh} 副本`.slice(0, MAX_NAME) : template.name.zh,
      nameEn: kind === "copy" ? (sameEn(template.name) ? "" : `${template.name.en} copy`.slice(0, MAX_NAME)) : sameEn(template.name) ? "" : template.name.en,
      category: template.category,
      summaryZh: template.summary.zh,
      summaryEn: sameEn(template.summary) ? "" : template.summary.en,
      tasks,
      nextKey: 1,
      errors: [],
      openPre: new Set(),
    };
  }
  // A free "tN" for the next added task.
  editor = state;
  const used = new Set(state.tasks.map((task) => task.key));
  let n = 1;
  while (used.has(`t${n}`)) n++;
  state.nextKey = n;
  tab = "mine";
  void render();
}

function draftBody(ed: EditorState) {
  const tasks: TemplateTask[] = ed.tasks.map((task) => ({
    key: task.key,
    title: task.title.trim(),
    duration: task.duration,
    ...(task.note.trim() ? { note: task.note.trim() } : {}),
  }));
  const deps: [string, string][] = [];
  const seen = new Set<string>();
  for (const task of ed.tasks) {
    for (const pre of task.prereqs) {
      const mark = `${pre}\u0000${task.key}`;
      if (seen.has(mark)) continue;
      seen.add(mark);
      deps.push([pre, task.key]);
    }
  }
  const zhName = ed.nameZh.trim();
  const zhSummary = ed.summaryZh.trim();
  return {
    name: { zh: zhName, en: ed.nameEn.trim() || zhName },
    category: ed.category,
    summary: { zh: zhSummary, en: ed.summaryEn.trim() || zhSummary },
    tasks,
    deps,
  };
}

function editorErrors(ed: EditorState, t: Text): string[] {
  const out: string[] = [];
  const nameZh = ed.nameZh.trim();
  if (!nameZh) out.push(t.editorNameMissing);
  else if (nameZh.length > MAX_NAME) out.push(t.editorNameLong);
  if (ed.summaryZh.trim().length > MAX_SUMMARY) out.push(t.editorSummaryLong);
  if (!ed.tasks.length) out.push(t.editorNoTasks);
  else if (ed.tasks.length > MAX_TASKS) out.push(t.editorTooManyTasks(MAX_TASKS));
  const seen = new Set<string>();
  ed.tasks.forEach((task, index) => {
    const title = task.title.trim();
    if (!title) out.push(t.editorTitleMissing(index + 1));
    else if (title.length > 40) out.push(t.editorTitleLong(index + 1));
    if (seen.has(task.key)) out.push(t.editorDupKey(task.key));
    seen.add(task.key);
    if (!Number.isInteger(task.duration) || task.duration < MIN_DURATION || task.duration > MAX_DURATION) {
      out.push(t.editorDurationBad(index + 1));
    }
  });
  const cycle = cycleOf(ed.tasks);
  if (cycle.length) out.push(t.editorCycle(cycle.join(" → ")));
  return out;
}

async function saveEditor(t: Text): Promise<void> {
  const ed = editor;
  if (!ed) return;
  const errors = editorErrors(ed, t);
  if (errors.length) {
    ed.errors = errors;
    void render();
    return;
  }
  const id = ed.mode === "edit" && ed.id ? ed.id : `my-${nt.id()}`;
  const { template, issues } = validateTemplateBody(draftBody(ed), id, ed.origin);
  if (!template) {
    ed.errors = issues.map((issue) => issueText(issue, t));
    void render();
    return;
  }
  try {
    await saveMyTemplate(template);
  } catch (error) {
    ed.errors = [errorText(error, t)];
    void render();
    return;
  }
  myTemplates = await readMyTemplates();
  editor = null;
  selectedId = template.id;
  checkedKeys = null;
  pickedFolderId = null;
  folderTouched = false;
  folderName = "";
  filter = "all";
  tab = "templates";
  jsonShown = null;
  importOpen = false;
  void nt.ui.toast(t.saveOk);
  void render();
}

function renderEditor(view: HTMLElement, t: Text): void {
  const ed = editor;
  if (!ed) return;
  const box = el("div", `editor${nt.context.layout === "narrow" ? " narrow" : ""}`);
  const head = el("div", "ed-head");
  head.append(el("h2", "ed-title", t.editorTitles[ed.mode]));
  const cancelTop = ntButton(t.cancel, "text", "small-btn");
  cancelTop.addEventListener("click", () => {
    editor = null;
    void render();
  });
  head.append(cancelTop);
  box.append(head);

  const field = (label: string, input: HTMLInputElement): HTMLElement => {
    const wrap = el("label", "ed-field");
    wrap.append(el("span", "ed-label", label), input);
    return wrap;
  };
  const textInput = (value: string, max: number, placeholder: string, onInput: (value: string) => void): HTMLInputElement => {
    const input = el("input");
    input.type = "text";
    input.maxLength = max;
    input.value = value;
    input.placeholder = placeholder;
    input.addEventListener("input", () => onInput(input.value));
    return input;
  };

  const nameZh = textInput(ed.nameZh, MAX_NAME, t.namePlaceholder, (value) => {
    ed.nameZh = value;
  });
  nameZh.dataset.key = "ed-name";
  nameZh.setAttribute("aria-label", t.nameLabel);
  const nameEn = textInput(ed.nameEn, MAX_NAME, t.nameEnPlaceholder, (value) => {
    ed.nameEn = value;
  });
  nameEn.setAttribute("aria-label", t.nameEnLabel);
  const two = el("div", "ed-two");
  two.append(field(t.nameLabel, nameZh), field(t.nameEnLabel, nameEn));
  box.append(two);

  const catField = el("div", "ed-field");
  catField.append(el("span", "ed-label", t.categoryLabel));
  const cat = document.createElement("nt-select") as NtSelect;
  cat.append(...CATEGORIES.map((category) => new Option(t.categories[category], category)));
  cat.setAttribute("value", ed.category);
  cat.setAttribute("aria-label", t.categoryLabel);
  cat.addEventListener("change", () => {
    ed.category = cat.value as Category;
  });
  catField.append(cat);
  box.append(catField);

  const summaryZh = textInput(ed.summaryZh, MAX_SUMMARY, t.summaryPlaceholder, (value) => {
    ed.summaryZh = value;
  });
  summaryZh.setAttribute("aria-label", t.summaryLabel);
  box.append(field(t.summaryLabel, summaryZh));
  const summaryEn = textInput(ed.summaryEn, MAX_SUMMARY, t.summaryEnPlaceholder, (value) => {
    ed.summaryEn = value;
  });
  summaryEn.setAttribute("aria-label", `${t.summaryLabel} (EN)`);
  box.append(field(`${t.summaryLabel} (EN)`, summaryEn));

  const sectionHead = el("div", "ed-section-head");
  sectionHead.append(el("span", "ed-label", t.tasksLabel));
  const add = ntButton(t.addTask, "tonal", "small-btn");
  add.addEventListener("click", () => {
    const key = nextFreeKey(ed);
    ed.tasks.push({ key, title: "", note: "", duration: 1, prereqs: [] });
    ed.errors = [];
    void render();
  });
  sectionHead.append(add);
  box.append(sectionHead);

  const tasksBox = el("div", "ed-tasks");
  ed.tasks.forEach((task, index) => {
    const row = el("div", "ed-task");
    const top = el("div", "ed-task-top");
    top.append(el("span", "ed-num", String(index + 1)));
    const title = textInput(task.title, 40, t.taskTitlePlaceholder, (value) => {
      task.title = value;
    });
    title.classList.add("ed-task-title");
    title.dataset.key = `ed-title:${task.key}`;
    title.setAttribute("aria-label", `${t.taskTitlePlaceholder} ${index + 1}`);
    const durLabel = el("label", "ed-dur");
    durLabel.append(el("span", "ed-dur-label", t.durationLabel));
    const dur = el("input", "ed-duration");
    dur.type = "number";
    dur.min = String(MIN_DURATION);
    dur.max = String(MAX_DURATION);
    dur.step = "1";
    dur.inputMode = "numeric";
    dur.value = String(task.duration);
    dur.setAttribute("aria-label", `${t.durationLabel} ${index + 1}`);
    dur.addEventListener("change", () => {
      const n = Math.round(Number(dur.value));
      const value = Number.isFinite(n) ? Math.min(MAX_DURATION, Math.max(MIN_DURATION, n)) : MIN_DURATION;
      task.duration = value;
      dur.value = String(value);
    });
    durLabel.append(dur, el("span", "ed-dur-unit", t.daysUnit));
    const del = ntButton(t.deleteTask, "danger", "small-btn");
    del.addEventListener("click", () => {
      ed.tasks = ed.tasks.filter((entry) => entry.key !== task.key);
      for (const other of ed.tasks) other.prereqs = other.prereqs.filter((key) => key !== task.key);
      ed.openPre.delete(task.key);
      ed.errors = [];
      void render();
    });
    top.append(title, durLabel, del);
    row.append(top);

    const note = textInput(task.note, 200, t.taskNotePlaceholder, (value) => {
      task.note = value;
    });
    note.classList.add("ed-note");
    note.setAttribute("aria-label", `${t.taskNotePlaceholder} ${index + 1}`);
    row.append(note);

    const details = document.createElement("details");
    details.className = "ed-after";
    details.open = ed.openPre.has(task.key);
    details.addEventListener("toggle", () => {
      if (details.open) ed.openPre.add(task.key);
      else ed.openPre.delete(task.key);
    });
    const summary = document.createElement("summary");
    summary.textContent = t.prereqToggle(task.prereqs.length);
    details.append(summary);
    details.append(el("div", "ed-pre-hint", t.prereqHint));
    const preWrap = el("div", "ed-prereqs");
    for (const other of ed.tasks) {
      if (other.key === task.key) continue;
      const label = el("label", "ed-pre");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = task.prereqs.includes(other.key);
      check.addEventListener("change", () => {
        if (check.checked) {
          if (!task.prereqs.includes(other.key)) task.prereqs.push(other.key);
        } else {
          task.prereqs = task.prereqs.filter((key) => key !== other.key);
        }
        ed.errors = [];
        void render();
      });
      label.append(check, el("span", "", other.title.trim() || other.key));
      preWrap.append(label);
    }
    details.append(preWrap);
    row.append(details);
    tasksBox.append(row);
  });
  box.append(tasksBox);

  // Live cycle check and saved errors.
  const cycle = cycleOf(ed.tasks);
  if (cycle.length) box.append(el("p", "ed-cycle", t.editorCycle(cycle.join(" → "))));
  const cycleText = t.editorCycle(cycle.join(" → "));
  if (ed.errors.length && !(cycle.length && ed.errors.length === 1 && ed.errors[0] === cycleText)) {
    const list = el("ul", "err-list");
    for (const message of ed.errors) list.append(el("li", "", message));
    box.append(list);
  }

  const actions = el("div", "ed-actions");
  const save = ntButton(t.save, undefined, "small-btn");
  save.dataset.key = "ed-save";
  save.toggleAttribute("disabled", cycle.length > 0);
  save.addEventListener("click", () => void saveEditor(t));
  const cancel = ntButton(t.cancel, "text", "small-btn");
  cancel.addEventListener("click", () => {
    editor = null;
    void render();
  });
  actions.append(save, cancel);
  box.append(actions);
  view.append(box);
}

// ---------------------------------------------------------------- events + start

tabsEl.addEventListener("change", () => {
  tab = tabsEl.value as Tab;
  notice = null;
  noticeWarn = false;
  void render();
});

nt.on("data", () => void render());
nt.on("context", () => void render());

void (async () => {
  myTemplates = await readMyTemplates();
  await render();
})();
