# 计划模板

[English](README.en.md)

给任何项目套一份「任务 + 工期 + 依赖」的模板：插件自动算出每项的开始/截止、总工期和关键路径，能从开始日正排，也能从截止日倒排；套用前可勾选/取消任务并实时重算。适合论文、秋招、搬家、旅行这类「一串有先后关系的事」，也支持自建、编辑、复制和导入模板。

- **模板** tab：左栏模板卡片（内置 4 套 + 我的，可按学习/工作/生活/项目筛选），右栏是预览与配置：正排/倒排、开始日期或目标截止日、汇总条（共 N 项 · 总工期 X 天 · 起 → 止）、关键路径、逐项起止日期与「关键」标记；取消勾选任一行会立刻重算。
- **套用**：一次提交建好文件夹 + 全部事项（`start` + `due`）+ 依赖，算一步撤销；新文件夹在根级重名时自动加序号（毕业论文 2、毕业论文 3…），也可手动改名或选已有文件夹；只读共享文件夹会提示换个位置，不留半成品。
- **倒排**：目标截止日 → 最晚开始日；已晚于最晚开始日时按今天开始排（不把事项建到过去），并提示比目标晚 N 天。
- **我的模板**：新建模板（任务、工期、前置多选、环校验）、编辑、删除、使用；粘贴 JSON 导入（逐条报错）、查看 JSON 文本导出；内置模板可「复制为我的模板」再改。
- 「进行中」看板、从文件夹创建模板、文件夹菜单「从模板添加」和另外 4 套模板在下一批；AI 定制计划见 Roadmap。
- 适配当前正式版 NextTodo 1.0.822（插件 API 1.0），权限 `read` + `write`；不联网。

## 排期规则

- 正排：`start = 无前置 ? 开始日 : max(前置 due + 1 天)`；`due = start + 工期 − 1`（工期含首尾，1 天就是当天）；`总工期 = max(due) − 开始日 + 1`。
- 关键路径：`L(t) = 工期(t) + max(0, max L(前置))`；取 L 最大的任务回溯（每步取 L 最大的前置）；关键路径上的任务带「关键」标记，`关键路径长度 = 总工期`。
- 倒排：`latestStart = 目标截止日 − (总工期 − 1)`；`latestStart ≥ 今天` 时从 `latestStart` 起排、完成日正好是目标日；否则从今天起排、完成日 = 今天 + 总工期 − 1，并提示晚了多少天。
- 日期一律按设备本地时区（`YYYY-MM-DD`，不用 `toISOString()`）；取消勾选的任务及其两端依赖先剔除再算；全部取消勾选或有环时不允许套用。

## 模板 JSON

`{ id, name: {zh, en}, category: "study"|"work"|"life"|"project", summary: {zh, en}, tasks: [{ key, title, note?, duration }], deps: [[前置 key, 后续 key]] }`；`duration` 是 1–90 的整数天。导入时校验：任务 1–100 个、key 非空且不重复、标题非空、工期 1–90、依赖两端都在、无环；通过后分配新的 `my-…` id。

## 数据与权限

- 用户模板存 `nt.storage` 的 `myTemplates`；套用记录存 `projects`（供下一批看板用）。事项、文件夹、依赖都是 NextTodo 的数据，算一步 apply，可撤销。
- 权限只有 `read` + `write`（API 1.0 下 `nt.data()` / `nt.apply` 所需）；所有事项建在普通文件夹里，用户照常可改。
- 内置模板打包在 `src/data/templates.ts`，不进 storage。

## 已知限制

- 任务标题只有中文（模板类型里 `title` 是单字符串）；英文界面下模板名/简介/分类是英文，任务标题与新建文件夹默认名仍是中文（如「毕业论文」）。
- `myTemplates` / `projects` 各是一个 storage 键：多台设备同时改时以后写的那台为准（事项本身不丢）。
- 「进行中」看板、从文件夹创建模板、文件夹菜单、另外 4 套模板还没做（下一批）；AI 定制计划需要 API 1.2 的 `nt.ai`，本轮不做。
- 只读共享文件夹的报错按 `forbidden` 处理，但本机模式无法构造只读共享文件夹实测（代码路径走查）。
- 勾选/打勾状态在切换模板时重置为全选；「关键」只标出一条关键路径（并列最长时按模板顺序取其一）。

## Roadmap

- **v1.0.x（下一批）**：进行中看板（进度、逾期、下一关键任务）、从文件夹创建模板、文件夹菜单「从模板添加」、再加 4 套模板（考研、婚礼、健身、装修）。
- **v1.1**：等 NextTodo API 1.2 正式发布后加「AI 定制计划」：输入一句话目标 → `nt.ai.complete({ json: true })` 生成模板 → 与导入相同的校验 + 无环 → 预览 → 套用 / 存进我的模板（`id = "ai-" + nt.id()`）。

## 开发

```sh
npm install
npm run test          # node --test src/schedule.test.ts（引擎 + 数值样例 + 4 套内置模板校验）
npm run build         # 类型检查并打出 dist/plugin.zip
npm run check -- --strict
npm run dev           # 配合 NextTodo 开发者模式，http://127.0.0.1:5174
```

排期引擎在 `src/schedule.ts`（纯函数，无 `nt` 依赖）；数据模型/校验/存储键在 `src/model.ts`；内置模板在 `src/data/templates.ts`；页面在 `index.html` 与 `src/main.ts`。开发文档见 [NextTodo 开发插件](https://juniexd.github.io/NextTodo/guide/plugins)。

## 发布

1. 改 `plugin.json` 的 `version`，提交（含 `package-lock.json`）。
2. `git tag -a v1.0.0 -m "更新说明"`，`git push origin v1.0.0`；GitHub Actions 检查后发 Release，附 `plugin.zip`。
3. 想进社区列表：向 [nexttodo-plugins](https://github.com/JunieXD/nexttodo-plugins) 的 `plugins.json` 提 PR。
