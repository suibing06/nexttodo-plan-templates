// Every word the page says, in Chinese and English.
import type { Category, Origin, TemplateIssue } from "./model";

const zh = {
  subtitle: "选个模板，自动排好工期、依赖和关键路径；也能从截止日倒排",
  tabs: { templates: "模板", active: "进行中", mine: "我的模板" },
  aiNote: "AI 定制计划（一句话生成模板）将在 NextTodo 1.2 后提供",
  categories: { study: "学习", work: "工作", life: "生活", project: "项目" } as Record<Category, string>,
  filterAll: "全部",
  builtIn: "内置",
  mineTag: "我的",
  cardMeta: (category: string, n: number, days: number) => `${category} · ${n} 个事项 · 约 ${days} 天`,
  cardMetaNoDays: (category: string, n: number) => `${category} · ${n} 个事项`,
  detailMeta: (n: number, days: number) => `${n} 个事项 · 关键路径约 ${days} 天`,
  detailMetaNoDays: (n: number) => `${n} 个事项`,
  modeStart: "从开始日正排",
  modeDeadline: "从截止日倒排",
  startLabel: "开始日期",
  deadlineLabel: "目标截止日",
  summaryStart: (n: number, days: number, from: string, to: string) => `共 ${n} 项 · 总工期 ${days} 天 · ${from} → ${to}`,
  summaryDeadline: (latestStart: string, target: string) => `最晚 ${latestStart} 开始，${target} 前完成`,
  summaryDeadlineLate: (latestStart: string, lateDays: number, end: string) =>
    `最晚开始日 ${latestStart} 已过去 ${lateDays} 天，按今天开始预计 ${end} 完成，比目标晚 ${lateDays} 天`,
  totalDaysLine: (n: number, days: number) => `共 ${n} 项 · 总工期 ${days} 天`,
  criticalPath: (names: string) => `关键路径：${names}`,
  criticalBadge: "关键",
  taskRange: (days: number, start: string, due: string) => `${days} 天 · ${start} → ${due}`,
  durationDays: (n: number) => `${n} 天`,
  taskOff: "不套用",
  scheduleCycle: (keys: string) => `有循环依赖：${keys}，请取消勾选相关任务`,
  scheduleMissing: (keys: string) => `依赖引用了不存在的任务：${keys}`,
  scheduleInvalid: (key: string) => `“${key}”的工期必须是 1–90 的整数天`,
  scheduleEmpty: "至少保留 1 个任务",
  folderLabel: "目标文件夹",
  newFolder: "新建文件夹",
  chooseFolder: "选文件夹",
  existingFolder: "已有文件夹",
  backToNew: "改回新建",
  folderPlaceholder: "文件夹名称",
  folderHint: "同名文件夹会自动加序号（如「毕业论文 2」）；也可以选一个已有文件夹",
  folderSaveAs: (name: string) => `同名已存在，将保存为「${name}」`,
  apply: "套用模板",
  applying: "套用中…",
  copyBuiltin: "复制为我的模板",
  editTemplate: "编辑模板",
  applyHint: "取消勾选任一行会立刻重算；这里显示的起止日期就是套用后写进事项的日期",
  applied: (n: number) => `已生成 ${n} 个事项`,
  readonly: "这个文件夹只读，换个位置吧",
  folderGone: "选中的文件夹已不存在，请重选",
  applyFailed: (message: string) => `套用失败：${message}`,
  boardSoon: "进行中看板将在下一批加入",
  boardSoonSub: "套用过的项目已经记下，下一批就能在这里看到进度、逾期和下一关键任务",
  // My templates
  newTemplate: "新建模板",
  importTemplate: "导入模板",
  mineEmpty: "还没有自己的模板",
  mineEmptySub: "新建一个模板，或粘贴 JSON 导入；内置模板也能复制后修改",
  origin: { new: "新建", copy: "复制内置", import: "导入", folder: "从文件夹" } as Record<Origin, string>,
  use: "使用",
  edit: "编辑",
  copyJson: "复制 JSON",
  delete: "删除",
  deleteAsk: (name: string) => `删除模板“${name}”？`,
  deleted: "已删除模板",
  jsonTitle: "模板 JSON",
  jsonHint: (file: string) => `可手动全选复制；保存成文件时可命名为 ${file}`,
  close: "关闭",
  importTitle: "导入模板",
  importHint: "粘贴模板 JSON（像导出的 template-xxx.json 内容）",
  importPlaceholder: "粘贴 JSON…",
  importBtn: "导入",
  cancel: "取消",
  imported: "已导入模板",
  importFailed: "导入失败，请按下面的提示修改",
  // Editor
  editorTitles: { new: "新建模板", edit: "编辑模板", copy: "复制为我的模板" },
  nameLabel: "名称（中文）",
  namePlaceholder: "如：社团招新",
  nameEnLabel: "英文名（可选）",
  nameEnPlaceholder: "留空则用中文名",
  categoryLabel: "分类",
  summaryLabel: "一句话简介（可选）",
  summaryPlaceholder: "这个模板做什么",
  summaryEnPlaceholder: "English summary (optional)",
  tasksLabel: "任务与工期",
  addTask: "添加任务",
  taskTitlePlaceholder: "任务标题",
  taskNotePlaceholder: "备注（可选）",
  durationLabel: "工期",
  daysUnit: "天",
  prereqLabel: "前置",
  prereqToggle: (n: number) => `前置（${n}）`,
  prereqHint: "这些任务完成后，本任务才能开始",
  deleteTask: "删除",
  save: "保存模板",
  saveOk: "模板已保存",
  editorNameMissing: "名称不能为空",
  editorNameLong: "名称最多 40 字",
  editorSummaryLong: "简介最多 60 字",
  editorNoTasks: "至少要有 1 个任务",
  editorTooManyTasks: (max: number) => `最多 ${max} 个任务`,
  editorTitleMissing: (i: number) => `第 ${i} 个任务：标题不能为空`,
  editorTitleLong: (i: number) => `第 ${i} 个任务：标题最多 40 字`,
  editorDurationBad: (i: number) => `第 ${i} 个任务：工期必须是 1–90 的整数天`,
  editorDupKey: (key: string) => `任务 key 重复：${key}`,
  editorCycle: (keys: string) => `有循环依赖：${keys}`,
  editorNameFallback: "未命名模板",
  // Issues from imported / stored templates
  issueNotObject: "不是有效的模板 JSON",
  issueNoTasks: "至少要有一个任务",
  issueTooManyTasks: (max: number) => `最多 ${max} 个任务`,
  issueTask: (index: number, reason: string, key?: string) => {
    const why =
      reason === "key"
        ? "key 不能为空且不超过 64 字"
        : reason === "duplicate"
          ? `key 重复：${key ?? ""}`
          : reason === "duration"
            ? "工期必须是 1–90 的整数"
            : "标题不能为空且不超过 200 字";
    return `第 ${index + 1} 个任务：${why}`;
  },
  issueDep: (index: number, reason: string, key?: string) =>
    `第 ${index + 1} 条依赖：${reason === "shape" ? "要写成 [前置 key, 后续 key]" : `引用了不存在的任务：${key ?? ""}`}`,
  issueCycle: (keys: string) => `有循环依赖：${keys}`,
  applyError: (message: string) => `操作失败：${message}`,
  genericError: "操作失败，请稍后再试",
};

