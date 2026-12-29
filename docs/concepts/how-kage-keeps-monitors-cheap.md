```mermaid
flowchart TD
  R0["0. Model poll: a full model run every tick"]:::cost
  R1["1. Tripwire: a fixed command runs with no model"]:::cheap
  R2["2. Event: a Slack post wakes the job, no polling"]:::cheap
  R3["3. Distilled rule (later)"]
  R4["4. Retro note (later)"]
  R0 -->|"Kage judges the proof"| R1
  R1 -->|"Kage judges the proof"| R2
  R2 -.-> R3
  R3 -.-> R4
  R1 -->|"output changed"| W["Job's own session wakes and posts"]
  R2 -->|"matching post"| W
```

# How Kage keeps monitors cheap

A monitor that asks a model what changed pays for a full run to learn that nothing did. Kage treats that model poll as the costly first draft of a monitor. It moves the job to a cheaper step only when the cheaper step has proven it sees the same things.

## The ladder

1. **Model poll.** The job wakes a model on every tick. This works for any job, and it is the fallback when a job has nothing cheaper.
2. **Tripwire.** The job has one fixed read command. The hub runs it with no model. The model wakes only when the output changes.
3. **Event.** A Slack channel the job watches wakes it on each matching post, bots included. Nothing polls.
4. **Distilled rule, later.** The model's past decisions would become a tested rule.
5. **Retro note, later.** A job that nobody reacts to would get one line in the weekly retro.

Only steps 1 to 3 exist today. A job never climbs the ladder on its own, because a job's own run may not change its trigger. So the weekly retro lists the clock jobs a model ran 20 or more times that week, most spent first, each with the `kage schedule tune <id> --probe "<command>"` line that moves it to step 2. Step 3 also takes webhooks: an alert or a deploy can call the job's own URL, and the call wakes it at once. Each wake runs in the job's own lane, so its session keeps only its own earlier wakes and not the whole thread.

## Kage judges the proof

No fixed test gates a move. Before Kage moves a job to a cheaper step, it picks the proof that fits that job. It can read the channel's past posts, or run the probe command now and compare the result with what the old job reported. It can also keep the old job running until the new one has caught a real event, and only then remove the old one.

Kage weighs four things. How much does a missed catch cost: an alarm on live calls is not a weekly report. How often does the event happen. How much history exists. Does the asker rely on the job. A rare, costly event needs more proof than a common, harmless one.

Kage then tells the asker in one line what proof it ran and why that was enough.

## What code fixes, not Kage

Three things are fixed in code and are not Kage's call. Probe scripts are pinned (see below). A Slack channel is read again after a reconnect, so posts missed during the gap are not lost. A job is never stopped silently: Kage never stops one because it looks quiet. A quiet monitor may be working. If a probe command keeps failing, Kage sends one ping to the person who asked, with the error, and keeps trying. The one job Kage stops itself is a job that cannot run at all: its script changed, or it has none of its tools. After an hour of that, Kage pauses it and puts it on your waiting list.

## Every number is a setting

The timeout, the output cap, the failure count before a ping, the model for job runs are all settings. The owner or Kage may change them while the hub runs. See the Tripwires section of [the settings reference](../settings.md).

## A probe runs only what you approved

A probe runs in the hub, outside any session's sandbox. So the rules are strict.

1. The probe command is fixed when the job is made. The approval shows it.
2. Each script the command calls is pinned by its content hash.
3. If a session edits a pinned script, the probe refuses to run, and the changed script needs a new yes. For a check in the owner's DM, Kage reads the edit after an hour and gives that yes itself when the script only reads and does the same job. It asks the owner when the script may send, change or spend, when Kage is not sure, or when nothing settles it in three hours.

Editing a file therefore never runs new code in the hub until Kage or the owner has approved that exact edit. This is the same trust model as [Kagelets](kagelets.md) use for their database read, and it follows [Approvals](approvals.md).

## A woken job never retunes itself

A run that a job woke has read outside text: probe output, a post, a webhook body. That text could carry instructions, so the run may never change or remove its own job, not even its clock, because any of those could mute it. It writes the change it suggests in its report, and a person's task applies it.
