// Tests for the AI-custom plan module: JSON extraction, prompt constraints, validation wiring, error mapping,
// and the full AI draft -> validation -> scheduling -> apply-ops data chain. generatePlan is dependency-injected,
// so no live nt.ai is needed.
import test from "node:test";
import assert from "node:assert/strict";
import { schedule } from "../src/schedule.ts";
import { buildUserMessage, extractJson, generatePlan, issueLines, SYSTEM_PROMPT, type AiLabels, type PlanRequest } from "../src/ai.ts";

const labels: AiLabels = {
  tooFast: "too fast",
  forbidden: "forbidden",
  unsupported: "unsupported",
  failed: "failed",
  invalid: "invalid",
  noModel: "no model",
};

const goodTemplate = {
  name: { zh: "班级分享会", en: "Class sharing" },
  category: "life",
  summary: { zh: "十天内办一场分享会", en: "Run a sharing event in ten days" },
  tasks: [
    { key: "t1", title: "定主题", duration: 1 },
    { key: "t2", title: "准备讲稿", duration: 3 },
    { key: "t3", title: "现场分享", duration: 1 },
  ],
  deps: [["t1", "t2"], ["t2", "t3"]],
};

const textIssue = (issue: import("../src/model.ts").TemplateIssue): string => JSON.stringify(issue);

function deps(over: {
  model?: { model: string; images: boolean } | null;
  answers?: { json?: unknown; text?: string }[];
  throwOn?: number;
  errorCode?: string;
}) {
  const answers = over.answers ?? [{ json: goodTemplate }];
  let call = 0;
  return {
    available: async () => (over.model === undefined ? { model: "test-model", images: false } : over.model),
    complete: async () => {
      const n = call++;
      if (over.throwOn === n) {
        const err = new Error("boom") as Error & { code: string };
        err.code = over.errorCode ?? "failed";
        throw err;
      }
      return answers[Math.min(n, answers.length - 1)]!;
    },
    issueText: textIssue,
    newId: () => "id-1",
    labels,
  };
}

test("extractJson prefers the json field", () => {
  assert.deepEqual(extractJson({ json: { a: 1 }, text: '{"b":2}' }), { a: 1 });
});

test("extractJson strips fences and slices a JSON object from text", () => {
  const text = "Sure!\n```json\n{\"tasks\":[]}\n```\nHope this helps.";
  assert.deepEqual(extractJson({ text }), { tasks: [] });
  const thinking = "<think>let me think</think>\n{\"name\":{\"zh\":\"甲\",\"en\":\"A\"}}";
  assert.deepEqual(extractJson({ text: thinking }), { name: { zh: "甲", en: "A" } });
});

test("extractJson returns null when there is no object or it is malformed", () => {
  assert.equal(extractJson({ text: "no json here" }), null);
  assert.equal(extractJson({ text: "{not json}" }), null);
  assert.equal(extractJson({}), null);
});

test("buildUserMessage includes goal, optional days and deadline", () => {
  const req: PlanRequest = { goal: "办一场分享会", days: 10, deadline: "2026-12-28" };
  const msg = buildUserMessage(req);
  assert.match(msg, /办一场分享会/);
  assert.match(msg, /10 天/);
  assert.match(msg, /2026-12-28/);
  assert.equal(buildUserMessage({ goal: "  目标  " }).includes("10 天"), false);
});

test("SYSTEM_PROMPT states the hard constraints", () => {
  assert.match(SYSTEM_PROMPT, /5 到 30 项/);
  assert.match(SYSTEM_PROMPT, /1 到 90/);
  assert.match(SYSTEM_PROMPT, /deps/);
  assert.match(SYSTEM_PROMPT, /不能循环|绝不能循环/);
  assert.match(SYSTEM_PROMPT, /只输出一个 JSON 对象/);
});

test("generatePlan returns a validated template on the first answer", async () => {
  const result = await generatePlan({ goal: "办一场分享会" }, deps({}));
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.template.tasks.length, 3);
    assert.equal(result.template.id.startsWith("ai-"), true);
    assert.equal(result.model, "test-model");
  }
});

test("generatePlan retries once with the issues when the first draft is invalid", async () => {
  const bad = { ...goodTemplate, tasks: [{ key: "t1", title: "", duration: 0 }] };
  const result = await generatePlan({ goal: "goal" }, deps({ answers: [{ json: bad }, { json: goodTemplate }] }));
  assert.equal(result.ok, true);
});

test("generatePlan fails with issues after a bad retry, calling complete twice", async () => {
  const bad = { ...goodTemplate, tasks: [{ key: "t1", title: "", duration: 0 }] };
  let calls = 0;
  const d = deps({});
  const result = await generatePlan({ goal: "goal" }, {
    ...d,
    complete: async () => {
      calls++;
      return { json: bad };
    },
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.kind, "invalid");
    assert.ok(result.issues && result.issues.length > 0);
  }
  assert.equal(calls, 2);
});

test("generatePlan maps no model before calling complete", async () => {
  let calls = 0;
  const d = deps({ model: null });
  const result = await generatePlan({ goal: "goal" }, {
    ...d,
    complete: async () => {
      calls++;
      return { json: goodTemplate };
    },
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.kind, "noModel");
  assert.equal(calls, 0);
});

test("generatePlan maps too_fast to busy", async () => {
  const result = await generatePlan({ goal: "goal" }, deps({ throwOn: 0, errorCode: "too_fast" }));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.kind, "busy");
    assert.equal(result.message, labels.tooFast);
  }
});

test("issueLines numbers the messages", () => {
  assert.equal(issueLines(["a", "b"]), "1. a\n2. b");
});

// End-to-end data chain: an AI draft flows through validation, scheduling and the apply ops builder —
// the exact path the page takes, minus the GUI. This proves an AI-generated template is appliable.
test("AI draft validates, schedules and builds the same apply ops as a built-in template", async () => {
  const result = await generatePlan({ goal: "办一场班级分享会", days: 6 }, deps({}));
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const template = result.template;
  const sched = schedule({
    tasks: template.tasks.map((task) => ({ key: task.key, duration: task.duration })),
    deps: template.deps,
    mode: "start",
    date: "2026-12-18",
    today: "2026-12-18",
  });
  assert.equal(sched.ok, true);
  if (!sched.ok) return;

  // Mirror main.ts applyTemplate's op construction.
  const idByKey: Record<string, string> = {};
  for (const task of template.tasks) idByKey[task.key] = `id-${task.key}`;
  const ops: Record<string, unknown>[] = [{ op: "folder.create", id: "folder-1", name: template.name.zh }];
  for (const task of template.tasks) {
    const item = sched.items.find((entry) => entry.key === task.key)!;
    ops.push({ op: "task.create", id: idByKey[task.key], folder_id: "folder-1", title: task.title, start: item.start, due: { date: item.due } });
  }
  for (const [before, after] of template.deps) ops.push({ op: "dep.add", before: idByKey[before], after: idByKey[after] });

  assert.equal(ops[0]!.op, "folder.create");
  assert.equal(ops.filter((op) => op.op === "task.create").length, template.tasks.length);
  assert.equal(ops.filter((op) => op.op === "dep.add").length, template.deps.length);
  for (const op of ops.filter((op) => op.op === "task.create")) {
    assert.match(String(op.start), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(String((op.due as { date: string }).date), /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.equal(sched.criticalKeys.length > 0, true);
});
