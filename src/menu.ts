// The folder menu's "Add from template" dialog: pick a template, choose forwards or from a deadline,
// and add all of its tasks and dependencies to the folder the menu was opened on (`nt.context.folder`).
import "./menu.css";
import type { Folder, PluginOp } from "@nexttodo/plugin";
import { BUILTIN_TEMPLATES } from "./data/templates";
import { readMyTemplates } from "./model";
import { addDays, schedule, todayLocal, type SchedMode, type ScheduleResult } from "./schedule";
import { type Text, say } from "./text";
import type { Template } from "./model";

type NtSegmented = HTMLElement & { value: string };

const mainEl = document.querySelector<HTMLElement>("#main")!;

let myTemplates: Template[] = [];
let selectedId: string | null = BUILTIN_TEMPLATES[0]?.id ?? null;
let mode: SchedMode = "start";
let startDate = todayLocal();
let deadlineDate = addDays(todayLocal(), 30);
let applying = false;
let renderSeq = 0;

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

function localized(text: { zh: string; en: string }): string {
  return nt.context.language === "en" ? text.en || text.zh : text.zh;
}

function md(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

function scheduleErrorText(result: ScheduleResult & { ok: false }, t: Text): string {
  if (result.error === "cycle") return t.scheduleCycle(result.keys.join(" → "));
  if (result.error === "missing") return t.scheduleMissing(result.keys.join("、"));
  if (result.error === "invalid") return t.scheduleInvalid(result.keys[0] ?? "");
  return t.scheduleEmpty;
}

function errorText(error: unknown, t: Text): string {
  const code = error !== null && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
  if (code === "forbidden") return t.menuReadonly;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return message || (typeof code === "string" ? code : t.genericError);
}

function currentSchedule(template: Template): ScheduleResult {
  return schedule({
    tasks: template.tasks.map((task) => ({ key: task.key, duration: task.duration })),
    deps: template.deps,
    mode,
    date: mode === "start" ? startDate : deadlineDate,
    today: todayLocal(),
  });
}

async function render(): Promise<void> {
  const seq = ++renderSeq;
  const t = say();
  document.documentElement.lang = nt.context.language;
  mainEl.dataset.layout = nt.context.layout;
  const folderId = nt.context.folder ?? null;
  let data: Awaited<ReturnType<typeof nt.data>> | null = null;
  try {
    data = await nt.data();
  } catch {
    data = null;
  }
  let mine: Template[];
  try {
    mine = await readMyTemplates();
  } catch {
    mine = myTemplates;
  }
  if (seq !== renderSeq) return;
  myTemplates = mine;
  const all = [...BUILTIN_TEMPLATES, ...myTemplates];
  if (!all.some((template) => template.id === selectedId)) selectedId = all[0]?.id ?? null;
  const folder: Folder | null = folderId && data ? (data.folders.find((entry) => entry.id === folderId) ?? null) : null;
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.key : undefined;

  mainEl.replaceChildren();
  // The host dialog already shows the menu item's title and a close button, so the page starts with the folder line.
  if (!folder) {
    mainEl.append(el("p", "m-error", t.menuNoFolder));
    return;
  }
  mainEl.append(el("p", "m-sub", t.menuSubtitle(folder.name)));

  // Template list: built-in and mine.
  const chips = el("div", "m-chips");
  chips.setAttribute("role", "listbox");
  chips.setAttribute("aria-label", t.menuTitle);
  for (const template of all) {
    const on = template.id === selectedId;
    const chip = el("button", `m-chip${on ? " on" : ""}`);
    chip.type = "button";
    chip.dataset.key = `m-chip:${template.id}`;
    chip.setAttribute("role", "option");
    chip.setAttribute("aria-selected", String(on));
    chip.append(el("span", "m-chip-name", localized(template.name)));
    if (template.origin) chip.append(el("span", "m-chip-tag", t.mineTag));
    chip.addEventListener("click", () => {
      selectedId = template.id;
      void render();
    });
    chips.append(chip);
  }
  mainEl.append(chips);

  const template = all.find((entry) => entry.id === selectedId);
  if (!template) {
    mainEl.append(el("p", "m-hint", t.menuSelectTemplate));
    return;
  }
  const today = todayLocal();
  const full = schedule({
    tasks: template.tasks.map((task) => ({ key: task.key, duration: task.duration })),
    deps: template.deps,
    mode: "start",
    date: today,
    today,
  });
  mainEl.append(el("p", "m-meta", full.ok ? t.cardMeta(t.categories[template.category], template.tasks.length, full.criticalDays) : t.cardMetaNoDays(t.categories[template.category], template.tasks.length)));
  mainEl.append(el("p", "m-summary", localized(template.summary)));

  // Forwards from a start date, or backwards from a deadline.
  const modeRow = el("div", "m-mode-row");
  const seg = document.createElement("nt-segmented") as NtSegmented;
  seg.append(new Option(t.modeStart, "start"), new Option(t.modeDeadline, "deadline"));
  seg.setAttribute("value", mode);
  seg.setAttribute("aria-label", t.modeStart);
  seg.addEventListener("change", () => {
    mode = seg.value as SchedMode;
    void render();
  });
  const dateBtn = el("button", "m-date-btn");
  dateBtn.type = "button";
  dateBtn.dataset.key = "m-date";
  dateBtn.textContent = `${mode === "start" ? t.startLabel : t.deadlineLabel} ${mode === "start" ? startDate : deadlineDate}`;
  dateBtn.addEventListener("click", async () => {
    const picked = await nt.ui.pickDate();
    if (!picked) return;
    if (mode === "start") startDate = picked;
    else deadlineDate = picked;
    void render();
  });
  modeRow.append(seg, dateBtn);
  mainEl.append(modeRow);

  const sched = currentSchedule(template);
  const box = el("div", "m-box");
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
    box.append(el("div", "m-box-line", line));
    box.append(el("div", "m-box-sub", t.criticalPath(pathNames)));
  } else {
    box.classList.add("error");
    box.append(el("div", "m-box-line", scheduleErrorText(sched, t)));
  }
  mainEl.append(box);
  if (seq !== renderSeq) return;

  // The dates of every task, folded away so the dialog stays short.
  if (sched.ok) {
    const details = document.createElement("details");
    details.className = "m-details";
    const summary = document.createElement("summary");
    summary.textContent = t.menuOpenDetail(sched.items.length);
    details.append(summary);
    const list = el("div", "m-tasks");
    for (const task of template.tasks) {
      const item = sched.items.find((entry) => entry.key === task.key);
      if (!item) continue;
      const row = el("div", "m-task");
      row.append(el("span", "m-task-title", task.title));
      row.append(el("span", "m-task-right", t.taskRange(item.duration, md(item.start), md(item.due))));
      list.append(row);
    }
    details.append(list);
    mainEl.append(details);
  }

  const actions = el("div", "m-actions");
  const apply = ntButton(applying ? t.applying : t.apply, undefined, "m-apply");
  apply.dataset.key = "m-apply";
  apply.toggleAttribute("disabled", applying || !sched.ok);
  apply.addEventListener("click", () => void applyNow(template, folder, t));
  actions.append(apply);
  mainEl.append(actions);

  if (focused) mainEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

async function applyNow(template: Template, folder: Folder, t: Text): Promise<void> {
  if (applying) return;
  const sched = currentSchedule(template);
  if (!sched.ok) {
    void nt.ui.toast(scheduleErrorText(sched, t));
    return;
  }
  const ops: PluginOp[] = [];
  const idByKey: Record<string, string> = {};
  for (const task of template.tasks) {
    const item = sched.items.find((entry) => entry.key === task.key)!;
    const id = nt.id();
    idByKey[task.key] = id;
    ops.push({
      op: "task.create",
      id,
      folder_id: folder.id,
      title: task.title,
      start: item.start,
      due: { date: item.due },
      ...(task.note ? { description: task.note } : {}),
    });
  }
  for (const [before, after] of template.deps) {
    if (idByKey[before] && idByKey[after]) ops.push({ op: "dep.add", before: idByKey[before], after: idByKey[after] });
  }
  applying = true;
  const button = mainEl.querySelector<HTMLElement>('[data-key="m-apply"]');
  if (button) {
    button.textContent = t.applying;
    button.setAttribute("disabled", "");
  }
  try {
    await nt.apply(ops);
  } catch (error) {
    applying = false;
    const code = error !== null && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
    if (code === "forbidden") void nt.ui.toast(t.menuReadonly);
    else if (code === "not_found") {
      void nt.ui.toast(t.menuNoFolder);
      void render();
      return;
    } else void nt.ui.toast(t.menuApplyFailed(errorText(error, t)));
    void render();
    return;
  }
  applying = false;
  void nt.ui.toast(t.menuApplied(sched.items.length));
  await nt.ui.close();
}

nt.on("data", () => void render());
nt.on("context", () => void render());
void render();
