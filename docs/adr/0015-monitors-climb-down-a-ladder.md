# 0015. Monitors climb down a ladder, and the hub records every step

Status: Accepted. Rungs 3 and 4 are not built.

## Decision

A monitor is a ladder. Kage moves each job down it when that is safe for the job:

| Rung | What runs | Model cost per check |
|---|---|---|
| 0. Model poll | a model turn on the clock | full |
| 1. Tripwire | a fixed probe command on the clock. The model wakes only when the normalized output changes | none |
| 2. Event | a subscription to a Slack channel, or a POST to the job's own webhook. A matching post or call wakes the model at once | none |
| 3. Distilled rule | a rule built from the model's own past decisions. The model wakes on input unlike any it has seen | rare |
| 4. Retro note | a line in the weekly retro when nobody reacts to a job's posts | none |

Three kinds of thing, kept apart:

1. **Capabilities, tested in code:** probes, channel subscriptions, per-job webhooks, and a job's own session lane (`<thread>#side-job-<id>`).
2. **Judgment, the model's:** which rung a job uses, the probe and its ignore lines, the model a job runs on, and how much proof a job needs before it moves. Kage weighs what a missed catch costs, how often the event happens, and whether the asker relies on it. It tells the asker in one line what it chose and why.
3. **Mechanics, fixed in code:**
   - A probe command is fixed when the job is made, and every script it runs is pinned by its content hash. A changed script stops the probe until a new yes. For a job in the owner's DM, Kage reads the edit an hour later and gives that yes itself when the script only reads and does the same work. It asks the owner when the script changes data, sends, spends or changes access, when `src/core/one-way.ts` finds a sign of that in the script or in a file it calls, when it is not sure, or when nothing settles it in three hours. `one-way.ts` is a list of known signs, not a proof, so an action it does not know rests on Kage's reading. A yes holds only for the exact files that were read.
   - After a Slack reconnect, each watched channel is re-read from the last post seen.
   - A job is never stopped silently: a probe that keeps failing pings the asker and keeps trying.
   - A job that cannot run at all (refused, or none of its tools) is not left scheduled. If that holds an hour later, it is paused and put on the owner's waiting list, with one message and no model turn. A job whose target is only down is never paused.
   - A run the job woke may never change or remove its own trigger, cron included. It suggests the change in its report, and a person's task applies it.
   - A clock run does not see its thread's history, so a job's prompt stands on its own.

Every number is a setting with a default (`tripwires.*`, `harness.jobModel`, docs/settings.md). Each probe tick, channel match, catch-up, wake, failure ping and Kage decision writes one event row on its run's trace and one `kage logs` line: ids and counts only.

## How it is checked

- `src/core/tests/tripwire.test.ts`: normalize, fingerprint, the wake decision, and the failure ping.
- `src/runtime/tests/probes.test.ts`: an edited pinned script is refused, a timeout kills the probe, output is capped, and only the listed environment names reach it.
- `src/runtime/tests/watch-notes.test.ts`: the second raise of a long streak, and the pause of a job that cannot run. `tests/watch-wiring.test.ts`: the hub wires both.
- `src/runtime/tests/channel-watch.test.ts`: matching (bots, regex), attachment text, the catch-up after a gap, and dedupe by ts.
- `src/runtime/tests/scheduler.test.ts`: a clock run lands on its job lane, and a watch stays in its thread.

## More mechanics, fixed in code

- A probe fingerprints stdout only, so a stderr warning cannot wake the job. The first good run records a baseline and wakes nothing. (`src/core/tripwire.ts`)
- A last stdout line of `{"wake": true|false, "context": {...}}` decides the wake in place of the fingerprint, and the session gets only the context, quoted as data. Any other last line, a non-boolean wake or a non-object context leaves the fingerprint rule in charge. (#516, `src/core/tripwire.ts`)
- The same line may also carry `"done": "<why>"`. It counts only beside a boolean `wake`, so a probe that already prints a `done` of its own ends nothing, and a twin never ends. The hub hands over the last wake if there is one, posts why in the thread, and removes the job. The script is pinned at a yes, so this is the asker's own finish line, not a run changing its trigger. (#780, `src/core/tripwire.ts`)
- Each probe runs with `KAGE_JOB_ID` and `KAGE_JOB_STATE_DIR`, a 0700 folder in the config folder that only the hub's probe run writes (sessions cannot reach it). The scheduler removes a folder once its job is gone. (#516, `src/runtime/probe-jobs.ts`)
- A line longer than `lineMax` is never dropped by an ignore regex, because a regex that sees part of it proves nothing. (`src/core/tripwire.ts`)
- An ignore pattern that is invalid, too long or nested-repeating never runs. Upgrade path: RE2. (`src/core/tripwire.ts`)
- A probe refusal (changed script, unsafe pattern) pings at once, once per distinct refusal. (`src/core/tripwire.ts`)
- A pinned script is fixed only if the user cannot swap it. A writable script or folder is never trusted. (`src/runtime/probes.ts`, `src/runtime/kagelets/measures.ts`)
- A watch's cursor moves only on a finished catch-up while a gap is open, because a live post can land before older missed ones. (`src/runtime/channel-watch.ts`)
- A capped catch-up keeps the oldest posts and delays the newest, so none are dropped. Slack `ts` compares as decimal parts, not floats. (`src/runtime/channel-watch.ts`)
- Posts taken for a job wait until its run has them. A probe run is marked before handing over, so a crash costs one run, never two. (`src/runtime/job-events.ts`, `src/runtime/scheduler.ts`)
- A probe job's note is saved in state first, then posted, so a crash repeats it and never loses it. (`src/runtime/probe-jobs.ts`)
- A job taken to another thread keeps owner trust only if the new thread has it. (`src/runtime/scheduler.ts`)
- A clock that steps back must not silence a job for hours, so a large step re-runs on catch-up. (`src/core/cron.ts`)
