# Change the code

Coding agents: load the `kage-change-code` skill (`.claude/skills/kage-change-code/SKILL.md`) first. It has the rules a review checks. This page has the commands, the words and the folders.

## Check a change

```sh
npm ci                                                                  # once
node --test src/core/tests/<file>.test.ts tests/structure.test.ts       # the tests of what you touched, and the layout rules
npm run typecheck                                                       # tsc --noEmit
```

CI runs the whole suite on every pull request, so do not run it yourself. Tests live in a `tests/` folder inside the folder of the code they test: `src/core/gate.ts` is tested by `src/core/tests/gate.test.ts`. A new file needs a row in the `MAP.md` of its folder.

Some changes need a larger check: a guard, the sandbox, a kagelet rule, the Chrome extension, setup, or an upgrade. [tests/README.md](tests/README.md) names each one and when to run it. The rules Kage follows, and why, are in [docs/adr/](docs/adr/README.md). Read the ones that bind your change before you write code.

There is no build. Node runs the TypeScript files as they are, so write only syntax it can strip (`erasableSyntaxOnly` in `tsconfig.json` enforces it). A running hub restarts into new code by itself once every session is quiet (`src/runtime/code-stamp.ts`).

## Words

| Word | Means |
|---|---|
| conversation | Where a message lives: a Slack thread, an email thread, a WhatsApp chat, a voice call, a pull request Kage fixes (`src/core/conversations.ts`). |
| session key | The stable id of a conversation's session, such as `C123:1730.55`, `dm`, `mail:<id>`, `voice:<id>`. Saved for good, so a thread always resumes its own Claude conversation. |
| session | One Claude Code conversation working on one session key. |
| runner | Where sessions run: an Agent SDK session inside the hub (default), or a tmux pane. |
| place | The label people read for a conversation, such as `#general` or `DM with Kage`. |
| lane | A second session on the same conversation (`@kage side: ...`). |
| hub | The long-running process (`src/hub/router.ts`) that owns Slack, the dispatcher and the store. |

## Where things are

