# Plan Templates

[简体中文](README.md)

Apply a "tasks + durations + dependencies" template to a project of your own or your team's: it works out each task's start and due dates, the total duration and the critical path, forwards or from a deadline, then tracks progress, overdue tasks and the next critical task on a board. 8 built-in templates; you can also create, edit, copy and import your own, turn a folder into a template, or add a template from a folder's menu.

| Template library & scheduling preview | My templates & the editor |
| :---: | :---: |
| ![Template library and scheduling preview](screenshots/01-templates.jpg) | ![My templates and the template editor](screenshots/02-my-templates.jpg) |
| **In-progress board** | **Scheduling backwards from a deadline** |
| ![In-progress project board](screenshots/03-dashboard.jpg) | ![Scheduling backwards from a deadline](screenshots/04-backward.jpg) |
| **Dependency graph of an applied plan** | All five are real NextTodo screens: 3 light, 2 dark |
| ![The dependency graph of an applied plan](screenshots/05-deps.jpg) | |

The screenshots show the Chinese interface; the plugin follows NextTodo's interface language.

## Features

- **Templates** tab: 8 built-in templates plus your own, filterable by Study / Work / Life / Project. The preview has forwards / from-deadline scheduling, a start date or target deadline, a summary bar (tasks · total days · start → end), the critical path, each task's dates and a "Critical" badge; unticking a row recalculates at once.
- **Apply**: one commit creates the folder, all tasks (`start` + `due`) and the dependencies, undoable in one step. A duplicate root folder name gets a number ("Graduation Thesis 2", …); you can rename it or pick an existing folder instead. A read-only folder gets a friendly message and leaves nothing behind.
- **In progress**: three metrics (In progress / Completed / Overdue tasks). One card per project: source (`Template · Graduation Thesis` / `My template · …`), applied date and mode, a progress bar, `k / N done`, overdue (at most one overdue task with its due date), "Next critical: title + dates", `Open folder`, `Remove record` (removes only the record, not the tasks). A deleted folder shows "This folder no longer exists" and can still be removed from the board.
- **My templates**: create / edit (tasks, durations, prerequisite checkboxes, cycle checks), delete, use, copy a built-in; create from a folder (only unfinished, not-given-up tasks; durations come from their dates; over 90 days becomes 90 with a note); import JSON by pasting (per-item errors), view JSON to export.
- **AI plans**: at the top of the Templates tab, tap "AI plan" and describe your goal in one sentence (optionally a target duration or finish date). This calls the model configured in **Settings → AI** to build a linked template. The draft is previewed first, can be ticked and scheduled forwards or backwards, and is only applied after you confirm; it can also be saved to My templates. With no model configured it points you to Settings; the button is disabled while generating; quotas are ≤60 per hour and ≤300 per day per plugin. Drafts are sent to your configured AI service and may be billed by that provider (needs plugin API 1.3).
- **Folder menu "Add from template"**: in any folder's "…" / right-click menu, pick a template, forwards or from a deadline, choose a date, and add it straight into that folder (no folder picker). A read-only folder gets a message and nothing is left behind.
- **Fits**: needs a NextTodo with plugin API 1.3 (1.1.1010 or later) for AI plans; permissions `read` + `write` + `ai`, no network. AI drafts are sent to the AI service you configured.

## Built-in templates

| Template | Category | Tasks | Deps | Critical path (target) |
| --- | --- | ---: | ---: | ---: |
| Graduation Thesis | Study | 18 | 22 | 93 days (90) |
| Job Hunting | Work | 14 | 18 | 63 days (60) |
| Moving House | Life | 10 | 15 | 16 days (14) |
| Trip Planning | Life | 12 | 18 | 32 days (30) |
| Postgraduate Exam Prep | Study | 20 | 22 | 146 days (150) |
| Wedding Planning | Life | 18 | 22 | 115 days (120) |
| Fitness & Fat Loss | Life | 13 | 18 | 88 days (90) |
| Home Renovation | Project | 18 | 22 | 93 days (90) |

Each has 10–20 tasks, 15–40 dependencies, no cycle and at least one non-critical parallel branch; the critical path stays within ±20% of its target (checked by `npm run verify:templates`).

## Scheduling rules

- Forwards: `start = no prerequisites ? start date : max(prerequisite due + 1 day)`; `due = start + duration − 1` (both ends counted; a 1-day task is done that day); `total days = max(due) − start date + 1`.
- Critical path: `L(t) = duration(t) + max(0, max L(prerequisites))`; backtrack from the task with the largest L, taking the prerequisite with the largest L each step. Critical tasks carry the "Critical" badge; `critical path length = total days`. On ties the first in template order is used.
- From a deadline: `latestStart = target − (total days − 1)`; if `latestStart ≥ today` the plan starts on `latestStart` and finishes exactly on the target; otherwise it starts today, finishes today + total days − 1 and says how many days late it is.
- Dates use the device's local calendar (`YYYY-MM-DD`, never `toISOString()`). Unticked tasks and the dependencies touching them are removed before scheduling. Applying is refused when nothing is ticked or there is a cycle.

## How the board counts

