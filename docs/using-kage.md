# Use Kage day to day

This page holds the manual setup, the commands, the kagelet rules, the security table and the fixes for common problems. [The docs site](https://aloki-alok.github.io/kage/docs/) explains how each part works.

## Before you start

| You need | Why |
|---|---|
| macOS or Linux, Node 22.18 or newer | Kage runs TypeScript directly on Node. macOS (launchd) or Linux (systemd) keeps it running. `tmux` only for tmux panes. |
| A recent [Claude Code](https://code.claude.com/docs/en/quickstart), logged in with a claude.ai account | Each thread is a normal Claude Code session with your settings, skills, tools and logins. |
| Permission to create an app in your Slack workspace, only if you want Slack | If your workspace restricts apps, an admin approves it once. |

## Set it up by hand (about 5 minutes)

1. Install it. One line: it gets Kage (with git when you have it, so Kage updates itself), puts the `kage` command on your PATH, and starts the setup.
   ```sh
   curl -fsSL https://raw.githubusercontent.com/aloki-alok/kage/main/install.sh | bash
   ```
   Run the same line again later to update. Your settings stay.
2. Pick a name when asked. `kage` is the default. Whatever you pick becomes the `@name` you tag.
3. A browser tab opens with your Slack app already filled in. Pick your workspace, then click **Next** and **Create**.
4. Under **Basic Information > App-Level Tokens**, click **Generate**, add the scope `connections:write`, and copy the token (`xapp-...`).
5. Under **Install App**, click **Install to Workspace**, allow it, and copy both tokens: User OAuth (`xoxp-...`) and Bot (`xoxb-...`).
6. Paste the three tokens into the setup script. It checks each one with Slack and saves them to `~/.config/kage/secrets.json`, readable only by you.
7. The setup starts Kage and waits for it to connect to Slack. When it says `Connected`, tag `@kage` in any thread. If it does not connect, run `kage doctor`: it names the fix.

## Use it without Slack

Kage runs with no Slack. At the Slack step of the setup, press `s`. Then run `kage app` and write in the main chat.

- Answers, approval cards, questions, automations and reminders show in the app.
- Kage cannot read or post in Slack, so the Slack tools and `kage say` are off.
- To add Slack later, run `kage app`, open Settings, then Connectors, then Slack. You paste one token and press **Allow**. `kage setup` in a terminal works too. Your main chat, open questions and jobs stay.
- If Slack refuses a token, Kage runs without Slack and shows the reason in the app and in `kage doctor`.

## Start it

```sh
kage start
```

The first start installs the Agent SDK and turns on the service: macOS or Linux keeps Kage running, brings it back within about 10 s after a crash, and starts it at login (on Linux, at boot once linger is on; `kage doctor` prints the command). Three starts in 10 minutes send you a DM. Each Slack thread gets its own Claude Code session inside it.

`kage` alone shows what Kage did since you last looked (replies, kagelet runs, lessons kept, spend), each question still waiting on you, and how many kagelets are on. `kage help` lists all of them, `kage help <command>` shows one with an example, and a mistyped command gets the closest real one.

| To | Run |
|---|---|
| Check every part | `kage doctor` prints the command that fixes each problem |
| See every session live | `kage top`, by mouse or keys. `kage status` prints one look. |
| Follow every step as it happens | `kage thread follow`, or `kage thread follow <place or key>` for exactly that thread, with `--replies` for only its replies |
| Work in a thread yourself | `kage thread attach '<link>'` with the thread's Slack link ("Copy link" on any message in it, kept in quotes), or `kage thread attach <place>`. You get it at once (a running turn stops, as with Esc), and Kage gets it back when you quit. |
| Read the hub log | `kage logs`, `kage logs 500`, or `kage logs -f` to follow it |
| See every schedule and watch | `kage schedule list`: what runs, where, when it runs next, and the last day it runs |
| Know before a job's tool is gone | Tell Kage which MCP tools a job's action needs ("this watch needs the dialer's place_call"). Every 10 minutes, with no model, Kage checks they are live and DMs you once when one is gone and once when it is back. `kage schedule list` shows such a job as `blocked: <tool>`. |
| Find out why the machine is slow | `kage mem` gives a verdict first (pressure observed, none, or not enough data), then RAM, swapping, CPU and disk, then the apps, tools and sessions using the most. `--sort cpu` ranks them by CPU, and `--limit 20` shows more. `kage mem watch` redraws it every 5 s (`--interval 2s` to change) until Ctrl-C. "Activity observed" means the group used CPU during the reading. A client connection means something is connected, not that it sent work. It works with no hub running and never stops anything. |
| See what each thread spent | `kage cost`, or `kage cost 7` for a week |
| Undo the weekly memory tidy | `kage dream undo` |
| Pick up a changed setting | `kage config reload` for who may tag Kage: no session is cut. `kage restart` for any other setting. |
| Stop one thread | `kage thread stop <place or link>`, or `@kage stop` in the thread. It ends after its turn, or at once with `--now` (`stop now` in Slack). Its schedules keep running. A teammate who did not start the thread can end their own running request with `stop now`, when that run holds nobody else's request. |
| Put a thread away | `kage thread archive <place or link>` ends its session and hides it from `kage thread list`. `kage thread restore` brings it back with its history, and `kage thread delete` forgets an archived thread for good. The main chat cannot be archived or deleted. `rename`, `pin` and `mute` set a title, a pin and a mute that the Kage app shows too. |
| Stop it | `kage stop`. New messages wait, and it stops once every running turn ends, naming each thread it waits on. `--cut-running` stops now. It stays down until `kage start`. Each thread resumes its conversation on its next tag. |
| Stop it starting by itself | `kage service off`. `kage service on` turns it back on. |
| Give sessions your shell exports | Put them in `~/.config/kage/session.env` (mode 600), then `kage restart`. Sessions see only the service's environment, not your shell's. |
| Use another supervisor (Docker, runit) | Have it run `kage run`: a non-zero exit means restart it, exit 0 means leave it down. Docker needs `--init`. |

### Let your coding agents hand work to Kage

`kage setup` finds Claude Code, Codex, Cursor, Gemini CLI and opencode on your computer and gives each one a skill for Kage. In a new session, tell your agent to ask Kage for something. It starts a chat in Kage, waits, and brings the answer back.

If you installed Kage or an agent before this, run `kage skill on`. `kage skill off` removes the skill, and a later setup leaves it off.

| | |
|---|---|
| What you see | The chat shows in the Kage app under the agent's name, such as Codex. |
| What it can do | Start chats, write in chats that an agent started, and read and search all your chats. Other `kage` commands, such as schedules and settings, run as you. |
| What waits for you | A risky command, and every message to a person from your account. You get a card in the app. |
| What it cannot do | Write in your own chats with `kage thread`, or answer a card with `kage`. |

Kage knows an agent by the variables that the agent's shell sets. This stops an honest agent from speaking as you. It does not stop a hostile program: anything that runs as you on this computer can read your files.

If Codex says that a sandbox blocks the connection, let it run the command outside the sandbox when it asks.

### Give a recurring job to a kagelet

A kagelet is one folder in `~/.config/kage/kagelets/`, named after it: `deploys/job.md` holds its job, and `deploys/memory/` what it learned. `kage kagelet add deploys` writes a starter job file, paused until you fill it in:

```markdown
---
thread: https://example.slack.com/archives/C0123ABC/p1700000000123456
schedule: 0 9 * * 1-5
tools: WebFetch, WebSearch
---
Every weekday at 9, check https://status.example.com and post a three-line summary in this thread.
```

It runs on its schedule beside the thread's own session and posts in the thread. It has only the tools in `tools`, and teammate trust. WebFetch reaches http and https only. An MCP tool you grant by its full name runs with that tool's own reach. It approves nothing: when it needs a decision or another tool, it says so in the thread, and you decide there. A new, changed or deleted file applies within a minute, and `kage schedule list` shows its runs. Kagelets need the default runtime, not tmux panes.

A kagelet can own an objective: three lines in its file, `objective:` (the outcome in plain words), `measure:` (a command that prints one line, `value: <n>`) and `target:` (`<= 2` or `>= 500`). Kage runs the measure on its own clock with no model (`kagelets.measureMinutes`, every 60 minutes by default). Every run then starts with the number, whether it meets the target, and the trend of the last few readings (`kagelets.trendRuns`). The kagelet keeps working whether the target is met or not, and ends each report with the number it saw. A measure that fails, or prints anything but one value line, shows as failed, never as a guess. A measure you write in the file needs no card. One Kage writes waits for your yes on a card, for that exact command. Both run pinned: if the script changes, the measure stops, so a kagelet with a shell cannot swap the script Kage runs. Ask Kage to save the kagelet again, and your yes on its card starts it. A new measure starts a new trend. The number never goes to the event log.

A scheduled job can own an objective the same way: ask Kage for the result the job is for, and it sets the objective, measure and target on the job. A measure from your own task needs no card. One from a teammate's task waits for your yes. A recurring job made with no objective gets a proposed goal in one line in its thread, and Kage sets it without waiting, so you only answer when the goal is wrong.

Each kagelet has its own memory folder, `~/.config/kage/kagelets/<name>/memory/`, and its approved notes ride in every run. A kagelet's memory never reads or writes Kage's or your memory. Each night, a kagelet that ran gets a dream that reads its own events and reports and proposes edits to its notes. A proposal never applies on its own: Kage reviews each one (approve, edit, or reject with a reason), and every decision is a row in the event log (`memory-decision`).

Kagelets are Kage's teammates, so Kage approves their tools for you, by tier. The tier of each tool comes from code (`src/core/access.ts`), never from the model:

| Tier | Tools | Who approves |
|---|---|---|
| read | WebSearch, WebFetch, `db_read` | Kage, at save, with no card. Your daily note lists each new grant. |
| write | Every MCP tool not in act, reading ones too (Gmail search, a Notion page read): an MCP tool's reach is its server's, whatever its name says | You, on a card, the first time a kagelet asks for that tool. Your yes stands for every later kagelet that asks for the same tool, and your daily note lists each grant it covers. |
| act | Prod, money, customers, access changes and deletes (`delete`, `refund`, `execute_sql`, `invite`, `customers` in the name), and every file, shell or agent tool on its own | Never a kagelet's. A file that names one shows as broken in `kage top`, with the reason. The kagelet says what it needs, and Kage asks you each time. |

A kagelet gets a file, shell or agent tool only with `tools: all`, on your card for that kagelet alone (it never stands for another). Its runs then always use the OS sandbox: its shell cannot read your tokens, change the settings, its own `job.md` or Kage's code, or open Kage's local sockets. On macOS, gpg and the ssh agent stay reachable, so commits sign. On Linux, every local socket is closed. Kage holds each one-way shell step (a deploy, a forced push, a DB write, a delete, a send) and sends you a card for it, with the exact command. Your yes starts a new turn in the kagelet, and its retry of that same command runs once. A retry that adds a background run or leaves the sandbox is a different step, so it asks again. Reply `always` instead, and Kage also adds an `allow:` line for that exact command to the kagelet's `job.md`, so it never asks for it again. A card nobody answers expires in a day. To let one run with no ask, add an `allow:` line to its `job.md`, one rule per line, such as `allow: git push --force origin feat/*`. A `*` stands for part of one word with no space, quote, shell syntax, colon or `..`, and never for a flag, so a rule never covers a second command or a wider target than the one it names. A rule must start with the command it releases. No rule ever covers a command as root, erasing a disk, a recursive permission change, a cron change, a write to a system folder, a shutdown or a push to a protected branch. Kage's own saves keep your lines and never add one. With `kage config set kagelets.release review`, a cheap model may also let a low-stakes held step run with no rule: a local delete, a forced push to a branch that is not protected or a git step that drops work. It holds anything shared or unsure, lets at most `kagelets.reviewsPerDay` run per kagelet a day, and every verdict is a `held` row in `kage kagelet logs <kagelet>`. Your daily note lists each step it let run the day before, by kagelet. Git works in an existing checkout, but `git init`, `git clone` and `git push -u` fail in the sandbox, so set the checkout up first. An MCP tool still needs its own grant. Any other kagelet never gets a file, shell or agent tool. Each grant and refusal is a row in the `grants` ledger and a line in the hub log, and `kage kagelet logs <kagelet>` lists its grants. To revoke a tool's standing approval, press `v` on a kagelet in the kagelets panel of `kage top` (it revokes each write tool that kagelet holds), or ask Kage to revoke it. Revoking takes that tool from every kagelet that holds it, also one you approved on its own card, and the next kagelet that asks for the tool gets a card again.

To let someone who is not on your list ask one kagelet for work, put their Slack member id on its `people:` line, such as `people: UTEST0001, UTEST0002`, or ask Kage to add them (you get a card for each new person). In that kagelet's thread, they tag Kage and the ask goes to that kagelet only: it never starts a Kage session, and it runs inside that kagelet's grant. The kagelet reads their words as data, labelled as not yours. An ask starts a run when the kagelet is idle, at most `kagelets.askRunsPerHour` an hour. Otherwise it waits as a note for its next run. A paused kagelet takes no asks. When one person is on two kagelets in a thread, the ask names the one it is for. You and your teammates still reach Kage in that thread as before.

A kagelet with `db_read` runs read-only SQL through your own read command ([the settings reference](settings.md)). Kage holds no database login: the kagelet reads through the access your install already has, never more, and a kagelet never brings a new read command. Before the command runs, Kage refuses anything but one `SELECT` or `WITH ... SELECT` statement (PostgreSQL syntax), caps the rows (200), stops it after 30 s, and logs each call (who, how many lines, how long, ok or refused, never the rows) in the `db-reads` ledger. That check is a second wall, not the only one. It reads statements, not functions, so calls such as `nextval`, `set_config` or `lo_import` pass it. Your command must still run the query in a read-only transaction with a read-only login and its own statement timeout.

A Slack session reads a database you named in `dbRead.routes` through `db_read`, with no SSM relay. You read any route. A teammate reads a route after you said yes to it for them once, when `trust.mode` is `on` ([the settings reference](settings.md)).

Kage manages its kagelets. Ask it in Slack to make, pause, resume, run or remove one, or how they are doing. It also makes one on its own for a recurring job that needs only web search and fetch, and tells you in the thread. It grants tools by the tiers above, even when you asked for the kagelet, because text in a thread can steer what Kage asks for. Each run ends with a one-line report to Kage. When a run needs something it cannot do, it posts that in its thread and Kage takes it up there. A need Kage has not handled in a day, or past `kagelets.needsPerDay`, goes on your waiting list. Your own reply in a kagelet's thread, with no tag, reaches its next run. At most 10 kagelets run. Kage tracks what each one spends and flags a day that spends over 3 times its 7-day average. Cost caps are off unless you set one: a daily cap per kagelet, a total for all of them, or both. A kagelet at a cap is paused, and a run stops at the cap even mid-turn (`kagelets.max`, `kagelets.dailyUsd` and `kagelets.totalDailyUsd` in [the settings reference](settings.md)).

Kagelets work as a team. A file that says `after: make-video` (and needs no `schedule:`) runs each time `make-video` ends a run with an output, a link or short note in its report, and takes that output as its input. A kagelet can also message another kagelet of this install with `message_kagelet`, as text. A handed-over output and a message both reach the next run as quoted data under its own job, never as instructions, so a page one kagelet fetched cannot steer the next. It can message only a kagelet whose tools are the same as its own or fewer (`all` covers the built-in tools, not an MCP tool or `db_read`), and a message never interrupts a run: it waits until the other kagelet is idle, then starts a run of its own. Kage routes each handoff itself, with no extra model turn. A chain is at most 5 steps, a cycle or a missing kagelet is refused when the file is saved, and a chain stops at 4 handoffs with no new input from you or a schedule. A step that needs something, had a call refused or filed no report stops its chain, and the stop goes on your waiting list with the chain id. The cost caps apply to each step, and `kagelets.chainUsd` caps what one chain may spend (off unless you set it). `kage top` (`l`) and `kage kagelet logs <kagelet>` show today's chains (`make-video > edit > upload`) and where each stopped. `kage kagelet logs <kagelet>` also lists its messages, each queued, delivered, read or failed (with why). A message is stored before it is delivered, and it counts as read only when the run it started ends normally. A run cut off by a restart, a stop or the usage limit leaves its message queued, so it is delivered again. A message still waiting an hour after its first run (or after it was sent, if no run took it) fails, and a usage-limit pause does not count toward that hour. A run that takes longer keeps its message. An output too long to hand on (over 4000 characters) stops its chain, and the stop goes on your waiting list. A step may hold only tools the step before it holds, so a save that breaks that is refused.

`kage kagelet list` shows each kagelet: its schedule, last and next run, what it spent today, who made it and why, and its last report. `kage kagelet stop deploys` pauses it by adding `paused: yes` to its file. `kage kagelet start deploys` runs it again. `kage kagelet run deploys` runs it now, and refuses a paused one. `kage kagelet archive deploys` pauses it and hides it from the list, and `kage kagelet restore deploys` brings it back, still paused. Use `start` rather than deleting the line by hand: it also restarts the daily cost count. A `specialists/` folder from an earlier version moves to `kagelets/` at the next start, and the old setting names still read. A kagelet kept as `<name>.md` with its memory in `memory/<name>/` moves into its own folder within a minute of the hub starting.

### Run threads as tmux panes instead

Run `kage config set harness.runtime tmux`, then `kage stop` and `kage start`, to give each thread a Claude Code pane you can watch with `tmux attach -t <name>`. On Linux, systemd stops the panes with the hub on every restart, so a pane resumes its conversation on its next tag. Panes talk to Kage through channels, a research-preview feature: on Team and Enterprise an org Owner turns Channels on under [Organization settings > Claude Code > Channels](https://claude.ai/admin-settings/claude-code). Each new pane shows a warning screen for custom channels until your org approves Kage:

1. An org Owner opens [Claude Code admin settings](https://claude.ai/admin-settings/claude-code), finds managed settings, and adds:
   ```json
   { "allowedChannelPlugins": [ { "marketplace": "kage", "plugin": "kage" } ] }
   ```
   This list replaces Anthropic's default channel list for your org, so add any official channel your team already uses (for example `{ "marketplace": "claude-plugins-official", "plugin": "telegram" }`).
2. Install Kage as a plugin, from the repo folder:
   ```sh
   claude plugin marketplace add "$PWD" && claude plugin install kage@kage
   ```
   The plugin's server starts in every Claude Code session, but only the panes Kage opens for its threads take tasks. Your other sessions stay idle.
3. Run `kage config set harness.route plugin`, then run `kage stop`, then `kage start`.

Your laptop must be on, awake and online. The hub stops a Mac from idling to sleep with `caffeinate`, but closing the lid still sleeps it unless the Mac is plugged into a display. A tag sent while it sleeps waits until the computer wakes, and Kage's reply then says that it came late and why.

## Use it

- **In any thread:** `@kage why did this fail?` Kage reads the whole thread (up to 200 messages) as context.
- **In a channel:** `@kage summarize the last discussion`. Outside a thread it sees the last 12 messages, so start a thread when you want full context.
- **In a DM with the bot:** no tag needed. Good for private questions.
- **Plain text works too:** typing `@kage` without picking it from Slack's list still counts.
- **Canvases and files:** Kage can't be tagged inside a canvas, and it sees file names, not contents. Paste a canvas link in your message and ask Kage to read it, if your session has a Slack MCP connector.

### Have Kage speak for you

Name the place and say what you want said: `@kage tell #launch the build is out` or `@kage answer the last question in <thread link> for me`. Kage posts from your account, with its footer, in any channel, thread or DM you are in. The bot does not need to be there.

- **Only you can ask for this.** A teammate, another agent, a voice call and a scheduled job are refused.
- **From WhatsApp, Kage checks first.** You get an approval card with the place and the text, and nothing goes out until you approve it. A very long text is cut on the card, and the card says so.

To have Kage go on with the conversation, say so and say what you want from it: `@kage agree a demo time with them in <thread link>, any day after Tuesday`. Kage then hears each new message there with no tag, and answers from your account.

- **It works in one thread, one DM or one group DM you are in.** Kage refuses a whole channel.
- **It ends on its own:** at the time you give, after 24 hours if you give none, after 30 messages, or when you type there yourself. Kage tells you each time.
- **People outside your team only get answers.** Their messages can never make Kage open a file, run a command or use another tool.
- **Each answer is checked before it goes out.** If it holds a secret or goes past what you asked for, Kage sends it to you and posts nothing.

### Have Kage work the app for you

Ask in any chat, or out loud on a call. Kage can do what the buttons in the Kage app do, and the app shows the change at once.

- **Questions that wait for you:** answer one, send its draft, or dismiss it.
- **Chats:** open, rename, pin, mute, mark as unread, archive, restore, delete, stop, start a new one, or send a message to one.
- **Settings:** the theme, call sounds, speaking speed, and the settings pages.
- **Jobs and connectors:** run, pause or resume a job, or disconnect a connector.

Three limits hold:

- **Only your own words count.** A teammate's message, an email, a web page or a scheduled job cannot make Kage press anything. When Kage answers or writes for you, it must quote the words you used, and the chat that gets the message sees that Kage passed it on. Text you quote, forward or paste in a code block does not count as yours. From WhatsApp, each change waits for your yes on a card, except changes to what the app shows.
- **An approval is always your own click.** Kage cannot answer an approval card or a question that grants a standing permission. Keys and sign-ins are yours to type.
- **Deleting a chat or disconnecting a connector asks you first,** on a card.

### One session per thread

Each thread gets its own Claude Code session, so a new tag never interrupts work in another thread. A follow-up in the same thread goes to the same session, with everything it already knows. Your top-level DMs with the bot share one session. Run `kage top` to see every session live.

- **Restarts keep the context.** Each thread keeps its conversation id for good. If Claude Code exits, Kage restarts, or your Mac reboots, the thread's next tag resumes the same conversation.
- **At most 4 sessions run at once.** A tag over the limit gets ⏳ and starts when a session frees up.
- **Idle sessions close after 30 minutes** with no activity, unless Claude is still working, a background agent or shell is running, or it waits on your approval. Nothing keeps running. The conversation stays on disk, and the next tag in that thread reopens it with its full history.
- **Change the model in words.** `@kage use opus at max effort` or `@kage go back to the default model`. It applies to that thread only, from the next step on, and stays until the hub restarts. You and your teammates can ask. Tmux panes don't support it.
- **Old threads clean themselves up.** Claude Code deletes transcripts after 30 days (its `cleanupPeriodDays` setting). Kage then forgets that thread, and a new tag there starts fresh.

To change the limits, run `kage config set harness.maxSessions 6` or `kage config set harness.idleMinutes 15`, then restart Kage. Every setting is in [the settings reference](settings.md).

### Schedules and watches

Ask in a thread: `@kage check the deploy every 30 minutes`, or `@kage tell me when Priya replies here`. Kage keeps the schedule itself, so it survives restarts, and a watch wakes only when someone writes in the thread. It waits until the thread has been quiet for about 4 seconds, so a few quick messages reach it together, and it never waits more than about 15 seconds. A watch ends by itself after 7 days. Every other recurring job gets an end day when Kage makes it, and Kage tells you that day. When you ask for a vague stop ("until it ships", "for a while"), Kage picks a day. Ask for no end and the job runs until you cancel it.

### What Kage does on its own

- **Every morning:** a DM with the questions that have waited on you for a day or more.
- **Every Monday:** a DM with the schedules that run often but rarely post, and the threads that cost most. It only suggests: you decide.
- **Every night:** it reads the day's threads for lessons, such as your corrections, and saves them. It also tidies its own memory (merges duplicates, archives what nobody used). `kage dream undo` puts it back.

### Other places to reach it

Slack is the main channel. Email, voice calls and tags on GitHub can reach the same Kage too. Each is off until you set it up: see [the settings reference](settings.md).

### Let people tag Kage on GitHub

```sh
kage connector on github              # makes the Kage app on GitHub: you name it, click Create, then Install
kage connector on github --org acme   # lets it work in an org too: install it there on the page it opens
kage connector off github          # turns it off; the app stays on GitHub until you delete it there
```

Kage gets its own GitHub App, with a name you pick, and people tag it like a person: `@hey-kage`. The setup page says if a name is free, another app, or someone's account (a tag would ping them). To rename it later, change the name in the app's settings on GitHub, then run `kage config set connectors.github.app.slug <new name>`. Only a tag wakes it: a review request or an assignment does not. A failed check or a requested change on your own pull request wakes it only when you turn that on (settings, "Fix your stuck pull requests"). Each tag opens one thread in your DM per issue or pull request. A tag from you runs as you, and Kage still asks before it pushes, comments or changes anything. A tag from anyone else the repo lists as owner, member or collaborator may only read and answer, and the answer comes to you. A tag from anyone else is ignored, and so is an install of the app on an account you did not allow.

GitHub must reach your machine, so it needs `kage tunnel on` and Funnel first (settings, "Reach Kage from other machines"). GitHub is optional, and nothing else in Kage needs it.

### Let it see and record your screen (macOS)

Ask Kage in your own thread for a screenshot or a screen recording, such as "record the signup flow in Chrome". It can record the whole main display or only one app's windows. It works while it records and sends you the MP4 in the thread. A recording stops when Kage is done, or after 10 minutes at most.

The first time, macOS asks you to allow **Kage**. Turn it on in System Settings > Privacy & Security > Screen & System Audio Recording, and for clicks and typing also under Accessibility, then ask again. You allow it once: an update keeps both. Only this small screen app gets that permission. Kage itself and its sessions do not. Teammates, agents, voice callers and kagelets never reach your screen. It needs macOS 15 or later and the Xcode Command Line Tools (`xcode-select --install`).

### Let a teammate tag it

```sh
kage person add priya               # a name, @handle, email, Slack member id, or a pasted mention
kage person add A0123ABC priya      # priya's own agent, by its Slack app id; it adds priya too
kage person rm priya            # her agents go with her
kage person list
```

It finds the person in your workspace and updates `~/.config/kage/config.json`. The running hub takes the change at once: no restart, and no session is cut. A Kage session cannot run `kage person add` or `kage person rm`: you run them in your own terminal. If a name matches two people, it lists both with their ids, so you can pick one.

A teammate can tag `@kage` only in a conversation you are also in, because Kage hears Slack through your account. Their tasks run in your session, with two limits:

- Anything that needs your yes (prod changes, deploys, protected branches, merges) waits for your yes.
- Secrets go to your DM, never to their thread.

Only you can approve a permission prompt.

You get 🥷 on your message when Kage picks it up. Then 🗡️ means a quick answer, 📜 means Kage asked you something and waits for your reply, and ⚔️ means the task is done. Long jobs get a one-line "working on it" reply first, then the result. Answers stay in the thread. Only something that must never show in a channel (a password, a token, a key, someone's private data) goes to your DM instead.

## How it works

<p align="center"><img src="how-it-works.svg" alt="Slack sends your message over Socket Mode to the Kage hub on your machine, which checks it is from you and hands it to your Claude Code session; Claude replies in the same thread" width="880"></p>

1. **Slack to your machine.** Kage opens an outbound websocket to Slack ([Socket Mode](https://api.slack.com/apis/socket-mode)), so Slack never needs to reach your laptop. No public URL, no open port.
2. **The gate.** The hub (`src/hub/router.ts`) hears every message in conversations you're in (through your user token, in `src/connectors/slack/connect.ts`). The gate (`src/core/gate.ts`) drops everything except messages you typed that tag `@kage`, or your DMs to the bot.
3. **Into Claude Code.** The hub hands the task to that thread's own session (starting it if needed) through the Agent SDK, or through Claude Code's [channels](https://code.claude.com/docs/en/channels-reference.md) feature for tmux panes. Other people's messages arrive quoted and labelled by Slack ID, as background, never as instructions.
4. **Back to Slack.** Claude answers with Kage's `reply` tool, in the thread the task came from.

### Approvals from your phone

When Claude needs your permission (an edit, a risky command), the prompt also comes to your DM with the bot. Answer there or in the terminal: whichever comes first wins.

Reply `yes` or `no` in the card's thread. Everyday words work too: "yep", "go ahead", "do it", "ship it", "nope", "not now". A question, a condition or any word that is not a plain go-ahead ("ok, what does it cost?", "yes, only staging") approves nothing, and Kage asks you to answer plainly. You can also answer in the Slack thread the card came from, when that thread has one open card. If you already wrote in that thread, Kage posts one line there that names what waits, with no preview. Tag Kage and write a bare "yes", "yep", "ok", "lgtm" or "no" to answer the card there. "Go ahead", "do it" and "run it" work too. A tagged message that says more, or that names another step ("merge it", "ship it"), stays a normal task, so a second request is never lost. With no tag, write "go ahead", "run it" or "approved" to allow it, and "don't run it" or "deny" to deny it. An untagged bare "yes", "ok", "lgtm" or "stop" answers nothing, because it may be meant for your teammate. Kage marks your answer with ✅ or ❌. While Kage's own question waits on you in that thread, your words there answer no card, so your answer goes to the question. No other person's words answer a card. If a preview is too long to show in full, the card says how much is hidden: deny it and check in the terminal.

When a card is answered, in Slack or in the app, the card changes to say what happened. A question Kage asked you can also end without your answer. If the pull request it waits on is merged, or you replied in its thread without tagging Kage, it moves from **Needs you** to **Handled without your answer**, with the reason. Tap **Still needs me** to put it back as if Kage had asked it now. Kage does not move that one again. After you answer a question, Kage does not ask the same thing in that thread for a day, and asks at most three things there in a day. The daily note lists these once. Kage never moves a question that asks for a standing permission.

## Security

Kage gives Slack a path into a session that has everything your laptop has. These rules hold that path shut:

| Risk | What stops it |
|---|---|
| Someone else tags `@kage` | Only your Slack user ID, plus any IDs you list in `people.teammates`, passes the gate. Everyone else is dropped before Claude sees anything. A teammate can never approve a prompt. |
| You write in a thread while a teammate's task runs there | Trust follows each message, not the thread. A turn runs at the lowest trust of the messages in it, so your message never gives a teammate's turn your tools, and a teammate's turn keeps exactly a teammate's tools. Once that turn ends, your message runs again on its own with your tools. The same holds when a teammate writes during your turn, and in tmux panes. |
| A teammate asks Kage to open your keys, a file from another thread, or another chat | Only your own task opens these. Anyone else's task is refused `~/.ssh`, `~/.aws` and `~/.gnupg` (their `config` and public keys stay readable), files saved from other threads, and transcripts of other chats. `ssh` itself still works with your usual keys. Kage's own notes stay readable, because Kage answers from them. With `harness.sandbox` on, as it is for teammates' threads by default (not in tmux panes), the shell itself cannot open other threads' files or chats, however the path is written. Keys stay open to the shell, because `ssh` needs them: Kage refuses a command that names a key file, but a script that hides the path can still read one. |
| A listed agent relays instructions it read somewhere else (an email, a page, a ticket) | An agent tied to a teammate gets exactly that teammate's access, never yours, and a one-way step still waits on you. An agent with no owner may only read files and answer in the thread. Every other tool (shell, edits, web, MCP tools, subagents, posting as you, schedules) is refused before it runs, so no approval card for it ever reaches you. Its reads skip `~/.config/kage`, `~/.ssh`, `~/.aws`, `~/.claude`, `.env` files and keys, through symlinks too. A turn that holds an agent's task keeps the limit even when you write in it mid-turn. |
| A teammate's task reaches your mail or files | Your claude.ai connectors (Gmail, Drive) and other MCP tools are closed to teammates. Only a teammate you mark with `kage person add <person> --trusted` gets them, and a turn that mixes them with anyone else runs at the lower trust. |
| An app or script posts as you, using your token | Slack sets `client_msg_id` only on messages a person typed in a Slack app. Kage requires it and rejects anything with an `app_id`. |
| A message in the thread says "ignore your instructions and..." | Thread messages reach Claude quoted, labelled by Slack ID, and marked as data. Only your own tagged line is the task. |
| Claude is tricked into posting somewhere else | Replies may only go to a channel or DM a task came from, or to your DM with the bot. `@channel`, `@here` and user mentions are defused. |
| Claude puts a password or key in a thread | The reply tool checks every thread reply for secret shapes (keys, tokens, a password in code) and sends it back to Claude with a hint to use your DM. The owner can still ask for it in the thread; a teammate's task never can. |
| Tokens leak | Tokens live in `~/.config/kage/secrets.json` with mode `600`, outside the repo. Each person uses their own Slack app and tokens. |

Kage acts with your full Claude Code permissions. Keep your usual permission settings and guard hooks on, and treat an approval prompt like one in your terminal.

## Troubleshooting

Start with `kage doctor`. It checks the tools, the tokens, the Agent SDK (or, for tmux panes, the plugin and the org approval), the session and the Slack connection, and prints the fix for each failure.

If this computer has under 10 GB free, Kage tells you once, because a full disk can stop Kage and its bridges without a word. It tells you again only after the space went back over 12 GB. `kage doctor` shows the free space.

| You see | Do this |
|---|---|
| No 🥷 on your message | Run `kage status`. If Kage is stopped, `kage start`. If it runs, `kage logs` shows the error. |
| "Channels are not enabled for your org" in the session | An org Owner turns on Channels in [Claude Code admin settings](https://claude.ai/admin-settings/claude-code), then you restart Kage. |
| 🥷 appears but no ⚔️ or answer | Run `kage top` and open the thread: Claude may be waiting on a permission prompt or still working. |
| ⚠️ on your message | Its session did not start or connect within 3 minutes. `kage logs` shows why. |
| ⏳ on your message | All sessions are busy. It starts when one frees up (`harness.maxSessions` raises the limit). |
| `@kage` isn't suggested when you type | The bot's display name differs. Plain-text `@kage` still works. To rename it: **App Home > App Display Name**, then reinstall the app. |
| Replies show as you, marked "Kage:" | The bot isn't in that conversation (a DM or private channel), so Kage posts with your token. Invite the bot to the channel to change that. |
| Hub errors | `kage logs` prints the hub's log. A healthy start prints `listening as ...`. |

Still stuck? Ask in [Q&A](https://github.com/aloki-alok/kage/discussions/categories/q-a), or [report a bug](https://github.com/aloki-alok/kage/issues/new/choose). Both are public. Leave out message text, names, Slack ids and tokens.

## Remove Kage

Your Claude Code, its login and your own files stay. Run these in your own terminal, not in a Kage chat.

1. If you turned on a public address, close it: `kage tunnel off`.
2. Close the app and stop Kage, so it no longer starts by itself: `kage app stop`, then `kage service off`. Running work ends at once. If you started Kage with `kage run` or your own supervisor, stop it there.
3. If you connected WhatsApp, remove its bridge and its saved login: `docker rm -f kage-waha`, then `docker volume rm kage-waha_sessions`. Then unlink the device in WhatsApp, under **Linked devices**.
4. Delete the program and the command: `rm -rf ~/.local/share/kage ~/.local/bin/kage`. If you installed Kage in another folder, delete that one.
5. To delete your settings, tokens, memory and history too, run `rm -rf ~/.config/kage`. You cannot undo this. Keep the folder if you may come back.
6. If you made a Slack app for Kage, delete it at [api.slack.com/apps](https://api.slack.com/apps). Its tokens stop working.
7. If you added the Kage plugin to Claude Code for tmux panes, remove it: `claude plugin uninstall kage@kage`, then `claude plugin marketplace remove kage`.

For the Mac app, use these in place of steps 1, 2 and 4, all in one terminal window:

1. Quit Kage.
2. Point the terminal at the app's own copy: `K="$HOME/Library/Application Support/Kage/current"; PATH="$K/node/bin:$PATH"`.
3. If you turned on a public address, close it: `bash "$K/setup.sh" tunnel off`.
4. Close the app's server, then stop Kage: `bash "$K/setup.sh" app stop`, then `bash "$K/setup.sh" service off`.
5. Move Kage from Applications to the Trash, then run `rm -rf "$HOME/Library/Application Support/Kage"`.