| Folder or file | Holds |
|---|---|
| `hub.ts` | The hub's entry, run by the service: the log file's size, the boot count and the crash-loop DM, then `src/hub/router.ts`. Node modules only, so a bad pull is still caught. It stays at the root because every install's service runs this path. |
| `src/hub/` | The hub: wires connectors, the dispatcher, the runner and the store. Files: [src/hub/MAP.md](src/hub/MAP.md). |
| `plugin/server.ts` | For tmux panes only: serves Kage's tools over MCP inside each pane and relays approvals. |
| `plugin/private-data-guard.ts` | The plugin hook (`hooks/hooks.json`) that runs the rules in `src/core/guards.ts` and `src/runtime/path-guards.ts` inside tmux panes. The SDK runner applies the same rules in process. |
| `plugin/turn-end.ts` | The plugin's Stop hook: marks the end of a pane's turn, so `src/runtime/pane-turn.ts` can give the owner's folded-in message its own turn with the owner's tools. |
| `src/core/` | Pure rules. Files: [src/core/MAP.md](src/core/MAP.md). |
| `src/connectors/` | Where Kage hears from. Each turns a message into a `Task` (`src/core/task.ts`). Who may drive Kage is decided in `src/core/gate.ts`, not here. |
| `src/connectors/slack/` | The Slack connector, end to end: `connect.ts` (the transport Slack reaches Kage by, the gate's call, tasks and replies), `directory.ts` (names, places and the thread a task quotes), `task-text.ts` (the task's text: who asked, agent notes, trust), `socket.ts` (the Socket Mode link and its restarts), `http.ts` (the same events, slash commands and button presses over HTTP, signed, at `/slack`), `commands.ts` (slash commands), `say.ts` (`kage say`), `owner-outbox.ts` (notices to the owner that wait for the network), `stages.ts` (the one log line per task with the time each step from Slack to the hub's hand-off took), `marks.ts` (the reactions that say where a message's turn stands), `pane.ts` (a tmux pane follows the hub: with Slack off, its posts go to the app), `absent.ts` (the same shape when there is no Slack: what is for the owner goes to the app, and every other call is refused), `afk.ts` (the AFK stand-in's Slack side), `follow.ts` (the Slack side of a conversation Kage carries on for the owner), `heard.ts` (the one-or-two-word ack), `channel-post.ts` (a channel post as the jobs that watch it get it), `catch-up.ts` (the DMs and tags sent while Kage was not connected, looked for at each reconnect and after sleep: run when fresh, listed to the owner otherwise) and `missed-read.ts` (the Slack reads that find them). Slack's pure rules stay in `src/core/slack-*.ts`, the session's Slack tools in `src/runtime/tools/slack-tools.ts` and `src/runtime/slack-read-tools.ts`, and `kage slack` in `src/cli/slack.ts`. |
| `src/runtime/` | Where sessions run, and the hub's state. Files: [src/runtime/MAP.md](src/runtime/MAP.md). |
| `src/cli/` | The commands behind `kage <command>`. They run from source. `src/cli/hub-ask.ts` is how a command asks the running hub: the refusal inside a Kage session, and what it prints when the hub is down, refuses or does not answer. `src/cli/config.ts` reads and changes settings for the shell scripts and `kage config set`. `src/cli/doctor/` is `kage doctor`: one file per check group, and `run.ts` prints their lines. |
| `setup.sh` | The `kage` command: setup steps, start, stop, logs. `doctor` calls `src/cli/doctor/run.ts`. |
| `service.sh` | The LaunchAgent (macOS) or systemd user unit (Linux) that keeps the hub running. A non-zero exit restarts it, and exit 0 leaves it down. |
| `docs/adr/` | One file per architecture decision: the rule, why, and how it is checked. |
| `tests/` | Tests of the repo as a whole: `structure.test.ts` (ADR 0014). |
| `docs/settings.md` | Every setting in config.json and secrets.json, with its default. |
| `CLAUDE.md` | The one file coding agents read first: setup steps, where the docs are, and the rules for the config folder. |
| `extension/` | Kage's Chrome extension (#114): plain JS, no build. It polls the hub (`src/connectors/browser.ts`), reads tabs, and acts in them through Chrome's debugger, one action at a time; a major step waits for the owner's yes (src/core/browser-act.ts majorAct). |
| `app/` | Kage's desktop app: one web UI, its own package (React, Vite), the same on every platform. `tests/structure.test.ts` keeps its parts apart. |
| `desktop/` | The Mac app window (Tauri, ADR 0028). It carries Kage and its own Node. With no terminal install, it puts that copy in `Application Support/Kage`, starts it, and shows the signed-in page in a native window (ADR 0035). `desktop/build.sh` builds `Kage.app` and the dmg, unsigned for now. |
| `app/landing/` | The public landing page, built from the app's real components on one lit wall. `node docs/site/landing.mjs <gh-pages checkout>` writes it to the site. |
| `app/text/` | Plain text functions that both the design system and `hub-client/` use: Slack emoji names to emoji. They import nothing else. |
| `app/design/` | The design system: tokens, components and the gallery. It knows nothing of Kage. `contrast.ts` and its test hold every text and mark colour to WCAG AA in light and dark. |
| `meetbot/` | Kage's meeting bot (#63): its own package, run on any machine with a screen or Xvfb. It drives its own Chromium into a Google Meet and talks to the hub at the meeting webhook (`src/connectors/meeting.ts`). All of Meet's page knowledge is `meetbot/page.js`. |
| `screen/` | Kage Screen (macOS 15 or later): a small ScreenCaptureKit app that records the screen or takes one picture of it, reads the front window's elements, and acts on the Mac for the `computer_look` and `computer_act` tools (a ref, clicks, keys, typing), drawing Kage's own cursor so the owner sees each step. CI type-checks it on macOS. It runs as its own app, so macOS asks the owner once to allow it, and the hub and its sessions never hold screen access. `src/runtime/screen.ts` builds and drives it. |
| `metabot/` | The Meta bot: answers strangers on a Facebook Page, in Instagram DMs and under Page comments, as its own process with no tools (ADR 0020). One model call, a fixed check, a guard, then a draft or a send by mode. Setup and settings are in `metabot/README.md`. |
| `waha/` | Kage's WhatsApp bridge (#351): `compose.yaml` runs WAHA in Docker, `up.sh` starts it on the ports in the settings, and `qr.sh` links the owner's phone. No keys: the container reads `waha/.env` in the config folder, which the hub writes from secrets.json. Steps are in docs/settings.md, "WhatsApp". |
| `skills/` | Skills every Kage session loads (the router passes the repo as a plugin, `src/hub/router.ts`). Generic lessons only: no names, ids, customers, dates or quotes. |
| `.claude-plugin/`, `.mcp.json`, `hooks/` | Used only when Kage is installed as a Claude Code plugin (tmux panes on the plugin route). |

## Add a connector

Copy `src/connectors/email.ts`. Build its `Task` with `taskAsOther()` from `src/core/gate.ts`. Use `taskAsOwner()` only when a core rule proves the owner sent it, and name that rule in the PR.

Add its row to `CONNECTORS` in `src/core/connector-table.ts`, and its port to `PORTS` there if it listens on one. `kage connector` and the screens list connectors in the order of `connectorStatesOf` in `src/core/connect.ts`, not in row order. The names in `kage connector`, the app's connect and disconnect, the on and off setting, the reply type and the sign-in reason follow from the row.

Then run `npm run typecheck`. A new `reply` fails in the tests that build a full set of fake replies, so add its key there too. It also fails until each of these has an entry that the row asks for:

| When the row has | Add | In |
|---|---|---|
| any row | its on check | `connectorStatesOf` in `src/core/connect.ts` |
| any row | its app settings, or `[]` | `connectorOptions` in `src/core/app-options.ts` |
| a `health` name | the log prefix that names it | `WHO` in `src/core/connector-health.ts` |
| a `tunnel` | its route and port, and its forward if it is tailnet only | `tunnelRoutes` and `tailnetPorts` in `src/core/tunnel.ts` |
| a `reply` | its session key prefix and owner flags | `OFF_SLACK` in `src/core/conversations.ts` |
| a `reply` | where the reply goes | `REPLY_PREFIX` in `src/runtime/session-link.ts`, the `replies` of its start function in `src/hub/connectors.ts`, `OFF_SLACK_REPLIES` in `src/runtime/tools/slack-reply.ts` |
| `switched: true` | its `on` setting | the schema in `src/core/config.ts` |

The type check does not find these, so check each one:

1. Its settings and secrets in `src/core/config.ts`, and the question for each missing one in `ASKS` in `src/core/connect.ts`. A pasted key also goes in `KEY_FIELDS` there.
2. Its hub wiring, in one `start<Name>` function in `src/hub/connectors.ts`. The function returns the connector as `on` and only the parts it has:

   | Part | What it does |
   |---|---|
   | `replies` | sends an answer back, by reply type |
   | `replay` | runs a stored message again after a restart |
   | `where` | names a task's place from its thread |
   | `over` | hears that a task ended, well or not |

   Then, in `startConnectors` in the same file, call the function, add it to `hooks` under the name its tasks and inbox rows carry, spread its `replies`, and return `on`.
3. Its session tools and trust flags in `src/hub/session-wiring.ts`.
4. Its telemetry count in `shape` in `src/hub/clocks.ts`, and `SHAPE` and `ERRORS` in `src/core/telemetry.ts`.
5. `senderOf` in `src/core/gate.ts`, if its sender is not plainly the owner or a teammate.
6. If turning it off removes a secret, `switchOff` in `src/runtime/connector-switch.ts`.
7. If it listens on a port, use `listen()` in `src/connectors/webhook.ts`: a taken port then turns off this connector, not the hub.
8. The inbox (`Inbox` in `src/runtime/store.ts`): `take` each message with a unique source id before you acknowledge it, and `handled` after. If the source does not resend by itself, give it a `replay`.
9. Its name, icon and text in `app/hub-client/sidebar.ts`, `one-list.ts`, `connectors.ts` and `app/design/`.
10. Its settings in `docs/settings.md`, and the frozen lists in `src/core/tests/connector-lists.test.ts` and `src/cli/tests/connector-names.test.ts`.
