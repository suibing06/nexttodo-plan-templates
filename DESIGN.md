# 计划模板 v1.1 · AI 定制计划（feat/ai-plan）设计

## 1. 需求与边界

用户要的是「真正的 AI 定制计划」：输入一句话目标，调用 NextTodo 用户自己配置的模型，生成一份**可直接预览、勾选、排期、套用**的带依赖模板——而不是硬编码文案。

本轮范围（Must）：
- 模板 tab 顶部增加「AI 定制计划」入口：一句话目标 + 可选「几天内 / 截止日」约束。
- 调用 `nt.ai.complete({ json: true })` 产出符合 `Template` 结构的 JSON。
- 产物**复用现有** `validateTemplateBody` 校验与无环检查，失败可自动重试一次。
- 通过后进入现有预览流程（勾选 / 正排倒排 / 选文件夹 / 套用），并可「存进我的模板」（`id = ai-<nt.id()>`）。
- AI 未配置 / 出错 / 额度用尽：明确提示，不崩、不留半截数据。
- 权限与版本：`plugin.json` 的 `api` 由 `1.0` 升到 `1.3`，permissions 增加 `ai`（保留 `read`、`write`）。

不做（Out of scope）：图片识别、AI 整理事项（`ai_job.*`）、联网、写死 API Key、改动 `schedule.ts` / `board.ts` / 内置 8 套模板。

## 2. 为什么这样做（第一性原理）

- 现有代码已经把「模板 → 校验 → 排期 → 预览 → 一次 apply 套用」做完整了，AI 只是**另一种模板来源**（和从文件夹建模板、粘贴 JSON 同级）。最稳的做法是让 AI 产出一个 `Template`，然后走完全相同的下游链路，零重复逻辑。
- `nt.ai.complete({json:true})` 的 `json` 字段不可靠（模型可能只返回文本），所以解析要「优先 json，兜底从 text 截取 `{...}`」。
- 校验必须复用 `validateTemplateBody`（它已保证 key 唯一、工期 1–90、依赖存在、无环），不另写一套——这是防止 AI 产出坏数据的唯一可靠闸门。

## 3. 技术选型与接口事实（来自 @nexttodo/plugin 1.3.0 类型定义与官方文档）

- `nt.ai.available(): Promise<{model:string, images:boolean} | null>` —— null 表示没配模型。
- `nt.ai.complete(request): Promise<{text:string, json?:unknown, usage?:...}>`：
  - `request = { system?, messages: [{role:"user"|"assistant", content}], json?: true, thinking?: "off"|"low"|"high" }`
  - `json:true` 时回答去掉围栏后能解析为 JSON 的放进 `json`，否则只给 `text`。
  - 错误码：`forbidden`（没 ai 权限 / AI 整理没开）、`too_fast`（并发或超 60/时、300/天）、`unsupported`、`failed`（没配模型、离线、模型失败或超 5 分钟）。
- 只用 `nt.ai` **不需要**额外 `write`（`ai_job.*` 才需要）——本插件已有 `read/write`，加 `ai` 即可。
- `api` 写 `"1.3"` 表示要 1.3 及以后的 1.x；客户端比它旧就不能安装/加载。

## 4. 数据模型与改动点

复用现有 `Template`（`model.ts`），AI 产物带 `origin: "new"`，id 前缀 `ai-`。

新增文件：
- `src/ai.ts`：系统提示词、请求构造、`extractJson` 兜底解析、`generatePlan(prompt, onStatus)` 编排（含一次重试）。

修改文件：
- `plugin.json`：`api 1.3`、`version 1.1.0`、permissions 加 `ai`。
- `index.html`：无需改（面板在 `main.ts` 里生成）。
- `src/main.ts`：
  - 顶部区域把「AI 说明小字」升级为可点的「AI 定制计划」入口（有模型时高亮，无模型时保留说明文字并提示去配置）。
  - 新增 `aiPanel()`：textarea（≤500 字）、可选「目标天数」输入、生成按钮、错误列表、生成中禁用。
  - 生成成功后：`selectTemplate(template.id)` 进入预览，`tab="templates"`。
  - 预览详情里：AI 模板（id 以 `ai-` 开头且未保存）显示「存进我的模板」按钮；保存后转普通「我的模板」。
  - 状态：`aiOpen`、`aiPrompt`、`aiDays`、`aiBusy`、`aiIssues`、`aiUnsaved<Template|null>`、`aiModel<string|null>`。
