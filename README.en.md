# Plan Templates

[简体中文](README.md)

Apply a "tasks + durations + dependencies" template to any project: the plugin works out each task's start and due dates, the total duration and the critical path — forwards from a start date, or backwards from a deadline — and lets you tick tasks on and off with a live recalculation before applying. Good for a thesis, a job hunt, moving house or a trip: anything made of steps that have to happen in order. You can also create, edit, copy and import templates.

- **Templates** tab: template cards on the left (4 built-in plus your own, filterable by Study / Work / Life / Project) and the preview on the right: forwards or from a deadline, start date or target deadline, a summary bar (tasks · total days · start → end), the critical path, and each task's dates with a "Critical" badge. Unticking a row recalculates at once.
- **Apply**: one commit creates the folder, all tasks (`start` + `due`) and the dependencies, as one step to undo. A duplicate root folder name gets a number ("Graduation Thesis 2", …); you can rename it or pick an existing folder instead. A read-only shared folder gets a friendly message and leaves nothing behind.
- **From a deadline**: target date → latest start; if that has already passed, the plan starts today (no tasks in the past) and says how many days late it will finish.
- **My templates**: create (tasks, durations, prerequisites, cycle checks), edit, delete, use; paste JSON to import (with per-item errors), view the JSON to export; a built-in template can be copied and changed.
- The In-progress board, creating a template from a folder, the folder menu "Add from template" and 4 more templates come in the next batch; AI plans are on the roadmap.
- Fits the current NextTodo release 1.0.822 (plugin API 1.0), permissions `read` + `write`; no network.

## Scheduling rules

- Forwards: `start = no prerequisites ? start date : max(prerequisite due + 1 day)`; `due = start + duration − 1` (both ends counted, a 1-day task is done that day); `total days = max(due) − start date + 1`.
- Critical path: `L(t) = duration(t) + max(0, max L(prerequisites))`; backtrack from the task with the largest L, picking the prerequisite with the largest L each step. Critical tasks carry the "Critical" badge; `critical path length = total days`.
- From a deadline: `latestStart = target − (total days − 1)`; if `latestStart ≥ today` the plan starts on `latestStart` and finishes exactly on the target; otherwise it starts today, finishes today + total days − 1 and says how many days late it is.
- Dates are on the device's local calendar (`YYYY-MM-DD`, never `toISOString()`). Unticked tasks and the dependencies touching them are removed before scheduling. Applying is refused when nothing is ticked or there is a cycle.

## Template JSON

`{ id, name: {zh, en}, category: "study"|"work"|"life"|"project", summary: {zh, en}, tasks: [{ key, title, note?, duration }], deps: [[before key, after key]] }`; `duration` is a whole number of days from 1 to 90. Import checks: 1–100 tasks, non-empty unique keys, non-empty titles, durations 1–90, both ends of every dependency present, no cycles; an imported template gets a fresh `my-…` id.

## Data and permissions

- Your templates live in `nt.storage` under `myTemplates`; applied projects are recorded under `projects` (for the board in the next batch). Tasks, folders and dependencies are NextTodo's own data, written in one apply and undoable in one step.
- Only `read` + `write` are asked for (what `nt.data()` / `nt.apply` need on API 1.0). Tasks go into ordinary folders you can still edit.
- Built-in templates are bundled in `src/data/templates.ts`, not in storage.

## Known limits

- Task titles are Chinese only (a template's task has one `title` string); in the English interface template names, summaries and categories are English, while task titles and default new-folder names stay Chinese.
- `myTemplates` and `projects` are one storage key each: on several devices at once the last write wins (the tasks themselves are safe).
- The In-progress board, creating a template from a folder, the folder menu and 4 more templates are not in this batch. AI plans need `nt.ai` from API 1.2 and are not in this round.
- Read-only shared folders are handled via the `forbidden` code, but local mode cannot create one to test against (the path is reviewed in code).
- Ticks reset to all-on when switching templates; "Critical" marks one critical path (on ties, the first in template order).

## Roadmap

- **v1.0.x (next batch)**: In-progress board (progress, overdue, next critical task), create a template from a folder, folder menu "Add from template", 4 more templates (postgraduate exam, wedding, fitness, renovation).
- **v1.1**: once NextTodo API 1.2 is released, "AI plan": one sentence → `nt.ai.complete({ json: true })` → same validation and cycle check as import → preview → apply / save to My templates (`id = "ai-" + nt.id()`).

## Development

```sh
npm install
npm run test          # node --test src/schedule.test.ts (engine + spec fixture + 4 built-in templates)
npm run build         # type-check and pack dist/plugin.zip
npm run check -- --strict
npm run dev           # with NextTodo's developer mode, http://127.0.0.1:5174
```

The scheduling engine is in `src/schedule.ts` (pure functions, no `nt`); the model, validation and storage keys are in `src/model.ts`; built-in templates are in `src/data/templates.ts`; the page is `index.html` + `src/main.ts`. See [Write a plugin](https://juniexd.github.io/NextTodo/en/guide/plugins) for the guide.

## Publishing

1. Raise `plugin.json`'s `version` and commit (with `package-lock.json`).
2. `git tag -a v1.0.0 -m "What changed"`, `git push origin v1.0.0`; GitHub Actions checks and publishes the Release with `plugin.zip`.
3. For the community list, open a PR to `plugins.json` in [nexttodo-plugins](https://github.com/JunieXD/nexttodo-plugins).