const en: typeof zh = {
  subtitle: "Pick a template and let it lay out durations, dependencies and the critical path — forwards or from a deadline",
  tabs: { templates: "Templates", active: "In progress", mine: "My templates" },
  aiNote: "AI plans (one sentence to a template) are planned for NextTodo 1.2",
  categories: { study: "Study", work: "Work", life: "Life", project: "Project" },
  filterAll: "All",
  builtIn: "Built-in",
  mineTag: "Mine",
  cardMeta: (category: string, n: number, days: number) => `${category} · ${n} tasks · about ${days} days`,
  cardMetaNoDays: (category: string, n: number) => `${category} · ${n} tasks`,
  detailMeta: (n: number, days: number) => `${n} tasks · critical path about ${days} days`,
  detailMetaNoDays: (n: number) => `${n} tasks`,
  modeStart: "From start date",
  modeDeadline: "From deadline",
  startLabel: "Start date",
  deadlineLabel: "Target deadline",
  summaryStart: (n: number, days: number, from: string, to: string) => `${n} tasks · ${days} days in total · ${from} → ${to}`,
  summaryDeadline: (latestStart: string, target: string) => `Start by ${latestStart} to finish by ${target}`,
  summaryDeadlineLate: (latestStart: string, lateDays: number, end: string) =>
    `The latest start (${latestStart}) passed ${lateDays} days ago; starting today, this finishes ${end}, ${lateDays} days after the target`,
  totalDaysLine: (n: number, days: number) => `${n} tasks · ${days} days in total`,
  criticalPath: (names: string) => `Critical path: ${names}`,
  criticalBadge: "Critical",
  taskRange: (days: number, start: string, due: string) => `${days} days · ${start} → ${due}`,
  durationDays: (n: number) => `${n} ${n === 1 ? "day" : "days"}`,
  taskOff: "Skipped",
  scheduleCycle: (keys: string) => `Circular dependency: ${keys}; untick the tasks involved`,
  scheduleMissing: (keys: string) => `Dependencies point at missing tasks: ${keys}`,
  scheduleInvalid: (key: string) => `The duration of “${key}” must be a whole number from 1 to 90 days`,
  scheduleEmpty: "Keep at least one task",
  folderLabel: "Destination folder",
  newFolder: "New folder",
  chooseFolder: "Choose folder",
  existingFolder: "Existing folder",
  backToNew: "New folder instead",
  folderPlaceholder: "Folder name",
  folderHint: "A duplicate name gets a number, like “Graduation Thesis 2”; or pick an existing folder",
  folderSaveAs: (name: string) => `That name exists; it will be saved as “${name}”`,
  apply: "Apply template",
  applying: "Applying…",
  copyBuiltin: "Copy to My templates",
  editTemplate: "Edit template",
  applyHint: "Untick a row to recalc at once; the dates shown here are what gets written into the tasks",
  applied: (n: number) => `Created ${n} ${n === 1 ? "task" : "tasks"}`,
  readonly: "That folder is read-only; pick another place",
  folderGone: "The chosen folder no longer exists; please pick another",
  applyFailed: (message: string) => `Could not apply: ${message}`,
  boardSoon: "The project board arrives in the next batch",
  boardSoonSub: "Applied projects are already recorded; progress, overdue tasks and the next critical task will show here",
  newTemplate: "New template",
  importTemplate: "Import template",
  mineEmpty: "No templates of your own yet",
  mineEmptySub: "Make one, or paste a JSON template to import; a built-in template can be copied and changed too",
  origin: { new: "New", copy: "Copied", import: "Imported", folder: "From folder" },
  use: "Use",
  edit: "Edit",
  copyJson: "Copy JSON",
  delete: "Delete",
  deleteAsk: (name: string) => `Delete the template “${name}”?`,
  deleted: "Template deleted",
  jsonTitle: "Template JSON",
  jsonHint: (file: string) => `Select it all to copy; save as ${file} if you want a file`,
  close: "Close",
  importTitle: "Import a template",
  importHint: "Paste template JSON (the contents of an exported template-xxx.json)",
  importPlaceholder: "Paste JSON…",
  importBtn: "Import",
  cancel: "Cancel",
  imported: "Template imported",
  importFailed: "Import failed; see the messages below",
  editorTitles: { new: "New template", edit: "Edit template", copy: "Copy to My templates" },
  nameLabel: "Name (Chinese)",
  namePlaceholder: "e.g. Club recruitment",
  nameEnLabel: "English name (optional)",
  nameEnPlaceholder: "Empty uses the Chinese name",
  categoryLabel: "Category",
  summaryLabel: "One-line summary (optional)",
  summaryPlaceholder: "What this template is for",
  summaryEnPlaceholder: "English summary (optional)",
  tasksLabel: "Tasks and durations",
  addTask: "Add task",
  taskTitlePlaceholder: "Task title",
  taskNotePlaceholder: "Note (optional)",
  durationLabel: "Duration",
  daysUnit: "days",
  prereqLabel: "After",
  prereqToggle: (n: number) => `After (${n})`,
  prereqHint: "This task can start once these are done",
  deleteTask: "Remove",
  save: "Save template",
  saveOk: "Template saved",
  editorNameMissing: "Name is required",
  editorNameLong: "Name is at most 40 characters",
  editorSummaryLong: "Summary is at most 60 characters",
  editorNoTasks: "Keep at least one task",
  editorTooManyTasks: (max: number) => `At most ${max} tasks`,
  editorTitleMissing: (i: number) => `Task ${i}: title is required`,
  editorTitleLong: (i: number) => `Task ${i}: title is at most 40 characters`,
  editorDurationBad: (i: number) => `Task ${i}: duration must be a whole number from 1 to 90 days`,
  editorDupKey: (key: string) => `Duplicate task key: ${key}`,
  editorCycle: (keys: string) => `Circular dependency: ${keys}`,
  editorNameFallback: "Untitled template",
  issueNotObject: "Not a valid template JSON",
  issueNoTasks: "At least one task is needed",
  issueTooManyTasks: (max: number) => `At most ${max} tasks`,
  issueTask: (index: number, reason: string, key?: string) => {
    const why =
      reason === "key"
        ? "key must be non-empty and at most 64 characters"
        : reason === "duplicate"
          ? `duplicate key: ${key ?? ""}`
          : reason === "duration"
            ? "duration must be a whole number from 1 to 90"
            : "title must be non-empty and at most 200 characters";
    return `Task ${index + 1}: ${why}`;
  },
  issueDep: (index: number, reason: string, key?: string) =>
    `Dependency ${index + 1}: ${reason === "shape" ? "write it as [before key, after key]" : `points at a missing task: ${key ?? ""}`}`,
  issueCycle: (keys: string) => `Circular dependency: ${keys}`,
  applyError: (message: string) => `Something went wrong: ${message}`,
  genericError: "Something went wrong; please try again",
};

export type Text = typeof zh;

/** The interface text in the language NextTodo is in. */
export const say = (): Text => (nt.context.language === "en" ? en : zh);

export function issueText(issue: TemplateIssue, t: Text): string {
  switch (issue.code) {
    case "notObject":
      return t.issueNotObject;
    case "noTasks":
      return t.issueNoTasks;
    case "tooManyTasks":
      return t.issueTooManyTasks(issue.max);
    case "badTask":
      return t.issueTask(issue.index, issue.reason, issue.key);
    case "badDeps":
      return t.issueDep(issue.index, issue.reason, issue.key);
    case "cycle":
      return t.issueCycle(issue.keys.join(" → "));
  }
}
