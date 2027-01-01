# Files in src/hub/

The hub: the long-running process that owns Slack, the dispatcher and the store. Search this page for a word from your task, and read only the rows you need.

| File | Holds |
|---|---|
| `router.ts` | The hub, loaded by `hub.ts`: wires connectors, the dispatcher, the runner and the store. Its header names the few rules still in it. |
| `config.ts` | Reads the settings files and makes the Slack clients. Only `src/hub/router.ts`, `plugin/server.ts` and `src/cli/` import it; everything else logs through `src/runtime/log.ts`. |
| `slack-side.ts` | Picks the Slack side once at start: the live connector, or the one from `src/connectors/slack/absent.ts` when Slack is not set up or refuses its tokens. It moves the main chat to the real DM when Slack is added (ADR 0034). |
| `secret-retry.ts` | Runs a failed Slack secret command again, further apart, for about a day. Kage restarts at a quiet moment once every command answers. |
| `connector-key.ts` | Saves a key pasted in the app into `secrets.json`, for the fields `src/core/connect.ts` allows. |
| `option-save.ts` | Saves one setting from the app: a config key, a pasted secret, or a token Kage makes and shows once. It takes only the keys in `src/core/app-options.ts`. |
| `app-hands.ts` | Does an app action for a session over the same socket the app uses, and keeps the orders the app window follows. |
| `agent-commands.ts` | What a coding agent on this computer may ask: start a chat under its own name, and write in a chat an agent started. |
| `app-socket.ts` | Opens the hub's socket for the app and the command line, with the actions it takes: settings, accounts, connectors, threads, cards, kagelets and the hub's own update. It also builds the store of thread names, pins and archives. |
| `app-reads.ts` | What that socket shows: thread, job and kagelet rows, chats, search, cards and notes. It masks secrets in thread, job and kagelet rows, chats, search hits, cards, notes and kagelet pages, before any cut. |
| `settle.ts` | Moves a question that waits on the owner to their Handled list: they replied in its thread, its pull request ended, or Kage found it done elsewhere. Only a merged pull request recorded on the question closes it for sure, and the owner can take any of them back. |
| `card-marks.ts` | Changes a posted approval card to what happened to it, wherever it was answered, and what a late answer is told. |
| `waiting-upkeep.ts` | Runs `settle.ts` and `card-marks.ts` in the hub: when they look, and where their edits go. |
| `updates.ts` | The hub's own code: the version it runs, the restart into newer code or changed settings, the auto-update to origin's stable tag, and the release the owner's hub makes. |
| `calm.ts` | The gate on what reaches the owner unasked (`owner.notices`): it holds a notice for the daily roundup or only logs it, by the table in `src/core/messages.ts`, keeps what waits, and holds the full text of the last roundup. |
| `morning-edit.ts` | Has one read-only Claude call read the held news again before the daily note goes out. If it fails, the plain roundup goes out. |
| `connector-asks.ts` | One waiting request per connector only the owner can fix. It closes by itself when the connector is back. |
| `progress.ts` | The "On it" line of long work in the owner's DM, edited in place with the time and the current step. |
| `owner-digests.ts` | What the owner gets on a clock: the daily note (questions waiting a day, grants with no card) and the Monday retro. |
| `phones-up.ts` | After a start of the hub with phones on, starts the app's server when nobody opened the app, so a paired phone reaches Kage after the computer restarts. It tries 5 times, a minute apart, and leaves a server the person closes alone until the hub starts again. |
| `app-reload.ts` | On a Mac, after an update, starts the app's server again when it still runs the code from before. It never does so during a voice call, leaves a closed app closed, and stops after 5 tries. On Linux the service would end that server at its next restart, so the job does not run there. A second job, on every system, builds the app's screens again when an update changed only them. |
| `dreams.ts` | The nightly dreams: Kage's own over the day's threads, and each kagelet's over its runs. |
| `connect-oauth.ts` | The sign-in flow for Slack, GitHub and Google (#868): `start` gives the authorize link with a state and a PKCE challenge, `finish` checks the state, swaps the code for a token inside the hub, and writes it to secrets.json. The answers hold only the connector and its new state, never a token. `off` turns a connector off through `src/runtime/connector-switch.ts`. |
| `slack-app-maker.ts` | Makes the owner's own Slack app from one pasted app configuration token: one at a time, with Kage's manifest, then saves its client id, secret and app-level token to `oauth-apps.json`. The pasted token is never saved. |
| `connector-can.ts` | Which connector rows may show a button (`can`): Slack with a client, GitHub with a tunnel and a login, a Google reconnect with a client, and WhatsApp when its bridge answers and the session is not WORKING. Every other row shows only its state. |
| `connector-facts.ts` | The facts `connector-can.ts` reads: whether a client exists, whether the tunnel and a GitHub login are present, and what the WhatsApp bridge says. It refreshes them in the background every 30 seconds, so the connectors question never waits. |
| `whatsapp-link.ts` | `whatsapp-link` from the app: starts or restarts the WhatsApp bridge session when needed and returns its status, and the QR as a picture while the session waits for a scan. |
| `connect-github.ts` | `connect github` from the app: starts the GitHub app setup page and returns its address. With no public address or no GitHub account name it returns the steps instead. It saves the app's key and secret when GitHub hands them over. |
| `connectors.ts` | The connectors the hub starts beside Slack (GitHub, meetings and the meeting bot, email, voice, Siri, WhatsApp, SMS), and one function per connector for how a reply reaches it, how a stored message replays, how it names a task's place and what it does when a task ends. |
| `job-events.ts` | Jobs that an event wakes: it builds the channel watches and the job webhook server (`src/connectors/job-hooks.ts`) from the `tripwires.*` settings, rebuilds every watch from the stored triggers at start, and gives the router one place for `schedule`, `unschedule`, the Slack hooks and the webhook replay. |
| `kagelets.ts` | Kagelets in the hub: the minute sync of their files into schedules and grants, the cost flags and caps, their memory, the manager's side, the owner's notes to one, and the chains between them. |
| `telemetry.ts` | Telemetry in the hub (ADR 0019): the install id, the minute export job, Claude Code's telemetry env for every session, and the crash code written before exit. |
| `relay-rules.ts` | Which turns reach servers through the SSM relay: an owner's Slack thread, a cleared teammate step, or an app chat while everything in the turn came from the computer. |
| `owner-commands.ts` | What the owner asks from their terminal or DM: the status line, `kage thread send`, `kage relay`, and `say` (an app on this Mac posts as the owner). |
| `permissions.ts` | Gives the list of standing permissions what the settings file and the Claude Code settings files of this hub grant. |
| `app-settings.ts` | The app's Settings page behind the hub socket: it reads the owner's name, phone, home, Kage's name, notifications, Away state and whether Claude Code is signed in, and saves them in one call. Profile facts apply at once. Config keys are saved and listed as waiting until Kage is quiet. |
| `paused-job-asks.ts` | The waiting item of a job the hub paused because it cannot run: added once, closed on resume. |
| `owner-jobs.ts` | Jobs from the owner's terminal (`kage schedule add`, `rm`, `pause`, `resume`, `tune`), checked where they enter the socket: the same job the `schedule` tool makes, through the same hub calls. A paused job waits in the store with its state until resume. `pause-all` marks what it paused, so `resume-all` brings back only those. |
| `job-budget.ts` | The daily job budget (`jobs.dailyUsd`): the day's job-lane spend from the costs ledger, read at most once a minute, the scheduler's hold at the budget, and the one DM a day that says so. |
| `read-routes.ts` | The named read routes in `dbRead.routes`, handed to a Slack session or a Mac chat only, so `db_read` reads a database through the hub. Also whether a session gets the fast web search: `fastSearch` is on, and the session is not a call. |
| `inbox.ts` | `send N` and `skip N` on the list the last daily note showed: posts the draft as Kage in its Slack thread, or drops the item. |
| `trust.ts` | The trust record in the hub: learns a line from the owner's typed answer to the one open typed ask in a thread, answers `kage trust revoke`. |
| `app-keep.ts` | Cards and notes kept for the Mac app when the owner picked `app`: each goes to the Slack DM once if it waits 5 minutes unanswered, or when the app closes or the owner goes away, and the kept list survives a restart. |
| `whatsapp-cards.ts` | An approval card sent to the owner on WhatsApp when they picked that channel, with a four-digit code, and their `yes` or `no` reply answering that card once. |
| `phone-owner.ts` | Calling the owner: runs `connectors.call.command` with a one-time voice code and the reason, and says why when it cannot. |
| `owner-profile.ts` | The owner profile in the hub: loads and saves it, prefills it at start from this Mac, the Slack profile and the linked WhatsApp number, learns working hours from the owner's replies, and parks non-incident owner lines until those hours. |
| `clocks.ts` | Every repeating job of the hub in one list, in the order they run: its name, its period and what it calls. `src/hub/router.ts` hands the list to `runJobs`. |
| `thread-control.ts` | What happens to a thread: a task goes in, who may stop it, what a stop lets go, a delivery that fails or a run given up on, a closed thread, and the trust a task leaves behind. |
| `owner-channel.ts` | How the hub tells its owner something: the app's kept notes, calm mode, the cards a restart restores, the WhatsApp copy and the channel each setting picks. |
| `google-start.ts` | Builds the Google reader, the watch job and the saved trouble reason the connector list shows. Tells the owner once when Google takes the access back. |
| `gmail-watch.ts` | The Gmail watch (`connectors.google.watch`): every 10 minutes inside the owner's working hours it reads new unread inbox mail, asks a small model which mail needs the owner, and posts a note for each. A saved cursor stops a restart from posting twice. |
| `self-check.ts` | The hourly doctor run (`src/runtime/doctor-watch.ts`) wired to the owner DM, the event ledger and, on a hub whose gh login can push to the Kage repo (checked at each filing), `fileFound` for a check that did not run, inside `report.perDay`. |
| `handoff.ts` | How a task reaches a session, live and after a restart: the usage-limit pause, the open turn and the inbox mark, and what runs again from the messages and turns the last run left. |
| `turn-ends.ts` | What a person sees when a turn ends or goes quiet: 👍 when nobody answered it, the failure or stop mark and one line when it failed or was cut, or one line while it stays open with no progress. An email or WhatsApp task that asked for an answer and ended with none is told to the owner, unless the turn told them directly. |
| `thread-notices.ts` | Posts the hub's own notices in a thread, and tells people when a hook dropped their prompt. A notice for an email, WhatsApp, GitHub or call task goes to the owner. |
| `startup.ts` | What the hub does once at start: exits when another hub already runs, sets the exit handlers, and after it connects moves an old `threads.json` into the store, names unnamed threads, adopts cron jobs exported from tmux panes, tells the owner about an update, unplaced settings or missing Slack scopes, and replays messages the last run heard but never handled, each once. |
| `browser-start.ts` | Starts the Chrome extension's connector when a browser token is set, reads `connectors.browser.block`, and makes the screen recorder on macOS. |
| `sdk-setup.ts` | Loads the Agent SDK and finds `claude`, or falls back to tmux panes, and builds the options every SDK session starts with: Kage as a plugin, its memory folder and the plugins the owner turned off. |
| `session-wiring.ts` | What a Claude session gets from the hub: the tool context and settings of an SDK session, its trust flags, the tmux pane runner, and which runner a thread uses, with the running panes a boot takes over. |
