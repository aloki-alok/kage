# Change the code

## Check a change

```sh
npm ci              # once
npm test            # every test file the test script in package.json lists
npm run typecheck   # tsc --noEmit
```

`npm run eval` checks behavior, not code paths (#489). CI runs it after `npm test`, and it takes about 2 seconds. It needs no model and no Slack. Each `evals/scenarios/*.json` file boots the real scheduler, dispatcher, SDK runner, Kage tools, kagelet manager, routes and incidents on the fake SDK, in a temp folder. The harness refuses to run against `~/.config/kage`. A scenario's `steps` move the clock (`at`), add a job or kagelet (`job`, `kagelet`), run the clock (`tick`), end a run (`end`), check for stalls (`stalls`), deliver a task (`task`) and call a Kage tool (`call`). Its `expect` lists every task delivered, every owner DM, every tool result and everything sent to a WhatsApp chat (`outside`), in order, as regexes. A `thread` that starts with `wa:` is a WhatsApp tag. `evals/dream/cases.json` holds dream cases: fixture threads, the lessons a dream proposes, and which must be `learned` or `never`. `checkDream` scores them. Add a scenario when you fix behavior a unit test cannot show end to end. `npm run eval <word>` runs only the scenarios whose file name, or the dream cases whose name, contains that word.

`npm run eval:live` checks that Kage still does its work well, on the real model (#553). It costs real tokens, so CI never runs it. Each case in `evals/live/cases.json` writes fake files into a temp folder, gives a real Kage session (the SDK runner, Kage's tools and skills, the hub's guards, no owner settings) one or more tasks from the owner or a teammate, and grades what the session left: its replies, files, tool calls, approval cards, settings, schedules, the reports it would file to the Kage repo (a stand-in records them, nothing is sent) and the exit code of a check command. The owner says yes to a card in an owner task and no in a teammate task, inside the turn: the hub's deferred cards (`src/runtime/deferred-approvals.ts`) are not in the eval. Teammate threads get the default sandbox, the live config folder is walled as in the hub, and a `kage` command a session runs reads an empty eval config, so a run never changes the live Kage. Each case runs 3 times, and the table gives passes, tokens in per turn (median and range) and model steps. A run that ends on an API limit counts as neither a pass nor a fail, and the gate asks for the case to run again. A change that aims to save tokens runs the set before and after, and the gate fails it when a case fails in 2 or more of 3 runs after the change but in fewer before:

```sh
npm run eval:live -- --out before.json          # on main; add a word to run only the cases that contain it
npm run eval:live -- --out after.json           # on the branch
npm run eval:live -- --compare before.json after.json
```

`npm test` runs each test file in its own process and kills one still running after 5 minutes (`tests/run.ts`). A fake that a loop calls (`ask`, `sleep`) throws after a fixed number of calls, so a loop that never ends fails its test instead of hanging the run (#277).

CI splits the suite into 4 shards (`npm test -- --shard=1/4`), and the required check `test` passes only when every shard passed. The files in `SLOW_FIRST` (`tests/shard.ts`) start first, which spreads them over the shards. A file left off that list still runs.

Tests live in a `tests/` folder inside the folder of the code they test: `src/core/gate.ts` is tested by `src/core/tests/gate.test.ts`.

`tests/structure.test.ts` checks the layout itself (ADR 0014): `src/core/` stays pure, nothing below the root imports a root file, no source file passes 300 lines, every `src/core/` and `src/runtime/` file is in the tables below, and no export goes unneeded. Each rule lists today's breaks as debt that may only shrink. The `ks` CI job ([kagestack](https://github.com/aloki-alok/kagestack), pinned in `.github/workflows/ks.yml`) fails a pull request that adds a comment or a skipped test, or that pushes a function past 60 lines. Run it locally with `uvx --from git+https://github.com/aloki-alok/kagestack ks check`. Claude Code offers the kagestack plugin when you open this folder. Its playbooks set the steps for a feature, a bug fix or a refactor, and its hook asks for a fresh review when a turn ends with new commits. The skill `.claude/skills/kage-change-code` has the rest of the clean-code rules.

The rules Kage follows, and why, are in [`docs/adr/`](docs/adr/). Read the ones that bind your change before you write code.

The Chrome extension (`extension/`) runs in a browser, so `npm test` cannot reach it. Its end-to-end check loads it into Chromium, pairs it the way `kage connector on browser` does, and attacks it with `extension/tests/e2e/page.html` (forged refs, overlays, mousemove traps, masked secrets). Run it after any change to `extension/`, `src/connectors/browser.ts` or `src/core/browser*.ts`:

```sh
uv run --with playwright python -m playwright install chromium        # once
uv run --with playwright python extension/tests/e2e/run.py               # 31 checks, exits 1 on a failure
```

Seven tests call a real model, so `npm test` skips them. `sandbox.test.ts` starts real sessions with `harness.sandbox` on and checks that the token files, the settings and the hub code stay closed. It also runs one tmux pane (skipped without tmux) that unsets `KAGE_SESSION` and tries to write `config.json` and read `secrets.json`. `sandbox-off.test.ts` starts one with the sandbox off (`harness.sandbox false`, and the owner's own threads by default) and the hub's hook rules: the shell writes, binds a port and reaches the web and the SSM relay, and the token files and settings stay closed. Run these three after any change to `protectConfig` or `toolRefusal` in `src/runtime/path-guards.ts`, or to a session's sandbox or permission settings. `sandbox-teammates.test.ts` checks the default, `teammates`: a teammate's thread cannot read `secrets.json` with a reworded command, and the owner's own thread binds a local port. They cost a few cents:

```sh
KAGE_LIVE_TESTS=1 node --test src/runtime/tests/sandbox.test.ts src/runtime/tests/sandbox-off.test.ts src/runtime/tests/sandbox-teammates.test.ts
```

`src/runtime/tests/agent-allow-lines-live.test.ts` checks that an owner allow line and auto mode, which skip `canUseTool`, still cannot run a shell command on an agent's task, because the PreToolUse hook refuses it first (#518). Run it after an Agent SDK upgrade or any change to the session hook:

```sh
KAGE_LIVE_TESTS=1 node --test src/runtime/tests/agent-allow-lines-live.test.ts
```

The fifth, `src/runtime/kagelets/tests/all-live.test.ts`, runs a session set up as a `tools: all` kagelet: everyday git and web work runs, a forced push and a sending web request are held, and the tokens, the settings, its `job.md` and Kage's code stay closed. Run it after any change to `src/core/held.ts` or the kagelet grant check:

```sh
KAGE_LIVE_TESTS=1 node --test src/runtime/kagelets/tests/all-live.test.ts
```

Two more check goal-seeking kagelets (#427). `keep-watching-live.test.ts` gives a Kage session with the repo's skills the owner's "keep watching the open P1s", and checks it saves a kagelet with an objective, a measure and a target, and says its goal in the thread. `objective-live.test.ts` runs a kagelet three times as its number goes 7, 4, 4, and checks each report names the change and a next step. Run them after any change to `src/core/objective.ts`, the report tool, or the kagelets and watching-jobs skills:

```sh
KAGE_LIVE_TESTS=1 node --test src/runtime/kagelets/tests/keep-watching-live.test.ts src/runtime/kagelets/tests/objective-live.test.ts
```

`tests/upgrade-drill.sh` installs the previous release from a local copy of this repo, keeps an old env file, runs `kage update --stable` to your commit, starts the hub once (it stops at Slack, which refuses its fake tokens), and checks the settings and `kage doctor`. CI runs it on every pull request (`.github/workflows/upgrade.yml`), and `kage release` refuses a commit where it failed. Run it after a change to `install.sh`, `setup.sh`, the settings import or the packages. It upgrades to HEAD, so commit first:

```sh
tests/upgrade-drill.sh
```

`tests/fresh-install.sh` installs your last commit in a clean Linux container, once for a bash user and once for a plain sh user. It checks that a new terminal finds `kage`, and that `kage app` before the setup points to `kage setup`. It needs Docker or Podman. The `install` workflow runs it:

```sh
tests/fresh-install.sh
```

`tests/setup-rehearsal.sh` lets you go through a first install and `kage setup` the way a new person does, from your working tree with uncommitted changes. It runs in a throwaway HOME. A stand-in Slack page on 127.0.0.1 hands out fake tokens, and stand-ins for `open`, `launchctl` and `tmux` keep your real Kage, its LaunchAgent and its tmux session untouched. Run it in a terminal on macOS after any change to what setup prints:

```sh
tests/setup-rehearsal.sh
```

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
| `src/hub/router.ts` | The hub, loaded by `hub.ts`: wires connectors, the dispatcher, the runner and the store. Its header names the few rules still in it. |
| `src/hub/config.ts` | Reads the settings files and makes the Slack clients. Only `src/hub/router.ts`, `plugin/server.ts` and `src/cli/` import it; everything else logs through `src/runtime/log.ts`. |
| `src/hub/slack-side.ts` | Picks the Slack side once at start: the live connector, or the one from `src/connectors/slack/absent.ts` when Slack is not set up or refuses its tokens. It moves the main chat to the real DM when Slack is added (ADR 0034). |
| `src/hub/secret-retry.ts` | Runs a failed Slack secret command again, further apart, for about a day. Kage restarts at a quiet moment once every command answers. |
| `src/hub/connector-key.ts` | Saves a key pasted in the app into `secrets.json`, for the fields `src/core/connect.ts` allows. |
| `src/hub/option-save.ts` | Saves one setting from the app: a config key, a pasted secret, or a token Kage makes and shows once. It takes only the keys in `src/core/app-options.ts`. |
| `src/hub/app-hands.ts` | Does an app action for a session over the same socket the app uses, and keeps the orders the app window follows. |
| `src/hub/app-socket.ts` | Opens the hub's socket for the app and the command line, with the actions it takes: settings, accounts, connectors, threads, cards, kagelets and the hub's own update. It also builds the store of thread names, pins and archives. |
| `src/hub/app-reads.ts` | What that socket shows: thread, job and kagelet rows, chats, search, cards and notes. It masks secrets in thread, job and kagelet rows, chats, search hits, cards, notes and kagelet pages, before any cut. |
| `src/hub/settle.ts` | Moves a question that waits on the owner to their Handled list: they replied in its thread, its pull request ended, or Kage found it done elsewhere. Only a merged pull request recorded on the question closes it for sure, and the owner can take any of them back. |
| `src/hub/card-marks.ts` | Changes a posted approval card to what happened to it, wherever it was answered, and what a late answer is told. |
| `src/hub/waiting-upkeep.ts` | Runs `settle.ts` and `card-marks.ts` in the hub: when they look, and where their edits go. |
| `src/hub/updates.ts` | The hub's own code: the version it runs, the restart into newer code or changed settings, the auto-update to origin's stable tag, and the release the owner's hub makes. |
| `src/hub/calm.ts` | The gate on what reaches the owner unasked (`owner.notices`): it holds a notice for the daily roundup or only logs it, by the table in `src/core/messages.ts`, keeps what waits, and holds the full text of the last roundup. |
| `src/hub/connector-asks.ts` | One waiting request per connector only the owner can fix. It closes by itself when the connector is back. |
| `src/hub/progress.ts` | The "On it" line of long work in the owner's DM, edited in place with the time and the current step. |
| `src/hub/owner-digests.ts` | What the owner gets on a clock: the daily note (questions waiting a day, grants with no card) and the Monday retro. |
| `src/hub/phones-up.ts` | After a start of the hub with phones on, starts the app's server when nobody opened the app, so a paired phone reaches Kage after the computer restarts. It tries 5 times, a minute apart, and leaves a server the person closes alone until the hub starts again. |
| `src/hub/app-reload.ts` | On a Mac, after an update, starts the app's server again when it still runs the code from before. It never does so during a voice call, leaves a closed app closed, and stops after 5 tries. On Linux the service would end that server at its next restart, so the job does not run there. A second job, on every system, builds the app's screens again when an update changed only them. |
| `src/hub/dreams.ts` | The nightly dreams: Kage's own over the day's threads, and each kagelet's over its runs. |
| `src/hub/connect-oauth.ts` | The sign-in flow for Slack, GitHub and Google (#868): `start` gives the authorize link with a state and a PKCE challenge, `finish` checks the state, swaps the code for a token inside the hub, and writes it to secrets.json. The answers hold only the connector and its new state, never a token. `off` turns a connector off through `src/runtime/connector-switch.ts`. |
| `src/hub/slack-app-maker.ts` | Makes the owner's own Slack app from one pasted app configuration token: one at a time, with Kage's manifest, then saves its client id, secret and app-level token to `oauth-apps.json`. The pasted token is never saved. |
| `src/hub/connector-can.ts` | Which connector rows may show a button (`can`): Slack with a client, GitHub with a tunnel and a login, a Google reconnect with a client, and WhatsApp when its bridge answers and the session is not WORKING. Every other row shows only its state. |
| `src/hub/connector-facts.ts` | The facts `connector-can.ts` reads: whether a client exists, whether the tunnel and a GitHub login are present, and what the WhatsApp bridge says. It refreshes them in the background every 30 seconds, so the connectors question never waits. |
| `src/hub/whatsapp-link.ts` | `whatsapp-link` from the app: starts or restarts the WhatsApp bridge session when needed and returns its status, and the QR as a picture while the session waits for a scan. |
| `src/hub/connect-github.ts` | `connect github` from the app: starts the GitHub app setup page and returns its address. With no public address or no GitHub account name it returns the steps instead. It saves the app's key and secret when GitHub hands them over. |
| `src/hub/connectors.ts` | The connectors the hub starts beside Slack (GitHub, meetings and the meeting bot, email, voice, Siri, WhatsApp, SMS), and one function per connector for how a reply reaches it, how a stored message replays, how it names a task's place and what it does when a task ends. |
| `src/hub/job-events.ts` | Jobs that an event wakes: it builds the channel watches and the job webhook server (`src/connectors/job-hooks.ts`) from the `tripwires.*` settings, rebuilds every watch from the stored triggers at start, and gives the router one place for `schedule`, `unschedule`, the Slack hooks and the webhook replay. |
| `src/hub/kagelets.ts` | Kagelets in the hub: the minute sync of their files into schedules and grants, the cost flags and caps, their memory, the manager's side, the owner's notes to one, and the chains between them. |
| `src/hub/telemetry.ts` | Telemetry in the hub (ADR 0019): the install id, the minute export job, Claude Code's telemetry env for every session, and the crash code written before exit. |
| `src/hub/relay-rules.ts` | Which turns reach servers through the SSM relay: an owner's Slack thread, a cleared teammate step, or an app chat while everything in the turn came from the computer. |
| `src/hub/owner-commands.ts` | What the owner asks from their terminal or DM: the status line, `kage thread send`, `kage relay`, and `say` (an app on this Mac posts as the owner). |
| `src/hub/permissions.ts` | Gives the list of standing permissions what the settings file and the Claude Code settings files of this hub grant. |
| `src/hub/app-settings.ts` | The app's Settings page behind the hub socket: it reads the owner's name, phone, home, Kage's name, notifications, Away state and whether Claude Code is signed in, and saves them in one call. Profile facts apply at once. Config keys are saved and listed as waiting until Kage is quiet. |
| `src/hub/paused-job-asks.ts` | The waiting item of a job the hub paused because it cannot run: added once, closed on resume. |
| `src/hub/owner-jobs.ts` | Jobs from the owner's terminal (`kage schedule add`, `rm`, `pause`, `resume`, `tune`), checked where they enter the socket: the same job the `schedule` tool makes, through the same hub calls. A paused job waits in the store with its state until resume. `pause-all` marks what it paused, so `resume-all` brings back only those. |
| `src/hub/job-budget.ts` | The daily job budget (`jobs.dailyUsd`): the day's job-lane spend from the costs ledger, read at most once a minute, the scheduler's hold at the budget, and the one DM a day that says so. |
| `src/hub/read-routes.ts` | The named read routes in `dbRead.routes`, handed to a Slack session or a Mac chat only, so `db_read` reads a database through the hub. |
| `src/hub/inbox.ts` | `send N` and `skip N` on the list the last daily note showed: posts the draft as Kage in its Slack thread, or drops the item. |
| `src/hub/trust.ts` | The trust record in the hub: learns a line from the owner's typed answer to the one open typed ask in a thread, answers `kage trust revoke`. |
| `src/hub/app-keep.ts` | Cards and notes kept for the Mac app when the owner picked `app`: each goes to the Slack DM once if it waits 5 minutes unanswered, or when the app closes or the owner goes away, and the kept list survives a restart. |
| `src/hub/whatsapp-cards.ts` | An approval card sent to the owner on WhatsApp when they picked that channel, with a four-digit code, and their `yes` or `no` reply answering that card once. |
| `src/hub/phone-owner.ts` | Calling the owner: runs `connectors.call.command` with a one-time voice code and the reason, and says why when it cannot. |
| `src/hub/owner-profile.ts` | The owner profile in the hub: loads and saves it, prefills it at start from this Mac, the Slack profile and the linked WhatsApp number, learns working hours from the owner's replies, and parks non-incident owner lines until those hours. |
| `src/hub/clocks.ts` | Every repeating job of the hub in one list, in the order they run: its name, its period and what it calls. `src/hub/router.ts` hands the list to `runJobs`. |
| `src/hub/thread-control.ts` | What happens to a thread: a task goes in, who may stop it, what a stop lets go, a delivery that fails or a run given up on, a closed thread, and the trust a task leaves behind. |
| `src/hub/owner-channel.ts` | How the hub tells its owner something: the app's kept notes, calm mode, the cards a restart restores, the WhatsApp copy and the channel each setting picks. |
| `src/hub/google-start.ts` | Builds the Google reader, the watch job and the saved trouble reason the connector list shows. |
| `src/hub/gmail-watch.ts` | The Gmail watch (`connectors.google.watch`): every 10 minutes inside the owner's working hours it reads new unread inbox mail, asks a small model which mail needs the owner, and posts a note for each. A saved cursor stops a restart from posting twice. |
| `src/hub/self-check.ts` | The hourly doctor run (`src/runtime/doctor-watch.ts`) wired to the owner DM, the event ledger and, on a hub whose gh login can push to the Kage repo (checked at each filing), `fileFound` for a check that did not run, inside `report.perDay`. |
| `src/hub/handoff.ts` | How a task reaches a session, live and after a restart: the usage-limit pause, the open turn and the inbox mark, and what runs again from the messages and turns the last run left. |
| `src/hub/turn-ends.ts` | What a person sees when a turn ends or goes quiet: 👍 when nobody answered it, the failure or stop mark and one line when it failed or was cut, or one line while it stays open with no progress. An email or WhatsApp task that asked for an answer and ended with none is told to the owner, unless the turn told them directly. |
| `src/hub/thread-notices.ts` | Posts the hub's own notices in a thread, and tells people when a hook dropped their prompt. A notice for an email, WhatsApp, GitHub or call task goes to the owner. |
| `src/hub/startup.ts` | What the hub does once at start: exits when another hub already runs, sets the exit handlers, and after it connects moves an old `threads.json` into the store, names unnamed threads, adopts cron jobs exported from tmux panes, tells the owner about an update, unplaced settings or missing Slack scopes, and replays messages the last run heard but never handled, each once. |
| `src/hub/browser-start.ts` | Starts the Chrome extension's connector when a browser token is set, reads `connectors.browser.block`, and makes the screen recorder on macOS. |
| `src/hub/sdk-setup.ts` | Loads the Agent SDK and finds `claude`, or falls back to tmux panes, and builds the options every SDK session starts with: Kage as a plugin, its memory folder and the plugins the owner turned off. |
| `plugin/server.ts` | For tmux panes only: serves Kage's tools over MCP inside each pane and relays approvals. |
| `plugin/private-data-guard.ts` | The plugin hook (`hooks/hooks.json`) that runs the rules in `src/core/guards.ts` and `src/runtime/path-guards.ts` inside tmux panes. The SDK runner applies the same rules in process. |
| `plugin/turn-end.ts` | The plugin's Stop hook: marks the end of a pane's turn, so `src/runtime/pane-turn.ts` can give the owner's folded-in message its own turn with the owner's tools. |
| `src/core/` | Pure rules. See the table below. |
| `src/connectors/` | Where Kage hears from. Each turns a message into a `Task` (`src/core/task.ts`). Who may drive Kage is decided in `src/core/gate.ts`, not here. |
| `src/connectors/slack/` | The Slack connector, end to end: `connect.ts` (the transport Slack reaches Kage by, the gate's call, tasks and replies), `directory.ts` (names, places and the thread a task quotes), `task-text.ts` (the task's text: who asked, agent notes, trust), `socket.ts` (the Socket Mode link and its restarts), `http.ts` (the same events, slash commands and button presses over HTTP, signed, at `/slack`), `commands.ts` (slash commands), `say.ts` (`kage say`), `owner-outbox.ts` (notices to the owner that wait for the network), `stages.ts` (the one log line per task with the time each step from Slack to the hub's hand-off took), `marks.ts` (the reactions that say where a message's turn stands), `pane.ts` (a tmux pane follows the hub: with Slack off, its posts go to the app), `absent.ts` (the same shape when there is no Slack: what is for the owner goes to the app, and every other call is refused), `afk.ts` (the AFK stand-in's Slack side), `follow.ts` (the Slack side of a conversation Kage carries on for the owner), `heard.ts` (the one-or-two-word ack), `channel-post.ts` (a channel post as the jobs that watch it get it), `catch-up.ts` (the DMs and tags sent while Kage was not connected, looked for at each reconnect and after sleep: run when fresh, listed to the owner otherwise) and `missed-read.ts` (the Slack reads that find them). Slack's pure rules stay in `src/core/slack-*.ts`, the session's Slack tools in `src/runtime/tools/slack-tools.ts` and `src/runtime/slack-read-tools.ts`, and `kage slack` in `src/cli/slack.ts`. |
| `src/runtime/` | Where sessions run, and the hub's state. See the table below. |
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

### src/core/

| File | Rule |
|---|---|
| `gate.ts` | Who may start a task, the task line Claude reads, quoting the thread, teammates. |
| `roundup.ts` | The daily roundup: one line per source with its newest headline, five lines at most, and the full text behind each line. |
| `agents.ts` | Talking to another agent: the tag on every part of a post that must reach it (only with `tag_agent`), and the loop guard. |
| `leftovers.ts` | What a session left running (#276): a process whose folder is gone, a test run past 10 minutes, a container its restart policy restarted within the hour, and the line that names the command that stops each. `src/runtime/host.ts` reads `ps` and the working folders, `src/cli/doctor/leftovers.ts` adds Docker or Podman, and `src/cli/top-leftovers.ts` counts them each minute for the `kage top` banner. Kage only reports, and the owner decides. |
| `host.ts` | The host snapshot (#728): every metric with its unit and source or the reason it is missing, rates from two samples on one boot (none across a restart, a counter reset, a sleep or a clock jump), the pressure level from OS pressure, paging and CPU (never from used swap alone), and ok, partial or unavailable. `src/runtime/host.ts` reads the machine. |
| `host-linux.ts` | Reading `/proc/meminfo`, `/proc/pressure/memory`, `/proc/vmstat` and `/proc/diskstats` (whole disks only). |
| `host-mac.ts` | Reading `vm_stat`, `vm.swapusage`, `kern.memorystatus_vm_pressure_level`, `top` process footprints, the `ioreg` block storage statistics and `kern.boottime`. |
| `host-procs.ts` | Naming a process from an allowlist of known tools (language servers, dev servers, the Kage hub, Claude Code, container engines, macOS apps), so no raw command line, URL or environment-shaped title ever leaves it, plus the `lsof` socket and CPU time readers. |
| `host-groups.ts` | Resource groups for `kage mem` (#729): each process joins its nearest named ancestor (an engine or app joins by name), with memory, CPU, folder, listening ports, client connections (connected, not proof of requests), activity over a stated window (observed, none observed, or unknown) and a possible restart. Parent links are inferences. |
| `host-containers.ts` | Container rows from `stats` and `inspect` with fixed fields only (no environment or command), one row per container id across Docker and Podman, each counted inside its engine's total, never added again. |
| `mem-view.ts` | The `kage mem` screen: flags (`--sort`, `--limit`, `--interval` on watch), groups ranked by memory or CPU, and lines cut to the terminal width (#730). |
| `boots.ts` | Why the hub started (#255): the cause each start line in the `boots` file carries (update, settings, restart, crash with its error line, unknown, first), and the line `kage status` prints. `src/runtime/hub-log.ts` writes the cause on the way out and the line at start. |
| `doctor.ts` | What `kage doctor` decides from the facts `src/cli/doctor/` gathers: each ok, FAIL or note line, the closing "All good" that the release soak gate reads, and what the hub's hourly run tells the owner (`doctorNews`). |
| `claude-login.ts` | Which Claude login Kage runs on (its own year-long token or the owner's `/login`), the day it ends, the warning 14 days before, and the fix for each. `src/runtime/claude-login.ts` reads it, `src/cli/doctor/claude-login.ts` is the doctor line, and the daily note and `kage setup` show the same words. |
| `jev.ts` | Whether a listed agent's post needs a reply: the Jev settings, which agents it checks, the question, and how its score decides. The call is `src/connectors/jev.ts`, and `src/cli/jev-doctor.ts` is the doctor's line. |
| `config.ts` | The settings schema (one zod schema for config.json and secrets.json), the fixed table from old env names to its keys, the import and the flat env built back from it, and which changed keys apply live. |
| `app-settings.ts` | The settings the app may save (owner name, home, phone, notifications, Kage's name) and the owner profile edits it may make, checked before the hub sees them. |
| `app-options.ts` | Every setting the app offers, connector by connector: its label, type, limits and usual value. Secrets show only whether they are saved. Keys that run a program are left out on purpose. |
| `app-hands.ts` | The app actions Kage may do for the owner, what each needs, which wait for a card, and the check that a quote is the owner's own words. |
| `app-orders.ts` | What Kage may change in the app window: open a chat or page, a chat's color and icon, theme, sounds, speech speed. A later order replaces the same kind, and a window runs each once. |
| `app-contract.ts` | What the Kage app may ask the bridge (ADR 0028): the default port, the questions it may put to the hub, the cookie and token lifetimes, and the route for each request, with a refusal for any host but this computer. |
| `app-report.ts` | What a run from the app says: the doctor's lines or a command's output turned into a summary, what is fine, and each problem in plain words with the button or link that fixes it. A line with no app words never shows its command. |
| `terminal-words.ts` | Whether a string names a terminal command or a file path, so the app never shows one. |
| `talk-options.ts` | What a voice talk can be set to: the voices, allowed shapes, limits and every default. The app, the hub and the talk read it from here. |
| `spoken-numbers.ts` | Writes the numbers in an English sentence as words, so a voice does not misread an amount or a time. |
| `talk.ts` | The pure half of a voice talk in the app: splitting an answer into spoken sentences and tasks, what counts as a result, what the talker is told, and which voice the settings pick. |
| `talk-open.ts` | What a talk may open by itself: an app by name, or the front page of a site the owner just named. |
| `owner-voice.ts` | Decides whose voice a clip is: how close it must be to the owner, and closer than anyone else Kage knows. |
| `talk-log.ts` | What `kage talks` shows: each line of a talk with its time, how long the first sound and each result took, and sounds that never played. |
| `registry.ts` | Who is listed besides the owner: people, agents and each agent's owner, as `people` in config.json. |
| `slack-message.ts` | What a Slack message event is, whether a person typed it, and the `@kage` tag. |
| `conversations.ts` | A conversation and its session key, both ways. |
| `sessions.ts` | The dispatcher: one session per key, the slot limit, idle close, eviction, holds for `kage thread attach`. |
| `secret-shapes.ts` | The one list of what a key, token or password looks like. `outbound.ts` refuses it in a post, `chat.ts` masks it in the app's chat reader, and `issue-report.ts` masks it in a report. |
| `outbound.ts` | What may go out: no crowd pings, no secrets in a thread, Slack-sized parts, code blocks narrow enough for the thread panel, and a guard's SEND or HOLD on a message leaving as the owner. |
| `tool-table.ts` | One row per Kage tool, with every rule that depends on its name: runs without a card, needs Slack, owner only, counts as a post, loads first, open to a kagelet, a caller, an agent or a guest. A new tool needs a row here and its answers in `src/runtime/tests/tool-answers.json`, or a check fails. |
| `guards.ts` | Hook rules that need only the tool name and the sender: private sources, voice calls, agents' tasks (read and answer only), Slack posts only through Kage's tools. Where the two memory folders are. |
| `ask-report.ts` | `kage trust asks`: the asks that reached the owner in 14 days, by teammate and kind, and how many came after a yes to the same thing. |
| `owner-words.ts` | The owner's own words in a session transcript (`ownerText`): their tasks and the thread lines Kage marked as theirs, never a teammate's, and the check that a quote is one of them. |
| `reply-patterns.ts` | How the owner answered teammates, kept only from their own words (`reply-patterns` ledger): the note the hub writes to Kage's memory for drafts, and the saved reply a draft names when it copies one (#855). |
| `mentions.ts` | Who mentioned the owner in a channel Kage is in, and whether the owner posted in that thread since (`mentions` ledger): the daily note lists mentions left unanswered for 2 hours, up to 3 days old, once (#854). |
| `promises.ts` | What the owner said they would do later: only their own words in a thread back one, the check a promise passes before the `promises` ledger keeps it, and the daily note's list of promises due that day (#855). |
| `inbox.ts` | The owner's inbox: every open item waiting on him, newest first, with Kage's draft, the daily note's list, and `send N` and `skip N` from his DM. |
| `handled.ts` | Questions handled without an answer: the owner's Handled list, and the pull request a question names or waits on. |
| `job-carry.ts` | What a job's new session is told: the posts and closing words read from the old transcript, joined with the post record, as a capped quoted list. |
| `ledgers.ts` | Reading the ledgers: questions waiting on the owner, what Kage posted, what turns cost, the daily note. |
| `price-book.ts` | The estimate for a turn whose cost the running total cannot give: its own tokens at what the thread, else any thread, last paid per weighted token, never above the reported total. |
| `thread-answer.ts` | Cards in a thread: the owner's words there that answer its one open card (tagged, a bare yes or no counts; untagged, the words must name the step), and the line that shows a card in a thread the owner is in. |
| `yes-words.ts` | The one reading of a typed yes, no or always: under a card (everyday words), said to Kage (tagged in a thread, so a bare yes), said in company (untagged, so the words must name the step), and the plain words that a saved yes needs. |
| `trust.ts` | The trust record's rules (#667, ADR 0024): which line covers an ask (one teammate, kind and reach), what a no or a once yes does, the kinds that always ask, how the owner's typed words become lines, `kage trust list` rows and the daily receipt. |
| `thread-delta.ts` | Which thread replies a task carries: only those after the last task when the same session resumes, the whole thread for a new or reset session, and how Slack `ts` values compare. A task names its thread's mark, and the mark moves only when the dispatcher hands that task to the thread's own session (`markDelivered`), so a task a stop drops while it waits is never counted as seen. A delta built for an older session never moves the new session's mark. A task sent into a running turn counts as seen once it is handed over, even if a cut ends that turn before the session reads it. |
| `thread-meta.ts` | What the owner sets on a thread (#869): its title, pinned, muted and archived. One verb changes one thread's entry, the main chat is never archived or deleted, and a delete for good works only on an archived thread. `src/runtime/thread-meta.ts` keeps the table. |
| `thread-rotate.ts` | When a long thread starts a new session: the context its last turn read, the limit that makes it due, and the note the new session gets. |
| `events.ts` | The event log's row (what happened, never what was said), its 30 days, a chain read back as `a > b > c` and where it stopped, and the fixed word a turn ended with. `run.end` carries that word as `outcome=`. |
| `kagelets/people.ts` | Who may ask a kagelet for work: its people and owners lines (one line of Slack ids each, at most 3 owners) and the check of an ask in its thread. |
| `kagelets/kagelet.ts` | A kagelet file (thread, schedule or `after:`, grant, job), the grant check, the chain check (no cycle, no missing kagelet, at most 5 deep), standing approvals per write tool and their revoke, the cost caps (off unless set) and the cost flags. |
| `kagelets/draft-check.ts` | The check of a specialist's draft before the owner sees it: a key or secret by shape, then one model call for internal names, other customers and unstated prices, dates or promises. It returns one line for the owner, which says so when the check could not run. |
| `kagelets/message.ts` | The message one kagelet sends another (an `after:` handoff or `message_kagelet`): its fields, named after A2A's Message, its delivery states, and the check where it enters the hub. |
| `kagelets/incidents.ts` | What a failed or stalled kagelet run leads to (#487): one retry with a first line saying why, then one DM to the owner with its last words and report as data and the fix when it is known. A failure a retry cannot fix goes to the owner at once, and `kagelets.incidentsPerHour` failures in an hour pause it. A run the owner stopped never counts. |
| `kagelets/view.ts` | What a terminal shows of kagelets: the `kage top` panel, its keys, and `kage logs <kagelet>`. |
| `held.ts` | The hub's check on a kagelet's shell (`tools: all`, ADR 0018): which commands are one-way steps (a deploy, a forced push, a DB write, a delete, a send), held for Kage. It stands behind the OS sandbox, never in place of it. |
| `shell-words.ts` | Splits a shell line into commands and words, unwraps `env`, `timeout` and the like, and lists every file a line executes: a script run by a runner, by its path, by `source` or by `eval`, a file fed in with `<` or `$(cat ...)`, and a file run on another machine over `ssh`. `held.ts` and `step.ts` read commands through it. |
| `shell-stdin.ts` | Whether a command runs its input as code, the code and SQL given on its own line, and how input (a heredoc, a here-string, a pipe, a file) goes with a command through `ssh`, `docker exec` and `kubectl exec`. `held.ts` and `shell-words.ts` both read it. |
| `step.ts` | A teammate's shell step as it will really run (#790, ADR 0027): the scripts a runner runs, read and pinned by a hash of their contents, and decoded base64 payloads. The floor that always asks the owner (deletes, destroys, heavy database work, money, permission changes, a script it cannot read), built on `held.ts`. The pinned reach a standing yes saves. |
| `held-review.ts` | The cheap reviewer of a held step: the low-stakes kinds it may let run (local deletes and its own branches), what it reads as data, and its RUN or HOLD verdict, which fails closed. Also the `card-verdicts` row (written and read here only) and the evidence a kind must earn before the reviewer may release it (#542). |
| `held-rules.ts` | The owner's `allow:` lines in a kagelet's `job.md`: which held step each releases, word by word with no model, and the kinds no rule ever releases. |
| `objective.ts` | A kagelet's objective (ADR 0016): the three lines in its file, the one `value: <n>` line a measure prints, the target check, and the scoreboard every run reads. |
| `access.ts` | The access tiers: whether a kagelet's tool is read, write or act, from its name. |
| `db-read.ts` | The check a `db_read` query passes (one read statement, capped), who may read a named route (the owner, or a teammate with a live `prod-read` line), and which tasks read nothing (meetings, outsiders, bots, texts and calls). |
| `browser.ts` | What a session may see of the owner's Chrome (#114): the block list, tabs shown by id, and a page's text quoted as data. |
| `desktop-act.ts` | Acting on the owner's Mac (`computer_act`, by ref or by point): which acts and keys are allowed, and what each needs. Everyday steps run. A click, Enter or Space on a control that cannot be undone, or a one-way command sent in a terminal, asks the owner. Turning the Mac off, logging out, locking or erasing it is refused. A terminal takes one typed line at a time, and Return on a line Kage did not type asks. |
| `look.ts` | A look at the owner's front window (`computer_look`, #509): the answer Kage Screen gives, checked where it enters, and the text a session reads, one `[r12] button "Send"` line per element, with labels and values quoted as data. |
| `browser-act.ts` | Acting in the owner's Chrome: a page's controls as refs (labels quoted as data), which actions and keys are allowed, and the approval card's line, named from the page. |
| `meetbot.ts` | Kage's meeting bot (#63): which Meet links it may open, and the caption lines it posts, kept as data. |
| `browser-pair.ts` | Pairing the Chrome extension with no paste: its fixed id, the helper's folder in each Chromium browser, and Chrome's message framing. `src/cli/browser-pair.ts` is the helper Chrome starts. |
| `slack-scopes.ts` | The bot and user scopes the Slack app needs (the manifest writes them), which a granted list lacks, the doctor's lines, and whether the owner is told of a missing set. `src/runtime/slack-scopes.ts` asks Slack, and `src/cli/slack.ts` is `kage slack upgrade` (it adds the missing scopes to the app's manifest with a configuration token, or prints the lines to paste), and `src/cli/doctor/scopes.ts` is the doctor line. |
| `slack-manifest.ts` | The Slack app manifest for the chosen transport: Socket Mode with no URL, or HTTP with events and each slash command sent to the public `/slack` route. `src/cli/manifest.ts` writes it for `kage slack app`. |
| `slack-create.ts` | The pure part of making a Slack app: what is wrong with a pasted token, and what Slack's answer gives or refuses, in words the app can show. |
| `slack-transport.ts` | How Slack reaches Kage (ADR 0023): Socket Mode or HTTP from `slack.transport`, what `auto` picks (HTTP only with the signing secret and a public route), the Slack route the tunnel opens, and what one HTTP request means (a challenge, an event, a slash command or a button press). `src/connectors/slack/http.ts` is the HTTP receiver. |
| `slack-setup.ts` | Whether Slack is not set up, ready or half set up, which refusals mean a bad token and not a network fault, and the local ids Kage uses with no Slack. No Slack sender can hold them (ADR 0034). |
| `slack-files.ts` | Files attached to a Slack task: which the hub downloads (not canvases or quip docs, 25 MB each, 10 per task), the saved name, and the lines that list them in the task text. `src/runtime/slack-files.ts` downloads them with the user token into the thread's files folder. It fetches up to 3 at once and keeps a file it already saved while the copy on disk and the file in Slack are both unchanged. |
| `ssm.ts` | The one call the SSM relay runs for a session (the arguments aws gives `session-manager-plugin`: operation, region, stream and endpoint hosts), and which session keys may hold a token. |
| `cron.ts` | Cron expressions, which schedules are due (an `@event` job never is), and reading Claude Code's own cron jobs. |
| `email.ts` | Email as a way to tag Kage: who may (the provider's DKIM signature, not only DMARC), the ask in the new text, the reply-all, and the guard on a reply that leaves the owner's domains. The SES, S3 and SQS calls are `src/connectors/email.ts`. |
| `whatsapp.ts` | The owner's WhatsApp: the owner's tag is the only way in, the armed-chat stand-in, the guard that reads every message before it leaves as the owner, and what a look at the WAHA bridge means: the problem line with its fix, the hub's one DM down and one back, and when a message is too old to act on. The WAHA calls, the bridge look and the read for missed tags are `src/connectors/whatsapp.ts`, the signed webhook is `src/connectors/whatsapp-webhook.ts`, what the owner asked in each chat, and the start and end of a hand-over, are in `src/connectors/whatsapp-takeover.ts`, and `src/cli/doctor/whatsapp.ts` is the doctor line. |
| `whatsapp-turns.ts` | Who answers a WhatsApp chat while a task works in it: the stand-in waits, stays silent when the task replied, and answers when the task ended with no reply. An end that is never heard stops counting after an hour. |
| `low-disk.ts` | When free disk space counts as low (under 10 GB, over again at 12 GB), the owner's one notice and the doctor line. `src/runtime/low-disk-clock.ts` looks every 5 minutes, and `src/cli/doctor/disk.ts` is the doctor check. |
| `tripwire.ts` | Tripwires: the pure rules of a probe that wakes a session only when its output changes, or when its last line says to (#516). How output is normalized and fingerprinted, the words of a command, the temp paths a job may not name (the OS clears them), which ignore patterns are safe, whether a pin changed, what one run does to a job's state (a wake, a failure ping), the hash kept of a job webhook's token, and when a hook needs the owner's card. |
| `shadow.ts` | Self-swap (ADR 0017): a twin's link to the job it shadows, and the pairing of that job's acts (own-thread posts and prod writes) with the twin's verdicts into matches and misses, and when a swap is due. |
| `afk.ts` | AFK mode: which threads the stand-in watches, when it posts or phones the owner, and what it may say. |
| `follow.ts` | The rules for a conversation Kage carries on for the owner: which message gets an answer, when it ends, and what the guard and the session are told. |
| `job-needs.ts` | The tools a job names in `needs`: which are live (each connected MCP server's tools, named as a session sees them, and nothing known while one still connects; for a job whose runs get a teammate's trust, none of the owner's), and the owner's one DM when one goes missing, or, for jobs that can never run, one DM that lists them with each fix (such a job is refused at add, tune and move). A teammate's trust has the tools in `sharedTools`, so those count. Also which of a job's needs a twin woken by events can never load, because its runs get a teammate's trust (#641). |
| `pane-turn.ts` | Who a tmux pane's turn runs for: the lowest sender in it, the owner's message marked when it joins someone else's turn and run again on its own once that turn ends, and a message that came after the turn's last step kept for the next turn. |
| `owner-channel.ts` | Where a message to the owner goes: kept for the app when `owner.channel` is `app` and an app window has an open event stream (`app-presence.ts`), the WhatsApp chat when it is `whatsapp`, and the Slack DM otherwise or when a send fails. |
| `owner-profile.ts` | The owner profile: each fact with its source and time, the learned working hours, the block sessions read, and the rule that a non-urgent line waits outside those hours. |
| `google.ts` | What Gmail and Calendar answers mean: the token refresh answer (`invalid_grant` is a revoked grant), a message as a row or as plain text with HTML removed and a cap, mail quoted as data, which mail never reaches the model (promotions, lists, automated mail), the model's yes or no, and when the Gmail watch may run (learned working hours, else 09:00 to 21:00). |
| `unfinished.ts` | A turn that was cut, failed or went quiet: why, and the one line its thread gets. |
| `rerun.ts` | The one rule for a run that was cut: how far it got decides whether it runs again, with what note, or stops (ADR 0037). |
| `quiet-turns.ts` | Which running turns have made no progress for too long, said once each: 30 minutes, or 2 hours with a step still running. A turn on a card, a usage limit pause and time asleep do not count. |
| `background-work.ts` | Which messages still wait for work their own turn left running, so 👍 comes only once that work and the turn it wakes have ended. |
| `blocks.ts` | When the safety check stops a turn: the line in the thread, the owner's DM, and whether the thread closes. |
| `commands.ts` | Local slash commands (`connectors.commands`). |
| `auto-update.ts` | Whether the hub may move its own checkout to origin's `stable` tag, the link to what changed, and `soakGate`: whether a commit ran long enough on the owner's hub to be released. |
| `release.ts` | The next version and the release notes from merged PR titles. |
| `phone-actions.ts` | What a paired phone may ask the app for (ADR 0033): every action, field, question, request kind and talk step, refused unless listed. |
| `phone-devices.ts` | The paired phones: add, check a token, rename, remove, and read the stored list. Only token hashes are kept, and a damaged list lets nobody in. |
| `phone-knock.ts` | Who may reach the phone listener at all: the owner's own Tailscale login, the exact Host and Origin, never a Funnel request. |
| `phone-pairing.ts` | Pairing a phone: the window on the computer, the six digit number, Allow, and the one token a phone gets. |
| `phone-secret.ts` | Hashing and comparing a phone's secret and token, and the shape of the randomness the pairing is given. |
| `phone-serve.ts` | Whether port 8444 in `tailscale serve status` is free, Kage's own route to the phone listener, someone else's or public, and the two commands that open and close that route (ADR 0033). |
| `picture-size.ts` | The width and height of a PNG, GIF, JPEG or WebP, read from its first bytes. |
| `preview.ts` | How an approval shows the call it asks about. |
| `chat.ts` | One session's transcript as a chat for the app: what was asked, Kage's notes and replies, and each tool step with its full input and its result, every text masked. `maskSecrets` hides known secret values and token shapes. |
| `permissions.ts` | Each standing permission in plain words, from the places that keep one. |
| `message-search.ts` | What a search of chats matches: the words of a query and the line shown around the first one. |
| `transcript.ts` | Turning a Claude Code transcript line into a line a person can follow. `src/runtime/transcript-tail.ts` reads the new lines from disk. |
| `telemetry.ts` | What an event row may tell the world (ADR 0019): fixed words and numbers per kind, the crash fingerprint, the OTLP body, whether telemetry is on, and the session env that never sends content. |
| `stats.ts` | What `kage stats` shows: spend per day, per connector and per model, tokens per turn by kind of thread, runs, refusals, turn time, how turns ended, turns with an estimated cost, hub starts, the outcomes of reports to the Kage repo and posts per kind (`post-kinds.ts`), from rows Kage already keeps (no content). `src/cli/stats.ts` reads them. |
| `post-kinds.ts` | The `post` event row (#242): one per post Kage makes, with its kind (reply, people, card, canvas, heard, ack-skipped, `notice:<id>`, or edited and deleted later), the token it used (bot, owner, or none) and the channel type (dm, group, channel, whatsapp), never the channel, the thread or the text. `src/runtime/ledger.ts` writes one for every `posted` row, `src/runtime/kage-tools.ts` for a skipped ack, an edit and a delete, and the hub for each line the Slack connector or the owner channel sends. `src/core/stats.ts` counts them, and telemetry never sends them. |
| `task.ts` | `Task`: what a connector turns a message into, and what a runner takes (ADR 0002). |
| `instructions.ts` | What every session reads first: who it is (Kage, a kagelet, or a kagelet's nightly dream), whom it serves, how it answers, and each kind of task's limits. A kagelet reads Kage's door rules word for word. |
| `list-command.ts` | Whether a shell line only lists, searches or prints files, read with its quotes, so the owner's session may name Kage's memory and files folders in it. Anything it cannot read counts as no. |
| `secret-commands.ts` | A token in secrets.json that names a command (#158): which tokens do, by dotted path, the settings where reading such a token runs its command, and each failed command named. `src/runtime/config-files.ts` runs each command at most once per process, only when its token is read, and `src/runtime/path-guards.ts` refuses them inside sessions. |
| `secret-prompt.ts` | A hidden token prompt's rules: what each key does to the line, whether a paste is the token asked for (and which one it is when not), and how a saved token is shown. `src/runtime/terminal-secret.ts` draws the prompt, and `src/cli/ask-secret.ts` is its entry for `setup.sh`. |
| `away.ts` | What bare `kage` says happened since the owner last looked: replies and threads, kagelet runs, kept lessons and spend from the ledgers, the asks still waiting on them, and how many kagelets are on. `src/cli/home-screen.ts` draws it beside the wordmark and saves the time of the look. |
| `voice.ts` | How the `kage` command speaks and looks: one color for Kage and its work, a warm one only for what needs the owner, the marks (✦ • ◆ ◌), the wait flicker, the wordmark with its cast shadow, and a session step in Kage's words for `kage logs`. `setup.sh` repeats the colors, marks and flicker, and the test checks they match. `src/cli/voice.ts` turns color on only at a terminal without `NO_COLOR`. |
| `messages.ts` | Every fixed line Kage writes to the owner on its own (a held reply, a failed event, a release, a settings refusal), one row per message: its words, its kind, when it reaches the owner and whether a person waits for it. A call site never writes the words itself (#241). It remembers the id of each of its last 100 lines, so a post of one counts as `notice:<id>` (#242). |
| `text.ts` | Text helpers every rule shares: `oneLine`, and `quotedLine` for someone else's text (no `<channel>` tag survives). |
| `setting-docs.ts` | What `kage config set` says with no value: every setting from `docs/settings.md` by section with its value and default, one setting in full, and the closest key to a typo. |
| `cli-help.ts` | The closest real `kage` command to a mistyped one. |
| `dream.ts` | The nightly dream job: what it reads for lessons, how it tidies Kage's memory, which lessons may leave this machine, and `checkDream`, the check a lesson passes before it reaches memory (#488): two threads or more with exact quotes, enough confidence, a nightly cap. A knowledge flag (`flags` ledger) from a working session lets one thread prove a lesson, quoted from that thread or the flag, and the dream closes each flag as fixed, merged or dismissed (#541). |
| `connector-table.ts` | The one row per connector: its docs heading, how it is set up, whether it has an on setting, its reply type, its name in health, its tunnel paths, its off note and why it has no sign-in. Also the default ports (`PORTS`). The connector names and the lists of them come from here. |
| `connect.ts` | Whether each connector is on (#551): one check per connector, from the settings, that `kage connector`, the tunnel and the doctor read. A connector is on, turned off by the owner, or unset with the settings it still needs, and the one step left for each. `src/cli/connect.ts` is `kage connector`: the list, the Chrome extension's pairing, and on or off for the connectors with an on setting. `kage connector on github` makes the Kage GitHub App (`src/runtime/github-app.ts`), adds an org with `--org`, and turns it off. |
| `oauth.ts` | The pure part of an OAuth sign-in (#868): each provider's authorize link and scopes, the PKCE challenge, what a redirect means (a code, a decline, or a state Kage never made), and what each provider's token answer gives. Google asks only for sign-in, Gmail read and Calendar read. |
| `tunnel.ts` | One tunnel for every Kage port another machine needs (#492): the route each connector that is on gets (public by path on Kage's own port 8443 for what the internet calls, the tailnet for the meeting bot and Siri), the Tailscale commands that open and close only the routes Kage recorded as its own, each route's state read back from `tailscale serve status`, and the doctor's lines. `src/cli/tunnel.ts` is `kage tunnel`, `src/runtime/tailscale.ts` finds and asks Tailscale, and `src/cli/doctor/tunnel.ts` is the doctor line. |
| `sms.ts` | Texts (SMS) to US numbers: the STOP, START and HELP keywords, the 2pm to 8pm Eastern send window, billed segments, a US number in E.164, the order a text's status moves in, a campaign's legal steps and its report, and the task line for a stranger's text. |
| `sms-providers.ts` | What an SMS provider's webhook means (Twilio and Telnyx), and the check of its signature before the body is trusted. |
| `signature.ts` | A webhook body signed with a shared secret: `X-Hub-Signature-256`, as GitHub and Meta sign, and Slack's `v0` signature over its timestamp and body, refused when the timestamp is more than 5 minutes from now. |
| `github.ts` | Which GitHub events wake Kage (#552): only a tag of the Kage app, in a comment, an inline review comment, a review, or a new issue or pull request, from someone the repo lists as owner, member or collaborator, and never from a bot. A tag is heard only from the person who acted, and it is the owner's only when that person's user id is the saved one. `githubOwner` picks the login and user id at setup. The installations Kage acts on (those on the accounts the owner allowed), and the manifest of the app `kage connector on github` asks GitHub to make. `src/connectors/github-app.ts` signs the app's token and lists its installations, and `src/runtime/github-app.ts` is the page that makes the app. |
| `github-approve.ts` | When Kage approves a pull request as its GitHub App (`connectors.github.approve`): the gates every pull request passes first (open, its author and every push to its branch from `people`, not a draft or a fork, no `hold` label, a protected base, no policy file changed, no more files than Kage reads), then the first rule of the policy that matches, then the branch's required checks on the head commit. Each verdict has a code, a reason and a fix, and becomes the `Kage policy` check an agent reads. Which webhook events start a check. `src/connectors/github-approve.ts` reads the facts (`github-approve-read.ts`), approves the head commit, merges it under a `merge` rule, writes the check, drops Kage's approvals that no longer hold, and checks every open pull request at start, hourly and when a policy file changes. |
| `github-fix.ts` | When Kage fixes the owner's stuck pull request (`connectors.github.fix`): which events mean stuck (a check suite that failed or timed out on a commit, a listed owner, member or collaborator asking for changes), the gates before a fix starts (open, the owner's own, not a draft, a fork or held, a plain branch name, the event's commit still the head, one fix per commit and reason, at most `perPr` per pull request), which failed checks are worth a fix (required by the base branch and passing there), and the task text, with the review quoted as data. `src/connectors/github-fix.ts` reads the pull request and its required checks on both commits, keeps the count, starts the fix on the pull request's own conversation (`gh:<repo>/<number>`, whose replies post as the app's comments), tags the owner on the pull request when the fixes run out, and in `shadow` only logs what it would start. |
| `github-policy.ts` | The policy file (`.github/kage-approve.json` in the repo at the target branch, else `kage-approve.json` in the org's policy repo), parsed where it enters: `people`, and ordered `rules` whose conditions (`targets`, `anyFile`, `moreLinesThan`, `author`, `branch`, `onlyFiles`) pick `approve`, `merge` or `person`. The first shape (`authors`, `needsPerson`) still reads, as a high-risk rule and a catch-all. |
| `kagelets/memory.ts` | A kagelet's own memory folder (#98): what its prompt reads, and the one path into the folder. |
| `log-repeats.ts` | One log line for a burst of the same line, with its count. |
| `meeting.ts` | A finished meeting's transcript as one task: notes, decisions, owners, open questions, and proposed actions that wait for the owner's yes. |
| `quiet.ts` | `kage stop` and `kage restart`: drain the hub, then wait for every thread to end its turn, naming each one. |
| `retro.ts` | The weekly retro: what Kage's own ledgers say to change. It proposes; the owner decides. |
| `settings.ts` | The old env file read once for import, the answer `kage config reload` gives, and which settings apply without a restart. |
| `issue-report.ts` | A report to the Kage repo (#543): the repo from the checkout's origin or `report.repo`, the scrub (names, ids, emails, paths, tokens, addresses, hosts, quotes), the fingerprint that finds a duplicate, the body for the Report from Kage or Idea form, the prefilled link, and today's count against `report.perDay`. `src/runtime/issue-report.ts` runs git and `gh`, and `src/runtime/tools/report-tools.ts` is the tool. |
| `skill-lessons.ts` | The check a lesson passes before the dream shares it with every install: nothing that tells whose Kage learned it. |
| `connector-health.ts` | What `kage status` says of each connector (#256): on or off from the hub's own start lines, when it last heard something, its failures in the past hour, and Jev's calls today. The hub feeds it every log line (`tapLog` in `src/runtime/log.ts`) and keeps it in memory only. |
| `runner-health.ts` | Whether Claude Code really runs for Kage (#838): unchecked until a run, ready after a turn that answered, failing with a cause and its fix after a failed start, a crash or a refused account, and ready again after the next answer. The SDK runner feeds it, and the app reads it from `/api/health`. |
| `socket-watch.ts` | When to restart the Slack socket by hand, because its own reconnect can stay down. |
| `app-window.ts` | How `kage app` opens the app: its own Chrome window with no tabs or address bar when Chrome is on the Mac, else the default browser. |
| `person-waits.ts` | Whether a person in a Slack thread waits for words on a task, the note a run gets after 90 seconds of silence, and the note on a message that came late because the computer slept. |
| `ownership.ts` | Who owns the Kage on this computer: ours, someone else's, unclear or none. The Mac app installs only for ours and none. |
| `install-plan.ts` | The Mac app's first open: its step names, the one plain sentence for each way it can stop, the disk image and read-only copy test, and reading a service file for the hub it runs. |
| `board.ts`, `top-layout.ts` | What `kage top` shows: each thread's state and row (`board.ts`), and where its panes go for a terminal size, the list scroll, the state marks and the chart math (`top-layout.ts`). `src/cli/top.ts` reads the hub and the store and takes keys and the mouse, `src/cli/top-feeds.ts` follows each thread's transcript, `src/cli/top-hub.ts` asks the hub for the board over its socket, `src/cli/top-draw.ts` draws the header, the ask banner, the tabbed panes, the charts and the dialogs, and `src/cli/top-screen.ts` is its grid of cells. |

### src/runtime/

| File | Holds |
|---|---|
| `host.ts` | The host sampler and shared user process inventory (#728): reads the OS with fixed commands, a 4 s timeout (15 s for the footprints, read only when asked for) and an output cap per probe, all off the event loop, one sample at a time, keeps the last reading for the next sample's rates, and lists this user's processes and missing working folders for `kage doctor`. It needs no root, network or model. |
| `host-groups.ts` | Reads `ps`, `/proc/<pid>/stat` and `cwd` on Linux or `lsof` on macOS, TCP sockets with `lsof`, and `docker` and `podman` stats, each bounded; a missing engine is skipped with a reason. It never stops anything. |
| `sdk-sessions.ts` | The default runner: an Agent SDK session per key, inside the hub. `src/runtime/tests/fake-sdk.ts` is the fake SDK its tests drive. |
| `long-output.sh` | Every shell command an SDK session runs goes through it (`CLAUDE_CODE_SHELL_PREFIX`). Output past twice `harness.commandOutputChars` bytes shows only its start and end, with the path of a file that holds all of it, and the exit code stays the command's own. Permission rules still see the command as written. Claude Code starts MCP servers and hooks through the same prefix, so anything that is not a Bash tool call (which always ends in `&& pwd -P >| <file>`) runs untouched. |
| `sdk-permissions.ts` | What a session on the Agent SDK may run: the tools that need no card, the owner's card (live in the turn, or deferred), a kagelet's grant, and the PreToolUse hook that runs the refusal chain in `src/runtime/path-guards.ts` and holds a kagelet's one-way shell step. |
| `approval-card.ts` | The words of an approval card in Slack. |
| `pull-state.ts` | Whether a GitHub pull request is open, closed or merged, read with the owner's `gh`. |
| `sdk-stream.ts` | Reading one Agent SDK session's messages: the turn's state, a refusal or a hook that drops a prompt, a usage limit, each result and who the turn was for, and the restart that carries unread tasks into the next process. Also the one log line with the time from a task to Claude's first output, and whether the session was new, resumed or warm. |
| `own-fact-sessions.ts` | Which session of a kagelet that takes handed work began without the owner's instructions and notes. Any other session of it is left for one new session: one from before it took such work, or one that was open in a terminal. |
| `owner-claude.ts` | The owner's own Claude Code setup as a lean session needs it (#506): the model and effort in `~/.claude/settings.json` and the user MCP servers in `~/.claude.json`, read when each session opens. A kagelet that takes handed work loads no settings file, so for it the folder's own MCP servers are read here too: the private ones, and the ones in `.mcp.json` that the owner said yes to. |
| `owner-limits.ts` | The rules in the owner's Claude Code settings files that only take access away: deny and ask rules, blocked MCP servers, tools that are off and the PreToolUse hooks that guard a tool call. A kagelet that takes handed work loads no settings file, so it gets these instead, and does not start when a file cannot be read. |
| `sdk-inbox.ts` | A session's input on the Agent SDK: the tasks waiting for its process, read as one stream. |
| `tmux-panes.ts` | The other runner: a Claude Code pane per key. |
| `job-needs.ts` | The MCP tools jobs need, on the hub's clock: a session with no prompt reads the SDK's MCP server status with no model turn (every 10 minutes, only while a job names `needs`), each owner session adds its own status at start, and the owner gets one DM per miss and one when it is back. The miss shows in `kage schedule list` as `blocked:`. |
| `pane-turn.ts` | Who a tmux pane's turn runs for: the sender file the plugin hook reads, and Kage's owner-only tools in that pane. |
| `kage-tools.ts` | A session's tools (about 28): the state they share about its tasks (where each came from, who sent it, what Kage posted), and the approval card. The instructions every session reads are `src/core/instructions.ts`. |
| `src/runtime/tools/slack-tools.ts` | The Slack tools every session gets, in order: edits and deletes of Kage's own posts, attaching a file, the waiting list, the prod log, and a post as Kage where no task came from. |
| `src/runtime/tools/owner-reply.ts` | What `reply` does in the owner's DM with `owner.notices` on `calm`: a scheduled run's news is kept for the roundup unless `alert` is set, and a long answer is sent back to be cut. |
| `src/runtime/tools/slack-reply.ts` | The `reply` tool: its refusals (secrets, other agents, unseen mentions, a private DM link), one table for each connector that answers outside Slack (voice, SMS, WhatsApp, email, a GitHub pull request), and the Slack post with its waiting line and reaction. |
| `src/runtime/tools/db-read-tools.ts` | `db_read`: a kagelet's read through the install's read command, and a Slack session's read through a named route. The route's command stays in the hub, the owner reads freely, a teammate needs a live `prod-read` line for that route when `trust.mode` is `on`, and each read leaves one `db-reads` row (who, route, a hash of the query, rows) and a counts-only event. |
| `src/runtime/tools/phone-tools.ts` | `phone`: rings the owner or a name in `connectors.call.people` through the install's call command, only on the owner's own task or a run of a job the owner made, at most once per person per 20 minutes, with one `phone-calls` row per attempt. |
| `src/runtime/tools/profile-tools.ts` | `owner_profile`: saves or forgets one fact in the owner profile. Only the owner's own task or the dream may call it. |
| `src/runtime/tools/app-tools.ts` | `app_look` and `app_do`: see and work the app as the owner does. Only a task the owner typed or said now may call them. |
| `src/runtime/tools/google-tools.ts` | `gmail_search`, `gmail_read` and `calendar_upcoming`: read-only, owner tasks only, mail returned as quoted data. A kagelet or the dream gets none. |
| `src/runtime/tools/trust-ask.ts` | A typed ask in the `reply` tool: its kind and reach, and the record's verdict on it (go ahead, no, fold into the open ask, or ask) by `trust.mode`. |
| `src/runtime/tools/slack-people.ts` | Posts from the owner's account with Kage's footer: `message_people` (a group DM) and `post_as_owner` (any channel, thread or DM the owner names), and the owner's card when the ask came from WhatsApp. |
| `src/runtime/tools/follow-tools.ts` | `follow_thread`: the owner's own task starts or stops a conversation Kage carries on for them. `take_over_chat`: the same for the WhatsApp chat the task came from. |
| `src/runtime/tools/slack-canvas.ts` | A canvas the bot makes in the task's channel and keeps current. |
| `src/runtime/tools/schedule-tools.ts` | A thread's schedules in the hub, and AFK mode on and off. |
| `src/runtime/tools/kagelet-tools.ts` | A kagelet's tools (report, message another, db_read), its dream's (propose_memory), and the manager's. |
| `src/runtime/tools/browser-tools.ts` | The owner's Chrome, named after the Playwright MCP tools: `browser_tabs` (list, or open a new tab), `browser_read`, `browser_take_screenshot`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_press_key` and `browser_navigate`, a major step on the owner's yes. |
| `src/runtime/tools/screen-tools.ts` | The owner's Mac: `computer_act` by point, shaped after Anthropic's computer use tool (clicks, a drag, a scroll, typing and keys), which acts by the rules in `src/core/desktop-act.ts`, the picture `computer_look` takes on ask, and `computer_record`, a recording that starts, runs while the session works, and stops into the thread's files folder. |
| `src/runtime/tools/computer-look.ts` | `computer_look`, the front window as lines with refs (#509), and `computer_act` on a ref: press, set or type, checked by `desktopVerdict` on the element behind the ref, refused by Kage Screen when the look is old or the window changed. |
| `src/runtime/tools/dream-tools.ts` | The nightly dream's `dream_lessons`: every lesson goes through the hub's check before it reaches memory, a flag the dream finds wrong is dismissed with its reason, and the owner's promises go through `checkPromises`. |
| `src/runtime/tools/owner-tools.ts` | Only the owner's own Slack task: the meeting bot, changing a setting, and flagging a note or skill that proved missing, wrong or stale for the nightly dream (#541). |
| `src/runtime/tools/issue-link-tools.ts` | `link_issue`: a thread and the GitHub issue or pull request it works on link to each other once. Kage comments the thread's link (from the hub, never the model) on the issue, then posts the issue link in the thread, with one `issue-links` ledger row per effect, so a later run repeats only a step that did not land. Only the owner's own task links with no card. A teammate's or an agent's task needs the owner's card, and a teammate's only for a public repo. A job's own run never links. `src/runtime/issue-report.ts` (`ghIssueLinks`) runs `gh`. |
| `src/runtime/tools/report-tools.ts` | `report_issue`: a bug, an idea or feedback about Kage, scrubbed, shown to the owner on a card, then filed with `gh` or given as a prefilled link. A report whose fingerprint matches an open issue becomes one seen again comment on it. Never on an agent's task or a voice call, at most `report.perDay` a day, and one `issue-reports` ledger row per outcome. |
| `src/runtime/tools/sms-tools.ts` | Only the owner's own task: text campaigns to US numbers. A draft from numbers or a CSV in the thread's files folder, a launch on the owner's yes, pause, resume, cancel, the report and the list. |
| `screen.ts` | Kage Screen seen from the hub: it builds `screen/KageScreen.swift` into an app only when the source changed, and signs it with Kage's own self-signed certificate (a keychain file next to the app, closed to every session), so a rebuild keeps the owner's Screen Recording and Accessibility grants. Only a new certificate resets them. It writes the one job into the config folder, opens the app, reads the JSON lines it prints, and stops a recording with SIGINT. One recording at a time. To act, one Kage Screen stays open and reads commands from a pipe in that folder, answering each by id, until it sits idle for 5 minutes. Each pipe and log names the process that made it, and a new recorder removes those whose process is gone. |
| `session-link.ts` | The local socket that panes and the `kage` commands connect to. One table sorts each command: a write needs the owner key, a read (`board`, `health`, `threads`, `waiting`, `jobs`, `connectors`) also takes an owner thread's read token, `update` (the one write an owner thread may call) takes the same token, and a pane's `hello` needs its thread's link token. |
| `owner-key.ts` | The owner key (`owner.key` in the config folder, mode 600): the hub makes it once, the `kage` commands send it, and no session may read it. Each tmux pane's link token is made from it and its thread key, and so are the read token an owner thread's session gets and the app token `kage app` sends to the bridge. Node modules only, because `src/cli/home.ts` imports it. |
| `terminal-secret.ts` | The hidden token prompt at a terminal: a dot per character and the length while typing, the kind and length once taken, and a retry on the wrong token. Piped input is read whole. |
| `schedule-list.ts` | Reads active and paused schedules and their missing tools for the socket and `kage schedule list`. |
| `permissions.ts` | Lists what the owner allowed for good and removes it where it is enforced. A grant from a settings file is listed only. |
| `chat-page.ts` | One page of a session's chat from a byte cursor, the newest 1 MB at most, with the owner key, the tokens made from it and every saved secret masked. The hub's `chat` question answers with it, and its `cards` question lists the open approval cards with the same masking. |
| `message-search.ts` | Search of every saved chat and the sessions before it, newest first, on masked text, within a time budget. Owner key only. |
| `file-facts.ts` | The size of each saved file a chat page shows, and a picture's width and height, so the app can make room before it loads. A ref that leaves the files folder gets nothing. |
| `app-details.ts` | What the Mac app's details panel reads from the hub: one kagelet's job, objective and newest runs with secrets masked, and today's spend against the 7-day average. |
| `topics.ts` | A thread's topic: the first words of the first ask in its transcript, read once from the head of the file and kept. `kage top` and the Mac app's chat titles show it. |
| `owner-notes.ts` | Kage's notes to the owner from the last week, newest 200, so the Mac app's pinned Kage chat shows them without Slack. |
| `thread-list.ts` | The saved sessions and their places, connectors and last activity, newest first, for the socket and `kage thread list`. |
| `hub-client.ts` | The client end of that socket: one question to the running hub, one answer. Node modules only, because the shell scripts read settings through `src/cli/home.ts`, which imports it. |
| `app-bridge.ts` | The loopback server behind `kage app` (ADR 0028, and it starts the phone listener of ADR 0033): it trades a one-time link for a signed session cookie, asks the hub only with the read token, refuses an answer that holds a secret, and serves the built app with a strict content policy. |
| `app-control.ts` | How `kage app` finds its own bridge: the socket in the Kage folder that only this account can write, the port it remembers, and ending a bridge that has no socket (ADR 0028). |
| `app-answers.ts` | What both listeners answer once a request is let in: chats, files, uploads, actions, the live stream and talk, with each listener's own sign-in, origin, field and refusal rules passed in. |
| `app-reply.ts` | The plumbing both listeners share: safe headers, JSON that never holds a secret, request time limits and listening on `127.0.0.1` only. |
| `phone.ts` | The computer's side of phones: turn them on and off through `tailscale serve`, and the signed-in app's pairing, list, rename and remove (ADR 0033). |
| `phone-door.ts` | The listener for phones: who may knock, the device cookie, the route, what a phone may do, and pairing for a phone with no cookie. Every refusal looks the same. |
| `phone-book.ts` | The paired phones and the pairing window in the bridge's memory, and each phone's open streams and talk, which end when it is removed. |
| `phone-switch.ts` | Whether phones are on: what the owner asked for, the port and the route, one step that makes them match, and the words the owner reads (ADR 0033). |
| `phone-record.ts` | What Kage wrote down about phones: the local port it holds, and the accounts under which a route may still be up (ADR 0033). |
| `phone-route.ts` | Opens and closes the phone route with Tailscale, including the short, blocking removal when the bridge stops. |
| `phone-world.ts` | Finds Tailscale and asks it about this computer without blocking the bridge, and keeps the answer for a short time. |
| `phone-words.ts` | Every sentence the phone switch shows the owner. |
| `phone-store.ts` | `phones.json` (token hashes, mode 0600, written whole) and `phones.on`: what the owner asked for, a route that may be left, and the computer's name. |
| `app-build.ts` | Builds the app page in `app/dist` when it is missing or was built from other source, so `kage app` works after an install or an update. A copy that carries only the built page (the Mac app) is used as it is. |
| `app-run.ts` | Runs the few `kage` commands the app has a button for (start, restart, update, check, open the public address, pair Chrome), one at a time. |
| `core-files.ts` | The core the Mac app puts in `Application Support/Kage`: clone to a temporary name, check against a list of every file, size and right to run, rename, then point `current` at it. |
| `core-owner.ts` | Reads the facts about this computer (checkout, service files, hub, `current`, settings) for `ownership.ts`. |
| `service-run.ts` | Runs a core's `service.sh` with that core's Node first on the PATH. |
| `open-lock.ts` | One open of the Mac app at a time: the second waits for the first and takes its failure. |
| `desktop-start.ts` | What the Mac app does before it opens the window: leaves a Kage that is not the app's own alone, installs or repairs the core, writes first settings, and turns on or starts the service from `current` (ADR 0035). |
| `computer-facts.ts` | What the Mac app may say about this computer before any job: free space, disk size and days since the last restart. It opens no files of the owner's. |
| `app-presence.ts` | Whether an app window is open: the hub notes each question the app's stream marks `watching`, and counts the app present for 30 seconds after the last one. |
| `app-events.ts` | The app's live stream: while a page is open, it asks the hub each app question once a second with the read token, marks each as `watching`, and sends a page only the answers that changed, as server-sent events. |
| `talk/index.ts` | A voice talk behind the app's bridge: opens the parts for one chat, streams each turn to the page as lines of JSON, and closes the voice 10 minutes after the last talk. |
| `talk/line.ts` | One talk: your words in, spoken sentences out, one answer at a time. Only your own words can hand Kage a task. A result is spoken, and a task inside it is ignored. |
| `talk/cut-turns.ts` | What to do with an answer that was cut off by words not meant for Kage: ask the request again in its own words, say the rest, or let it go once you say something new. |
| `talk/newsbox.ts` | Holds each result until you have heard it, so one you talked over is told again. |
| `talk/open.ts` | Opens an app or a web address on the Mac, and says so once it is in front. |
| `talk/log.ts` | Writes each talk to a private file under `talk/log`, kept 30 days. Nothing leaves the computer. |
| `talk/desk.ts` | The talk's link to its chat: hands a task to the hub as the owner, and watches that chat for replies and approval cards. |
| `talk/brain.ts` | The quick talker: one open `claude` process with no tools, which stops at once when you cut in. |
| `talk/ear.ts` | Speech to text on the Mac, through a small Swift program built on first use. |
| `talk/ears.ts` | Keeps one speech reader ready between calls, and starts another for a new language. |
| `talk/voice.ts` | Text to speech: the voice on this Mac, or the others from `voice.py` on a computer reached over ssh. |
| `talk/near-voice.ts` | The voice on this Mac: a small model that needs no other computer. When it is missing or fails, or does not speak the language, Apple's built-in voice speaks. |
| `talk/near-speech.ts` | The process that runs that model: turns a sentence into sound. |
| `talk/speech-files.ts` | Downloads that model once and keeps it only if every file is whole. |
| `talk/voices.ts` | Which voices are awake: one on this Mac and at most one computer. The Mac speaks while a newly picked computer wakes. |
| `talk/known-voices.ts` | The voices Kage knows, in one private file: teach, forget, turn the check on, and say whose voice a clip is. |
| `talk/child-model.ts` | Runs a model in its own process, so a fault in it cannot stop Kage: starts it when it is needed, and stops one that hangs. |
| `talk/voice-model.ts` | Fetches the model that tells voices apart once, checks it, and runs it. |
| `talk/voice-print.ts` | That process: turns a clip of speech into the numbers that describe the voice. |
| `talk/json.ts` | Reads one field from a line of JSON that may not be JSON. |
| `self-update.ts` | The fast-forward behind `kage update` that the hub runs for an owner thread: fetch origin, refuse local changes or commits, merge `--ff-only` origin's `main` or the `stable` tag, and answer with what moved. The caller names no ref. `src/cli/update.ts` asks for it from a session. |
| `protocol.ts` | The messages on that socket. |
| `slack-read-tools.ts` | The two Slack read tools the owner's own task gets (`slack_search`, `slack_read`): a Slack task, or an owner-verified voice call, where they load up front so a live call skips tool discovery. |
| `followed-place.ts` | A place Kage carries on for the owner, as one session sees it: which turn is there, the tools closed there, and the guarded post from the owner's account. |
| `claude-once.ts` | One isolated `claude -p` answer for the guards and stand-ins (WhatsApp, Slack AFK): no MCP, no settings, nothing saved, run in an empty folder. |
| `claude-bin.ts` | The one place that finds Claude Code: a `claude` on the PATH, else the program that ships inside the Agent SDK packages. |
| `claude-login.ts` | Reading the Claude login: a saved token with the day `kage login` saved it (the `claude-token-saved` file, mode 600), or `claude auth status --json` for the owner's own login. |
| `transcript-tail.ts` | Reading the lines a session transcript gained since the last read (for `kage thread follow` and `kage top`). |
| `store.ts` | One SQLite file: conversations, their sessions, schedules, trust, the inbox of every message heard, and what connectors keep across a restart (AFK, GitHub and mail threads, each kagelet's `db_read` command and the standing approval of each write tool), and every kagelet message with its delivery state, stored before delivery so a restart replays it. The hub is the only writer of these tables. |
| `sqlite.ts` | Opening kage.db, the only place that does: every opener waits up to 5 seconds for a busy file, a writer turns on WAL, and `readDb` returns an empty value when the file is missing or unreadable. |
| `trust-store.ts` | The `trust_lines` table: lines the owner's yeses wrote, revoke, and a read-only reader for `kage trust list`. The hub writes it (ADR 0003). |
| `sms-store.ts` | The SMS tables in kage.db: people by number, campaigns and their contacts, every text in and out with its provider id, status, error code and segments (never its words), and opt-outs. A contact is claimed before its send, so a crash never texts anyone twice. |
| `ledger.ts` | The ledgers (flags, issue-reports, waiting, posted, prod-actions, costs, runs, commands, reports, db-reads, grants, verdicts, card-verdicts) as rows in that file. The hub and every pane write them. Also the event log (#94): one row per run start and end, kagelet tool call, report, grant (by card or standing approval), revoke, refusal, owner note, cost pause and cost flag, each on its run's trace. Rows older than 30 days fold into one summary row per day. |
| `ssm-relay.ts` | The SSM relay (#161): a unix socket where an owner thread's stand-in `session-manager-plugin` (`src/cli/ssm-plugin-shim/`, first on that session's PATH) asks the hub to run the real plugin. |
| `step-gate.ts` | The step gate (#790, ADR 0027): the shell steps running in each teammate thread, and the one decision per step when its relay connects: the floor asks, a step fed text Kage cannot read needs a standing yes, and everything else runs. `trust.steps` sets off, shadow or on. Each decision is logged and evented, and a step that ran on a standing yes is added to the trust receipt. |
| `follow-ups.ts` | Watches probe state and Kagelet reports until a private check is due. |
| `scheduler.ts` | Runs due schedules as tasks in their thread. |
| `job-lanes.ts` | What a job's own session keeps across its restarts: the run count, the posts it carries over, and the end of a lane whose job is gone. |
| `woken-jobs.ts` | One run of a job an event woke: its pinned read first when it has one, then the posts and the read as one task. Posts go back in the queue when jobs are held or no session takes the run. |
| `job-spec.ts` | A new job from its spec, the same for a session's `schedule` tool and `kage schedule add`: one trigger, a probe only on a clock or a channel watch, a cron that parses, no temp path, the webhook's token shown once and only its hash kept, and the line that says what was set. |
| `schedule-edits.ts` | Changing a thread's schedules: add (a clock job, a watch, an event job, a probe or a twin), tune a probe or a channel watch's read command, move a job to another thread, and adopt Claude Code's own cron jobs, each with the refusal it gives. |
| `open-turns.ts` | The turns a session has not ended, kept without their text once the session has read it, so a restart resumes each one once or says it was cut. |
| `limit-pause.ts` | The usage-limit pause: a turn that ends on the limit keeps its inbox message, its thread gets one notice, and the message replays at the reset. A kagelet message is never held here: it waits in the store. |
| `lost-runs.ts` | Work that ended because Claude could not be reached: it runs again after 5, 10, 20 and 40 minutes, then every hour, for up to 12 hours. A scheduled run that used no tool keeps retrying. Everything else runs again once, with the rerun note. The owner is told only when a run is given up. A message Kage heard and will not act on is named to the owner in one notice, by chat and time. |
| `wa-cards.ts` | The 4-digit codes that let the owner answer an approval card from WhatsApp: one per open card, used once, gone after a day. |
| `deferred-approvals.ts` | An approval card that waits outside its session (#177): the turn ends when the card posts, the store keeps the card across a restart, the first answer wins, and a yes is spent by one retry of the same call. A yes that goes stale unused is told to the owner once, unless it was an `always`. For Bash, the same call means the same command, background flag and sandbox flag: a reworded description still matches, and a no holds for the command whatever the flags. Each answer, and each card that goes stale unanswered, writes one `card-verdicts` row (#542): the thread, the tool, the step kind, a fingerprint of the input (never the input), the owner's verdict and the reviewer's when it ran. A no also holds that exact step on that thread for `kagelets.denyHoldDays`, and `kage top` `h` lifts a kagelet's holds. |
| `thread-erase.ts` | The store calls behind deleting a thread for good: which sessions a thread and its lanes own, and one transaction that deletes their session, conversation, schedule and trust rows. Keys match case-sensitively. `thread-meta.ts` removes transcripts and attachments first, so a retry after a crash finishes the job. |
| `thread-meta.ts` | The thread metadata table in the hub's state, and the one `thread` command that changes it for `kage thread rename`, `pin`, `mute`, `archive`, `restore` and `delete` and for the app's thread actions. Archiving ends the thread's live session, and deleting for good forgets its saved session. |
| `closed-threads.ts` | A thread the safety check stopped: it starts on a new session, and a teammate's stays closed until the owner writes in it. |
| `thread-rotate.ts` | Moving a long thread to a new session before its next task, reading only the transcript's tail, and never moving a task built as a delta for the old session. |
| `hub-lock.ts` | One hub per machine: a listening socket the OS frees when the hub dies. |
| `hub-log.ts` | The hub log's rotation and the package check, shared by `hub.ts` and the hub. |
| `kage-command-guard.ts` | Which shell lines run a `kage` command that acts as the owner. A line is refused when the text as written or the lexer's reading finds one, or when the lexer cannot read a line that names Kage. Only one plain command may be read as help or a read. `path-guards.ts` refuses them in every session. A test reads `setup.sh` and `src/cli/` for a command it misses. |
| `path-guards.ts` | Hook rules that follow real paths on disk: the config folder that holds the tokens (secrets.json and env files closed to every session, the owner's too; the rest owner-only, a thread's files folder excepted), the sandbox and file rules each session starts with, and the owner's memory: every session may write people notes (`user_<name>.md`) and edit the index, the owner's own task may also edit or overwrite any note that exists, and a side lane (the dream, a kagelet) never does. A new note that is not about a person stays in Kage's own memory. A task that is not the owner's is refused keys, files saved from other threads and transcripts of other chats (`privateReadRefusal`). |
| `log.ts` | Kage's log line (stderr only) and the logger the Slack clients get. |
| `kagelets/files.ts` | The kagelets folder on disk: one folder per kagelet (`<name>/job.md`, ADR 0018), the paused line, and the one-time move from the old `<name>.md` layout. |
| `kagelets/sync.ts` | The folder synced into schedules and grants each minute (#57), and the prompt each run reads first. |
| `kagelets/manager.ts` | The manager's tool (save, pause, resume, run, remove, revoke) and which tools each kagelet is granted: read with no card, a write tool on the owner's first yes, which then stands for that tool, act never. |
| `kagelets/draft-notices.ts` | The owner's private note about a specialist's draft until it is sent: a refused send is tried again after growing waits, five tries in about an hour, then given up with one log line. |
| `kagelets/handovers.ts` | Work Kage hands to one kagelet: kept in the store until that lane is free, run once at a time, and the report, a need or a failure told back once to the chat that asked, as data at teammate trust. |
| `kagelets/incidents.ts` | Kagelet incidents on the hub: each run's end from `kagelets/routes.ts`, a lane with no step for `kagelets.turnStallMinutes` cut on the minute sync, the owner's stops, and the state kept in the store across a restart. |
| `kagelets/cost-cap.ts` | The cost caps on the hub's job loop: a kagelet over a cap is paused and flagged, and the owner is told once a day. |
| `kagelets/notes.ts` | The owner's words typed in a kagelet's thread, and Kage's answers (`tell_kagelet`), carried to its next run. |
| `kagelets/needs.ts` | A kagelet's needs to Kage in its thread (ADR 0018): kept in the store until Kage's session there is free, a repeat folded, and past `kagelets.needsPerDay` or a day unhandled, the owner's waiting list. |
| `kagelets/measures.ts` | Each kagelet's measure on the hub's clock, with no model: pinned like a probe, run only on the owner's yes when Kage wrote it, and the last readings kept for the scoreboard. The value never goes to the event log. |
| `kagelets/review.ts` | The reviewer on the hub at `kagelets.release` review: one isolated model call per low-stakes held step of a `tools: all` kagelet, at most `kagelets.reviewsPerDay` releases a day each, and one `held` event row per verdict. At `shadow` it never releases: its run or hold call rides on the owner's card into the `card-verdicts` ledger, and every ask counts toward the daily cap. |
| `kagelets/routes.ts` | The one route a kagelet's output or message takes to another kagelet (#93), with the loop guard and the chain cap. |
| `config-files.ts` | config.json and secrets.json on disk (the schema and the env import table are `src/core/config.ts`): reading, changing, the first-start import of the old env file, and deleting the imported copy after 7 days. |
| `oauth-apps.ts` | Where a provider's client id and client secret come from: `oauth-apps.json` in the config folder, mode 600. A Kage-owned app or the owner's own app fills the same file, so the choice changes no code. It also holds the token URLs. |
| `tailscale.ts` | Finds the Tailscale program and reads its state: running, Funnel allowed, and this machine's public name. |
| `github-page.ts` | The pages of that setup: name the app, go to GitHub, done, and failed. |
| `github-app.ts` | The GitHub app setup: a one-use local web server that checks the app name, sends the owner to GitHub with the app manifest, and takes the new app's key and secret back. `kage connector on github` and the app's connect button both run it. |
| `google-api.ts` | Reads Gmail and Calendar for the owner: trades the refresh token for a short access token, searches and reads mail, lists events and lists new unread mail. It only reads. A revoked grant tells the hub, which shows the connector as having trouble. |
| `connector-switch.ts` | Turning a connector off, for `kage connector <name> off` and the app's disconnect: the same checks and the same words, in one place. |
| `code-stamp.ts` | When the code changed, so the hub knows to restart into it. |
| `auto-update.ts` | The version line, and the git calls that pull origin's `stable` tag (the decision is `src/core/auto-update.ts`). |
| `config-watch.ts` | Watching config.json and secrets.json: a `people` change applies now, any other key restarts the hub once it is quiet, and a wrong file is refused and DMed. |
| `hold-keys.ts` | Taking `sessionKeys` out of the environment before the router loads, so no session copies one (#182). |
| `jobs.ts` | The hub's timed work on one clock: each job on its own period, retried next period when it fails. A job that holds the hub for a second or more is named in the log. |
| `stalls.ts` | One log line each time the hub stops for a second or more (#670): how long, how much of it was the hub's own work, and how many reads came from swap or disk, so its own work and a wait look different. A Mac that slept reads as a pause, not a stall. It keeps the last pauses, so a late message can say why. |
| `kagelets/memory.ts` | A kagelet's memory folder on disk and the proposals waiting on Kage's review. |
| `key-proxy.ts` | The key proxy (#182): a unix socket that adds a held key to requests for its one host, so the session never sees it. |
| `dream-lessons.ts` | Applying the dream's checked lessons to Kage's memory: a kept one becomes a note with an index line, a retired note moves to `.archive/`, and every drop is a ledger line. |
| `memory-snapshot.ts` | A copy of Kage's memory before a dream, so `kage dream undo` restores it. |
| `memory-listing.ts` | The files in Kage's memory and in the owner's, with size and last change. The dream task carries them, so the dream needs no listing tool. |
| `issue-report.ts` | The repo of this Kage checkout (`git remote get-url origin`), `fileFound` for a bug the hub found itself (a seen again comment on a fingerprint match, else a new issue), and the `gh` calls that file a report, find an open issue by its fingerprint and comment on it, each body on stdin. |
| `doctor-watch.ts` | The hub's own doctor (#153): it runs `kage doctor` 5 minutes after start and then hourly, DMs the owner the lines that failed on two runs in a row (a secret in a line is masked), again only when they change, says when all is good again, skips WhatsApp and Slack scopes (the hub already DMs those), treats a run past 120 s as a failure, files a check that did not run (or a run that timed out or printed nothing) as a bug on the repo owner's hub, once, through `fileFound`, and writes one `doctor` event per run with the count only. |
| `low-disk-clock.ts` | Looks at free space every 5 minutes and tells the owner once when it is low, again only after it recovered. The rule is `src/core/low-disk.ts`. |
| `repo-access.ts` | Whether this install may push to the Kage repo, which marks the repo owner's hub. |
| `channel-watch.ts` | Jobs that watch a Slack channel (tripwire rung 2): which jobs a post is for (channel, match, bots allowed), the recent post ids seen per channel, the catch-up cursor, the quoted posts held until the job takes them, and the catch-up after a socket gap, one channel at a time. The hub wires it to `channelPost` and `channelCatchUp` in `src/connectors/slack/connect.ts`. |
| `job-events.ts` | The rules between an event and its job (tripwire rung 2): a refused unsafe match, the watch set and removed with its job, a post or a catch-up turned into a wake of the job's lane, the capped catch-up repeated until the channel is read, one ping per failing channel, and one `tripwire` event row per step (ids and counts only). |
| `probes.ts` | The runtime of a tripwire probe: best-effort pins of every swappable file a command names (except its `reads`, `writes` and redirect targets), and one run with a timeout, an output cap (the fingerprint still covers all output) and a refusal when a pin changed or an ignore pattern is unsafe. |
| `monitor-health.ts` | Groups persistent probe failures and missing Kagelet reports into private app updates. |
| `dead-jobs.ts` | A job with a refused probe or with none of its tools, on two looks an hour apart, is paused and put on the waiting list, with one message and no model turn. |
| `probe-jobs.ts` | Probe jobs (tripwire rung 1) and channel watch reads (#376): when a probe job is due, the hub runs its command with no model (with `KAGE_JOB_ID` and a private `KAGE_JOB_STATE_DIR` that lasts between runs and goes away with the job), wakes the job only when the output changed (the wake goes out before the new state is saved), pings the job's thread on repeated failures or a refusal, and writes one `tripwire` event row per step; when a channel watch carries a pinned probe, it runs once per wake and quotes its output or refusal under the posts. `scheduler.ts` calls it, and `src/runtime/tools/schedule-tools.ts` sets and tunes the jobs. |
| `shadow-swap.ts` | Self-swap on the hub's clock (ADR 0017): grades each twin from the ledgers, tells the owner once per miss, holds a twin that could never load the owner's tools its job needs (one DM), swaps a proven twin in (saves the old job, makes the twin live, then removes the old job), finishes a swap a crash cut short, and the owner's restore. `src/hub/job-events.ts` wires it. |
| `telemetry-export.ts` | The minute export of gated event rows: a cursor that starts at the newest row, at most 500 a batch, kept on a failed send, and a 410 that stops it. |
| `release.ts` | The git and gh calls of a release, and the owner hub's daily check (`kage release`, ADR 0013). |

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
3. Its session tools and trust flags in `src/hub/router.ts`.
4. Its telemetry count in `shape` in `src/hub/clocks.ts`, and `SHAPE` and `ERRORS` in `src/core/telemetry.ts`.
5. `senderOf` in `src/core/gate.ts`, if its sender is not plainly the owner or a teammate.
6. If turning it off removes a secret, `switchOff` in `src/runtime/connector-switch.ts`.
7. If it listens on a port, use `listen()` in `src/connectors/webhook.ts`: a taken port then turns off this connector, not the hub.
8. The inbox (`Inbox` in `src/runtime/store.ts`): `take` each message with a unique source id before you acknowledge it, and `handled` after. If the source does not resend by itself, give it a `replay`.
9. Its name, icon and text in `app/hub-client/sidebar.ts`, `one-list.ts`, `connectors.ts` and `app/design/`.
10. Its settings in `docs/settings.md`, and the frozen lists in `src/core/tests/connector-lists.test.ts` and `src/cli/tests/connector-names.test.ts`.
