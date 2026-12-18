# 计划模板 v1.1 · AI 定制计划 任务清单（feat/ai-plan）

- [x] T0 读现有源码与类型包，核对 `nt.ai` 真实签名与权限（1.3.0 类型定义 + 官方文档）
- [x] T1 开 `feat/ai-plan` 分支，升级 `@nexttodo/plugin` 到 1.3.0
- [x] T2 写 DESIGN.md 与 TASK.md
- [x] T3 `plugin.json`：api→1.3、version→1.1.0、permissions 加 ai
- [x] T4 新增 `src/ai.ts`：system 提示词、extractJson 兜底、generatePlan（available→complete→校验→一次重试→错误映射）
- [x] T5 `src/text.ts` 中英双语 AI 文案
- [x] T6 `src/main.ts` 接入：AI 入口/面板、状态、生成后进预览、AI 模板「存进我的模板」
- [x] T7 `README.md` / `README.en.md` 更新（Roadmap→已实现、用法、权限与额度说明）
- [x] T8 新增单测 `test/ai.test.ts`（extractJson、提示词约束、generatePlan 校验接线与错误映射）
- [x] T9 跑 build / check --strict / test，修复至全绿（≤3 轮）
- [x] T10 检查 plugin.zip 内联与字段；整理变更摘要，向用户反馈真机验证前提（需升级 NextTodo），**不推送、不打 tag**

## 依赖
T4 依赖 T3；T6 依赖 T4、T5；T8 依赖 T4；T9 依赖 T3–T8；T10 依赖 T9。

## 验收
见 DESIGN.md 第 7 节。全部完成前不 commit、不 push、不打 tag，交付由用户决定是否上传。