- Scope: the project's folder plus every folder below it; adding, removing or editing tasks, dates and dependencies updates the board on the next draw (`nt.on("data")` redraws; the handler writes nothing).
- Done: `done_at` is set (checked as done or given up); a project counts as Completed when `N > 0` and all are finished, and its progress bar turns to the success colour at 100%.
- Overdue: `due.date < today` and not finished (and not given up); a card names at most one, the earliest due.
- Next critical: no template mapping is stored. The critical-path DP runs over the **open, not-given-up** tasks and the dependencies whose two ends are both in that set (duration = days from the task's own `start` to its `due`; 1 day when either is missing). It takes the longest chain and picks the task on it that starts earliest, showing title and `M/D → M/D`. Hidden when nothing is open.
- Project records live in `projects`: `{id, name, folderId, templateId, mode, date, createdAt}`. Applying from the Templates tab writes one; the folder menu's "Add from template" does not (so one folder never gets two records), but the board counts by folder, so a folder with a record still updates.
- Folder deleted: the card shows "This folder no longer exists", counts as In progress and can be removed; `Remove record` deletes only that `projects` entry, never the tasks.

## Creating a template from a folder

- Pick a folder (subfolders included); only unfinished, not-given-up tasks are taken; dependencies stay only when both ends are kept.
- `key` = the original task id; `title` = its title; `note` = its description (≤200 chars); `duration` = `diffDays + 1` when it has both `start` and `due.date`, else 1; clamped to 1–90 days (over 90 becomes 90, a due before the start becomes 1), with a note above the preview.
- `name` = `{zh: folder name, en: folder name}`, `category = "project"`, `summary` = `From folder “X”, N tasks`, `id = "my-" + nt.id()`; after saving the page switches to the Templates tab and previews it.
- An empty folder / no unfinished tasks / more than 100 tasks: a message explains why and nothing is written. Durations in the new template come from the original tasks' dates; applying the template schedules from those durations and leaves the original tasks untouched.

## Template JSON

`{ id, name: {zh, en}, category: "study"|"work"|"life"|"project", summary: {zh, en}, tasks: [{ key, title, note?, duration }], deps: [[before key, after key]] }`; `duration` is a whole number of days from 1 to 90. Import checks: 1–100 tasks, non-empty unique keys, non-empty titles, durations 1–90, both ends of every dependency present, no cycles; the imported template gets a fresh `my-…` id. Templates created from a folder use the original task ids as keys.

## Data and permissions

- Your templates live in `nt.storage` under `myTemplates`; project records under `projects`. Tasks, folders and dependencies are NextTodo's own data, written in one apply and undoable in one step; the board only reads that data to calculate.
- Permissions are `read` + `write` + `ai`. Tasks go into ordinary folders you can still edit. The menu dialog closes with `nt.ui.close()`. The `ai` permission powers AI plans: your one-sentence goal is sent to the AI service configured in Settings and may be billed by that provider; no call is made unless you use that feature.
- Built-in templates are bundled in `src/data/templates.ts`, not in storage.

## Known limits

- Task titles are Chinese only (a template's task has one `title` string); in the English interface template names, summaries and categories are English while task titles and default new-folder names stay Chinese.
- `myTemplates` and `projects` are one storage key each: on several devices at once the last write wins (the tasks themselves are safe).
- The board counts a given-up task as finished (`done_at` is set), following the API's data model; if you would rather leave given-up tasks out of "done", say so.
- The next critical task uses the tasks' **actual dates** for durations (no 90-day cap): a task whose dates you stretch naturally becomes the critical chain. With a cycle, or when every open task is in a cycle, it falls back to the earliest starting open task.
- Creating from a folder clamps durations to 1–90 days, but the original tasks' dates and dependencies stay as they are.
- The `forbidden` message for read-only shared folders (page and menu) is reviewed in code; local single-user mode cannot create a read-only shared folder to test against. `nt.apply` is atomic, so a failure leaves nothing behind.
- The folder menu's "Add from template" needs NextTodo 1.0.822's folder-menu extension point (verified working). A menu apply does not write `projects` (see above).
- The 100% progress bar uses `--nt-success`; in the current NextTodo theme `--nt-success` is the same blue as the primary colour, not green.
- Only one critical path is marked; on ties the first in template/task order is used.

## Roadmap

- **v1.1 (done)**: AI plans — one sentence → `nt.ai.complete({ json: true })` → `{"name","category","summary","tasks":[{"key","title","duration"}],"deps"}` → the same validation and cycle check as import (one automatic retry on failure) → preview → apply / save to My templates (`id = "ai-" + nt.id()`). Needs a NextTodo with plugin API 1.3 and an AI model configured.
- Next: optionally add reminders to critical tasks when applying; mark key nodes on the calendar.

## Development

```sh
npm install
npm run test              # engine + spec fixture + 8 built-in templates + board / from-folder helpers
npm run verify:templates  # prints tasks / deps / cycle / critical days vs target for the 8 templates
npm run build             # type-check and pack dist/plugin.zip
npm run check -- --strict
npm run dev               # with NextTodo's developer mode, http://127.0.0.1:5174
```

The scheduling engine is in `src/schedule.ts` (pure); board stats and the next critical task in `src/board.ts`; creating from a folder in `src/folder-template.ts`; model, validation and storage in `src/model.ts`; built-in templates in `src/data/templates.ts`; the page in `index.html` + `src/main.ts`; the folder-menu dialog in `menu.html` + `src/menu.ts` (`src/menu.css`). See [Write a plugin](https://juniexd.github.io/NextTodo/en/guide/plugins) for the guide.

## Publishing

1. Raise `plugin.json`'s `version` and commit (with `package-lock.json`).
2. `git tag -a v1.0.0 -m "What changed"`, `git push origin v1.0.0`; GitHub Actions checks and publishes the Release with `plugin.zip`.
3. For the community list, open a PR to `plugins.json` in [nexttodo-plugins](https://github.com/JunieXD/nexttodo-plugins).
