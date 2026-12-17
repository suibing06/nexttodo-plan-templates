// Tests for the second batch's pure parts: the In-progress board's stats / next critical task,
// and creating a template from a folder (with its subfolders).
import test from "node:test";
import assert from "node:assert/strict";
import { boardStats, nextCritical, subtreeIds, taskSpan, type BoardTask } from "../src/board.ts";
import { templateFromFolder, type FolderTask } from "../src/folder-template.ts";
import { validateTemplateBody } from "../src/model.ts";

const task = (over: Partial<BoardTask> & { id: string }): BoardTask => ({
  number: 0,
  folder_id: "f1",
  title: over.id,
  description: "",
  done_at: null,
  dropped: false,
  start: null,
  due: null,
  ...over,
});

test("subtreeIds follows parent_id to any depth and stops at other roots", () => {
  const folders = [
    { id: "f1", parent_id: null },
    { id: "f2", parent_id: "f1" },
    { id: "f3", parent_id: "f2" },
    { id: "f4", parent_id: null },
  ];
  assert.deepEqual([...subtreeIds(folders, "f1")].sort(), ["f1", "f2", "f3"]);
  assert.deepEqual([...subtreeIds(folders, "f4")].sort(), ["f4"]);
  assert.deepEqual([...subtreeIds(folders, "missing")].sort(), ["missing"]);
});

test("taskSpan counts both ends and falls back to 1 day", () => {
  assert.equal(taskSpan({ start: "2026-12-17", due: "2026-12-17" }), 1);
  assert.equal(taskSpan({ start: "2026-12-17", due: "2026-12-19" }), 3);
  assert.equal(taskSpan({ start: "2026-12-17", due: null }), 1);
  assert.equal(taskSpan({ start: null, due: "2026-12-17" }), 1);
  assert.equal(taskSpan({ start: null, due: null }), 1);
  // A due before the start still counts as one day.
  assert.equal(taskSpan({ start: "2026-12-20", due: "2026-12-10" }), 1);
});

test("boardStats: done_at counts as finished (done or dropped), overdue ignores dropped and future, sample is the earliest due", () => {
  const tasks = [
    task({ id: "a", number: 2, start: "2026-12-10", due: "2026-12-11" }),
    task({ id: "b", number: 1, start: "2026-12-12", due: "2026-12-14", done_at: 5 }),
    task({ id: "c", number: 3, start: "2026-11-01", due: "2026-12-01", done_at: 6, dropped: true }),
    task({ id: "d", number: 4, start: "2026-12-12", due: "2026-12-13" }),
    task({ id: "e", number: 5, start: "2026-12-20", due: "2026-12-25" }),
    task({ id: "f", number: 6, start: "2026-12-01", due: null }),
  ];
  const stats = boardStats(tasks, [], "2026-12-17");
  assert.equal(stats.total, 6);
  assert.equal(stats.done, 2);
  assert.equal(stats.overdueCount, 2);
  assert.deepEqual(stats.overdueSample, { id: "a", title: "a", due: "2026-12-11" });
  // With no dependencies each open task is its own chain; the longest is e (6 days), so it is the next critical task.
  assert.equal(stats.next?.id, "e");
});

test("nextCritical picks the earliest start on the critical chain and follows completions", () => {
  // Chain a(3) → b(3) → c(2) = 8 days; a(3) → p(1) is a parallel branch.
  const make = (done: string[]): BoardTask[] => [
    task({ id: "a", number: 1, start: "2026-01-01", due: "2026-01-03", done_at: done.includes("a") ? 1 : null }),
    task({ id: "b", number: 2, start: "2026-01-04", due: "2026-01-06", done_at: done.includes("b") ? 1 : null }),
    task({ id: "c", number: 3, start: "2026-01-07", due: "2026-01-08", done_at: done.includes("c") ? 1 : null }),
    task({ id: "p", number: 4, start: "2026-01-04", due: "2026-01-04", done_at: done.includes("p") ? 1 : null }),
  ];
  const deps = [
    { before: "a", after: "b" },
    { before: "b", after: "c" },
    { before: "a", after: "p" },
  ];
  assert.equal(nextCritical(make([]), deps)?.id, "a");
  assert.equal(nextCritical(make(["a"]), deps)?.id, "b");
  assert.equal(nextCritical(make(["a", "b"]), deps)?.id, "c");
  assert.equal(nextCritical(make(["a", "b", "c"]), deps)?.id, "p");
  assert.equal(nextCritical(make(["a", "b", "c", "p"]), deps), null);
  // An overdue open task is still the next critical task until it is finished.
  assert.equal(nextCritical(make([]), deps)?.start, "2026-01-01");
});

