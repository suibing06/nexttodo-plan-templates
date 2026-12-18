// AI-custom plans: ask the user's configured model for a Template, parse it defensively, and validate it
// with the same gate every other template source uses. Uses only nt.ai (plugin API 1.2+, `ai` permission).
import type { Template } from "./model.ts";
import { validateTemplateBody } from "./model.ts";

/** One sentence from the user, plus optional constraints, within the AiRequest 200k character budget. */
export type PlanRequest = {
  goal: string;
  days?: number;      // total-days constraint, 1..365
  deadline?: string;  // YYYY-MM-DD target
};

export type PlanResult =
  | { ok: true; template: Template; model: string }
  | { ok: false; kind: "noModel" | "busy" | "forbidden" | "unsupported" | "failed" | "invalid"; message: string; issues?: string[] };

/** The only JSON shape we accept from the model. Kept in the system prompt verbatim. */
export const TEMPLATE_SCHEMA = [
  "{",
  '  "name": {"zh": "…", "en": "…"},',
  '  "category": "study|work|life|project",',
  '  "summary": {"zh": "…", "en": "…"},',
  '  "tasks": [{"key": "t1", "title": "…", "note": "…", "duration": 3}],',
  '  "deps": [["t1", "t2"]]',
  "}",
].join("\n");

export const SYSTEM_PROMPT = [
  "你是待办应用 NextTodo 的“计划模板生成器”。用户用一句话描述目标，你输出一份能直接套用的计划模板。",
  "只输出一个 JSON 对象，不要 markdown 代码块、不要解释、不要多余字段。格式：",
  TEMPLATE_SCHEMA,
  "硬性要求：",
  "- tasks 5 到 30 项；每项 key 唯一，依次用 t1、t2…；title 是明确的中文动作，最多 40 字；note 可选。",
  "- duration 是 1 到 90 的整数天，表示这一步要花几天。",
  "- deps 是 [前置 key, 后续 key] 的数组；只能引用已出现的 key，绝不能循环。",
  "- 任务按现实先后顺序安排，尽量形成一条主链，并至少留一条可以并行的支线。",
  "- name 和 summary 都要给中文 zh 和英文 en 两个版本。",
  "- 如果用户给了总天数或目标日期，让最长那条链的工期尽量贴近它；做不到就如实给出合理工期。",
  "你生成的内容只是建议，用户会先预览再决定是否套用。",
].join("\n");

/** Build the single user message from a plan request. Exported for testing. */
export function buildUserMessage(req: PlanRequest): string {
  const lines = [`目标：${req.goal.trim()}`];
  if (req.days && Number.isFinite(req.days)) lines.push(`希望大约 ${req.days} 天内完成。`);
  if (req.deadline) lines.push(`目标完成日期：${req.deadline}。`);
  lines.push("请按系统提示里的 JSON 格式输出模板，不要输出其他内容。");
  return lines.join("\n");
}

/**
 * Pull a JSON object out of a model answer: prefer `answer.json`, else strip code fences / thinking and
 * slice from the first `{` to the last `}`. Exported for testing.
 */
export function extractJson(answer: { json?: unknown; text?: string }): unknown {
  if (answer.json !== undefined && answer.json !== null) return answer.json;
  const raw = typeof answer.text === "string" ? answer.text : "";
  let text = raw.replace(/```(?:json)?/gi, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  text = text.slice(start, end + 1);
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

type MappedKind = "busy" | "forbidden" | "unsupported" | "failed";

function codeMessage(error: unknown, labels: AiLabels): { kind: MappedKind; message: string } {
  const code = error !== null && typeof error === "object" ? String((error as { code?: unknown }).code ?? "") : "";
  const map: Record<string, { kind: MappedKind; message: string }> = {
    too_fast: { kind: "busy", message: labels.tooFast },
    forbidden: { kind: "forbidden", message: labels.forbidden },
    unsupported: { kind: "unsupported", message: labels.unsupported },
    failed: { kind: "failed", message: labels.failed },
  };
  return map[code] ?? { kind: "failed", message: labels.failed };
}

export type AiLabels = {
  tooFast: string;
  forbidden: string;
  unsupported: string;
  failed: string;
  invalid: string;
  noModel: string;
};

/** Turn validation issues into short lines for the retry prompt and the UI. Exported for testing. */
export function issueLines(messages: string[]): string {
  return messages.map((message, index) => `${index + 1}. ${message}`).join("\n");
}

/**
 * Ask the model for a template, validate it, retry once with the issues, and return a clean Template.
 * `issueText` converts the model's issues into readable strings (already localized). `newId` supplies
 * `nt.id()` so this module stays pure enough to test.
 */
export async function generatePlan(
  req: PlanRequest,
  deps: {
    available: () => Promise<{ model: string; images: boolean } | null>;
    complete: (request: { system: string; messages: { role: "user" | "assistant"; content: string }[]; json: true; thinking: "low" }) => Promise<{ json?: unknown; text?: string }>;
    issueText: (issue: import("./model").TemplateIssue) => string;
    newId: () => string;
    labels: AiLabels;
  },
): Promise<PlanResult> {
  let model: { model: string; images: boolean } | null;
  try {
    model = await deps.available();
  } catch {
    return { ok: false, kind: "failed", message: deps.labels.failed };
  }
  if (!model) return { ok: false, kind: "noModel", message: deps.labels.noModel };

  const user = buildUserMessage(req);
  let raw: unknown = null;
  try {
    const answer = await deps.complete({
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: user }],
      json: true,
      thinking: "low",
    });
    raw = extractJson(answer);
  } catch (error) {
    const mapped = codeMessage(error, deps.labels);
    return { ok: false, kind: mapped.kind, message: mapped.message };
  }

  const first = validateTemplateBody(raw, `ai-${deps.newId()}`, "new");
  if (first.template) return { ok: true, template: first.template, model: model.model };

  const issues = first.issues.map(deps.issueText);
  // Retry once: give the model its own output and the exact problems to fix.
  try {
    const answer = await deps.complete({
      system: SYSTEM_PROMPT,
      messages: [
        { role: "user", content: user },
        { role: "assistant", content: JSON.stringify(raw) },
        { role: "user", content: `上一次的输出不符合要求，问题如下：\n${issueLines(issues)}\n请只输出修正后的完整 JSON。` },
      ],
      json: true,
      thinking: "low",
    });
    raw = extractJson(answer);
  } catch (error) {
    const mapped = codeMessage(error, deps.labels);
    return { ok: false, kind: mapped.kind, message: mapped.message };
  }
  const second = validateTemplateBody(raw, `ai-${deps.newId()}`, "new");
  if (second.template) return { ok: true, template: second.template, model: model.model };
  return { ok: false, kind: "invalid", message: deps.labels.invalid, issues: second.issues.map(deps.issueText) };
}

/** Convenience wrapper bound to the live `nt` object for the page. */
export function generatePlanLive(req: PlanRequest, labels: AiLabels, issueText: (issue: import("./model").TemplateIssue) => string) {
  return generatePlan(req, {
    available: () => nt.ai.available(),
    complete: (request) => nt.ai.complete(request),
    issueText,
    newId: () => nt.id(),
    labels,
  });
}
