# AGENTS.md

This repository is a NextTodo plugin. NextTodo is a to-do app built around what comes before what; plugins add pages, folder views, panels, menu items, task badges, a settings page, a background, themes and actions for agents, on the web and in every NextTodo app. Talk to the user in the language they write in.

## Read first

- The plugin guide holds every rule: https://juniexd.github.io/NextTodo/en/guide/plugins (in Chinese: https://juniexd.github.io/NextTodo/guide/plugins). Read all of it before writing code, and again when unsure.
- The installed package is the truth about the API; don't write from memory:
  - `node_modules/@nexttodo/plugin/types/plugins/api.d.ts`: `nt`, its events and the data it gives
  - `node_modules/@nexttodo/plugin/types/api/types/`: tasks, folders and the other entities
  - `node_modules/@nexttodo/plugin/plugin.schema.json`: every field of `plugin.json`
- Two complete plugins to learn from: https://github.com/JunieXD/nexttodo-pomodoro and https://github.com/JunieXD/nexttodo-habits.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Installs the build tools and types |
| `npm run build` | Type-checks and packs `dist/plugin.zip` |
| `npm run check` | Checks the package as NextTodo does on install; `npm run check -- --strict` also checks the rules, as the community list does |
| `npm run dev` | Live preview: with Developer mode on in NextTodo's Settings → Plugins (web or desktop app), pages reload as files change |

To try it, install `dist/plugin.zip` in NextTodo from Settings → Plugins → Add plugin → Install from file. After changing `plugin.json`, and on phones after any change, build and install from the file again.

## How a plugin runs

- Each page in `plugin.json` is one HTML file, run in a sandboxed iframe. It reaches NextTodo only through the global `nt`: NextTodo's own page, styles and code are out of reach, so never try to change them.
- The build puts scripts, styles and pictures into the page. Nothing loads from the internet; the plugin connects only to the sites in `network`, over HTTPS.

## Rules most often broken

Data
- Use NextTodo's data first: what can be written as tasks, folders, tags, dependencies, dates, repeats and completions is written as those with `nt.apply`. Only what can't goes in `nt.storage`. Tasks users shouldn't see go in the plugin's own `hidden` folder (API 1.1).
- IDs of new tasks and folders come from `nt.id()`. A deleted ID is never used again: to replace something, make a new one.
- One user action is one `nt.apply`: it takes effect as a whole and is undone in one step.
- Store IDs, never task numbers or titles.
- Look for the plugin's folders in `nt.data()` (`f.plugin?.id === nt.context.plugin`) before making one.
- `nt.storage` keeps one thing per key: the last device to reach the server wins a key. Record something that happens under an ID fixed when it starts, and count from the records.

Events and time
- `data` is for drawing again only. Never write in it: the plugin's own writes bring it back, and it never stops.
- `task.*` events come only from the user on this device; take them as hints and work from `nt.data()`.
- Don't poll. Background timers are a minute or longer.
- "Today" comes from `getFullYear()`, `getMonth()` and `getDate()`, never `toISOString()` (UTC). A page showing today draws again at midnight.
- At most 60 writes a minute per device: badge many tasks in one `nt.badges.set({...})` (up to 1000 a call, as `nt.apply` takes up to 1000 ops), and take badges off with `null` when they no longer fit.

Agents
- Whatever an agent should be able to do is an action: `agent` in `plugin.json`, `nt.actions.handle` in the background (API 1.1). The action and the interface run the same code.
- Make every change before the handler returns. Throw errors whose `message` tells the agent what to put right. Mark actions that change nothing `"changes": false`.

Interface
- Use NextTodo's components (`<nt-button>`, `<nt-row>`, `<nt-select>`, `<nt-switch>`, …) and only the `--nt-*` theme variables for colours, fonts, corners and spacing; no colours or fonts of your own. Follow `nt.context` and its `context` event: language, theme, light or dark, layout.
- Phone first: one hand, tap targets of 44 px or more, and it works in narrow and wide layouts.
- Toasts, confirmations and pickers through `nt.ui`; dates through `nt.format`.
- Every text in Chinese and English at least, in NextTodo's words: task, folder, due, start, done.
- Forms can't be submitted: handle button clicks, and Enter unless `e.isComposing`.

Permissions and errors
- Ask only for the permissions used (`read`, `write`, `network`, `notify`). Calls without one throw `forbidden`.
- Failed calls throw errors with a `code`. Handle those the plugin can do something about; let the rest show.

## Before publishing

1. `npm install -D @nexttodo/plugin@latest` first: the community list checks with the newest tool, and its rules grow. Then `npm run build` has no errors and `npm run check -- --strict` says nothing.
2. Look at every page on a phone and a computer, light and dark, in Chinese and English, with no data and with a lot.
3. `README.md` and `README.en.md` show in NextTodo's install dialog, only their first 4 lines at first: start with what the plugin does.
4. Raise `version` in `plugin.json`, commit with `package-lock.json`, then tag with a message and push the tag (`git tag -a v1.0.1 -m "What changed"`, `git push origin v1.0.1`). GitHub Actions checks it and publishes the release.