test("nextCritical takes the longest chain, not the earliest start overall", () => {
  // A chain (3+5+4 = 12 days) starts later than the short B chain (2+3 = 5 days).
  const tasks = [
    task({ id: "a1", number: 1, start: "2026-02-01", due: "2026-02-03" }),
    task({ id: "a2", number: 2, start: "2026-02-04", due: "2026-02-08" }),
    task({ id: "a3", number: 3, start: "2026-02-09", due: "2026-02-12" }),
    task({ id: "b1", number: 4, start: "2026-01-01", due: "2026-01-02" }),
    task({ id: "b2", number: 5, start: "2026-01-03", due: "2026-01-05" }),
  ];
  const deps = [
    { before: "a1", after: "a2" },
    { before: "a2", after: "a3" },
    { before: "b1", after: "b2" },
  ];
  assert.equal(nextCritical(tasks, deps)?.id, "a1");
  // Finish the chain's first task: the chain is still the longest (a2 → a3 = 9 days).
  tasks[0].done_at = 1;
  assert.equal(nextCritical(tasks, deps)?.id, "a2");
  // Finish the whole A chain: only B remains.
  tasks[1].done_at = 1;
  tasks[2].done_at = 1;
  assert.equal(nextCritical(tasks, deps)?.id, "b1");
});

test("nextCritical ignores dropped tasks, handles missing dates and cycles, and returns null when nothing is open", () => {
  assert.equal(nextCritical([], []), null);
  assert.equal(nextCritical([task({ id: "x", done_at: 3 })], []), null);
  assert.equal(nextCritical([task({ id: "x", done_at: 3, dropped: true })], []), null);
  // No dates: both count as 1 day; the chain's first task wins.
  assert.equal(nextCritical([task({ id: "x", number: 1 }), task({ id: "y", number: 2 })], [{ before: "x", after: "y" }])?.id, "x");
  // A dropped task is not part of the plan; only the open one is shown.
  const tasks = [task({ id: "open", number: 2, start: "2026-03-01", due: "2026-03-02" }), task({ id: "dropped", number: 1, start: "2026-01-01", due: "2026-01-02", done_at: 9, dropped: true })];
  assert.equal(nextCritical(tasks, [])?.id, "open");
  // A cycle among open tasks must not hang or vanish: fall back to the earliest starting one.
  const cycle = [
    task({ id: "x", number: 1, start: "2026-01-05", due: "2026-01-06" }),
    task({ id: "y", number: 2, start: "2026-01-01", due: "2026-01-02" }),
  ];
  assert.equal(nextCritical(cycle, [{ before: "x", after: "y" }, { before: "y", after: "x" }])?.id, "y");
});

// ---------------------------------------------------------------- template from a folder

const folders = [
  { id: "root", parent_id: null, name: "论文" },
  { id: "sub", parent_id: "root", name: "资料" },
  { id: "other", parent_id: null, name: "别处" },
  { id: "empty", parent_id: null, name: "空文件夹" },
];

const folderTask = (over: Partial<FolderTask> & { id: string; folder_id: string }): FolderTask => ({
  number: 0,
  title: over.id,
  description: "",
  done_at: null,
  dropped: false,
  start: null,
  due: null,
  ...over,
});

