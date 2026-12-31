# Check a change in depth

Start with the commands in [CONTRIBUTING.md](../CONTRIBUTING.md). This page says what each larger check covers and when to run it.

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

`tests/structure.test.ts` checks the layout itself (ADR 0014): `src/core/` stays pure, nothing below the root imports a root file, no source file passes 300 lines, every `src/core/`, `src/runtime/` and `src/hub/` file has one row in the `MAP.md` of its folder, and no export goes unneeded. Each rule lists today's breaks as debt that may only shrink. The `ks` CI job ([kagestack](https://github.com/aloki-alok/kagestack), pinned in `.github/workflows/ks.yml`) fails a pull request that adds a comment or a skipped test, or that pushes a function past 60 lines. Run it locally with `uvx --from git+https://github.com/aloki-alok/kagestack ks check`. Claude Code offers the kagestack plugin when you open this folder. Its playbooks set the steps for a feature, a bug fix or a refactor, and its hook asks for a fresh review when a turn ends with new commits. The skill `.claude/skills/kage-change-code` has the rest of the clean-code rules.

The rules Kage follows, and why, are in [`docs/adr/`](../docs/adr/). Read the ones that bind your change before you write code.

The Chrome extension (`extension/`) runs in a browser, so `npm test` cannot reach it. Its end-to-end check loads it into Chromium, pairs it the way `kage connector on browser` does, and attacks it with `extension/tests/e2e/page.html` (forged refs, overlays, mousemove traps, masked secrets) and with `behind.html`, which must work while another tab is in front. It starts Chromium itself, because a page that Playwright starts always counts as visible, and that hid a frozen background tab until 2027-01-01. Run it after any change to `extension/`, `src/connectors/browser.ts` or `src/core/browser*.ts`:

```sh
uv run --with playwright python -m playwright install chromium        # once
uv run --with playwright python extension/tests/e2e/run.py               # 52 checks, exits 1 on a failure
```

Nine tests start a real Claude Code or call a real model, so `npm test` skips them. `sandbox.test.ts` starts real sessions with `harness.sandbox` on and checks that the token files, the settings and the hub code stay closed. It also runs one tmux pane (skipped without tmux) that unsets `KAGE_SESSION` and tries to write `config.json` and read `secrets.json`. `sandbox-off.test.ts` starts one with the sandbox off (`harness.sandbox false`, and the owner's own threads by default) and the hub's hook rules: the shell writes, binds a port and reaches the web and the SSM relay, and the token files and settings stay closed. Run these three after any change to `protectConfig` or `toolRefusal` in `src/runtime/path-guards.ts`, or to a session's sandbox or permission settings. `sandbox-teammates.test.ts` checks the default, `teammates`: a teammate's thread cannot read `secrets.json` with a reworded command, and the owner's own thread binds a local port. They cost a few cents:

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

The last two are `hook-drop-live.test.ts`, which checks that Claude Code still marks a prompt a hook blocked the way the session loop reads it, and `people-ask-live.test.ts`, which checks that a kagelet does an ask inside its job and refuses one that steers it outside. Run the first after an Agent SDK upgrade, and the second after a change to how a kagelet reads what people ask:

```sh
KAGE_LIVE_TESTS=1 node --test src/runtime/tests/hook-drop-live.test.ts src/runtime/tests/people-ask-live.test.ts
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