- `src/text.ts`：中英文案各加一组 AI 相关条目。
- `README.md` / `README.en.md`：Roadmap 的 v1.1 改为已实现；加「AI 定制计划」用法、权限说明（内容会发给你配置的 AI 服务）、额度说明。
- `package.json` / `package-lock.json`：`@nexttodo/plugin` 升到 `1.3.0`。

## 5. 核心流程（generatePlan）

1. `available()`：null → 返回「未配置模型」错误，UI 引导去「设置 → AI 整理」。
2. 组 system 提示词：只输出 JSON，字段 `{name:{zh,en}, category, summary:{zh,en}, tasks:[{key,title,note,duration}], deps:[[before,after]]}`；约束：5–30 项、key 唯一 `t1..tN`、duration 1–90 整数、deps 引用存在的 key、无环、中文标题、尽量一条主链 + 至少一条并行支线、不要 markdown 围栏。
3. user message：`目标：<一句话>` + 可选 `总天数约束：<N> 天` + 可选 `目标日期：<YYYY-MM-DD>`（提示模型让关键路径接近该值）。
4. `complete({system, messages:[{role:"user",content}], json:true, thinking:"low"})`。
5. 解析：`answer.json` 优先；否则 `extractJson(answer.text)`（去 ``` 围栏、截取首尾 `{...}`、JSON.parse）。
6. 校验：`validateTemplateBody(raw, "ai-"+nt.id(), "new")`；通过 → 返回 template。
7. 失败：把 `issues` 的可读描述作为第二轮 user message 追问一次（带上第一次的 JSON 让模型修正）；再失败 → 返回错误（含 issues），不写入。
8. 错误处理：`too_fast` → 「请求太频繁或今日额度已用完，请稍后再试」；`forbidden` → 「请先在设置里打开 AI 整理」；`failed`/`unsupported` → 「模型未配置或暂时不可用」；其它 → 原样短消息。

## 6. 风险与对策

| 风险 | 对策 |
|---|---|
| 本机 1.0.822 不加载 api 1.3 插件，无法真机测 AI | 本轮先交付代码 + build + check --strict + 单测；真机验证需本机升级到支持 API 1.3 的版本，交由用户决定 |
| 模型不按 JSON 输出 | json:true + 截取兜底 + 校验失败自动重试一次 + 明确错误 |
| AI 产出坏数据（环、超长工期、重复 key） | 复用 validateTemplateBody（含 topoSort 环检测）统一拦截 |
| 额度/并发限制 | `aiBusy` 防连点；错误码分别提示；不缓存、不绕限 |
| 英文界面 | system 提示词要求 name/summary 双语；任务标题保持中文（与现有口径一致），README 写明 |
| UI 组件兼容 | 只用现有页面已在用且 1.0/1.3 都有的组件与原生元素（`<nt-button>` `<nt-segmented>` textarea input）；`--nt-` 变量沿用 |

## 7. 验收标准

- [ ] `npm run build` 通过；`npm run check -- --strict` 零提示（1.3 类型包）。
- [ ] `npm test`：原有测试全过；新增 AI 纯函数测试（extractJson / system 提示词约束 / 校验接线）全过。
- [ ] 插件包 `plugin.zip` 的 plugin.json：`api=1.3`、`permissions` 含 `ai`、`version=1.1.0`；构建产物内联无外链。
- [ ] 未配置模型时入口显示提示、不报错；配置后点击能调用（真机需升级 App，本轮以单测 + 构建验证为主）。
- [ ] AI 生成 → 预览 → 勾选/倒排 → 套用 → 一次撤销，与内置模板体验一致。
- [ ] 「存进我的模板」后可在「我的模板」tab 看到、可编辑、可再套用。
- [ ] README 中英双语说明 AI 用法、权限与额度。