test("templateFromFolder keeps open tasks in the folder and its subfolders, with dates turned into 1–90 day durations", () => {
  const tasks: FolderTask[] = [
    folderTask({ id: "a", number: 1, folder_id: "root", title: "写开题", description: "含研究背景与方法", start: "2026-12-17", due: "2026-12-21" }),
    folderTask({ id: "b", number: 2, folder_id: "sub", title: "查资料", start: "2026-12-20", due: "2026-12-20" }),
    folderTask({ id: "c", number: 3, folder_id: "root", title: "已完成项", start: "2026-12-01", due: "2026-12-02", done_at: 10 }),
    folderTask({ id: "d", number: 4, folder_id: "root", title: "放弃项", start: "2026-12-01", due: "2026-12-02", done_at: 11, dropped: true }),
    folderTask({ id: "e", number: 5, folder_id: "other", title: "别的文件夹", start: "2026-12-01", due: "2026-12-02" }),
    folderTask({ id: "f", number: 6, folder_id: "root", title: "超长项", start: "2026-01-01", due: "2026-06-01" }),
    folderTask({ id: "g", number: 7, folder_id: "sub", title: "倒挂项", start: "2026-12-20", due: "2026-12-10" }),
    folderTask({ id: "h", number: 8, folder_id: "root", title: "没日期" }),
  ];
  const deps = [
    { before: "a", after: "b" },
    { before: "a", after: "b" },
    { before: "a", after: "c" },
    { before: "a", after: "e" },
    { before: "d", after: "b" },
  ];
  const built = templateFromFolder({ folderId: "root", folders, tasks, deps, id: "my-test", folderName: "论文" });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.clampedOver, 1);
  assert.equal(built.clampedUnder, 1);
  const tpl = built.template;
  assert.equal(tpl.id, "my-test");
  assert.equal(tpl.origin, "folder");
  assert.deepEqual(tpl.name, { zh: "论文", en: "论文" });
  assert.equal(tpl.category, "project");
  assert.deepEqual(tpl.summary, { zh: "来自文件夹「论文」，共 5 项", en: "From folder “论文”, 5 tasks" });
  assert.deepEqual(tpl.tasks.map((entry) => entry.key), ["a", "b", "f", "g", "h"]);
  assert.deepEqual(tpl.tasks.map((entry) => entry.duration), [5, 1, 90, 1, 1]);
  assert.equal(tpl.tasks[0].note, "含研究背景与方法");
  // Only dependencies whose two ends are both kept survive; duplicates collapse.
  assert.deepEqual(tpl.deps, [["a", "b"]]);
  // The result is a valid template (it can be stored and applied).
  const check = validateTemplateBody(tpl, tpl.id, "folder");
  assert.equal(check.template !== null, true);
  assert.equal(check.issues.length, 0);
});

test("templateFromFolder: notes are cut to 200 characters; title and folder name carry over", () => {
  const long = "说".repeat(260);
  const tasks = [folderTask({ id: "a", number: 1, folder_id: "root", title: "长备注", description: long, start: "2026-12-17", due: "2026-12-18" })];
  const built = templateFromFolder({ folderId: "root", folders, tasks, deps: [], id: "my-long", folderName: "论文" });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.template.tasks[0].note?.length, 200);
  assert.equal(built.template.tasks[0].title, "长备注");
  assert.equal(built.clampedOver, 0);
  assert.equal(built.clampedUnder, 0);
});

test("templateFromFolder refuses an empty folder, a missing folder, and more than 100 open tasks", () => {
  const empty = templateFromFolder({ folderId: "empty", folders, tasks: [], deps: [], id: "my-empty", folderName: "空文件夹" });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.error, "empty");
  // Only finished tasks also count as empty.
  const finished = templateFromFolder({
    folderId: "root",
    folders,
    tasks: [folderTask({ id: "c", number: 1, folder_id: "root", title: "done", done_at: 1 })],
    deps: [],
    id: "my-finished",
    folderName: "论文",
  });
  assert.equal(finished.ok, false);
  if (!finished.ok) assert.equal(finished.error, "empty");
  const missing = templateFromFolder({ folderId: "nope", folders, tasks: [], deps: [], id: "my-missing" });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error, "missing");
  const many: FolderTask[] = [];
  for (let i = 0; i < 101; i++) many.push(folderTask({ id: `t${i}`, number: i + 1, folder_id: "root", title: `任务 ${i}` }));
  const tooMany = templateFromFolder({ folderId: "root", folders, tasks: many, deps: [], id: "my-many", folderName: "论文" });
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) assert.equal(tooMany.error, "tooMany");
});
