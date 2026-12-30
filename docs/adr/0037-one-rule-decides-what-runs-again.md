# 0037. One rule decides what runs again after a run is cut

Status: Accepted.

## Decision

A run can be cut by the usage limit, a hub restart, a lost connection or the end of the Claude process. All four ask `rerunOf` in `src/core/rerun.ts`, which looks at two facts: how far the run got, and whether Kage already ran it again.

| How far it got | First time | After one rerun |
|---|---|---|
| Never reached Claude | Runs again, no note | Stops and tells the person |
| Reached Claude, no tool ran | Runs again, no note | Stops and tells the person |
| Tools ran | Runs again with a note | Stops and tells the person |

The note follows the message, so the first line still says who asked. It lists what Kage posted for the request (the `posted` ledger). The resumed session holds its own tool calls. Kage blocks no call and replays none by itself.

A message that the session never read did not reach Claude: it runs again with its own words. A message added while Claude works is read when Claude takes it, not when the turn ends. An app message keeps the id it was first saved with, so a rerun is the same task. A task the hub keeps (a pause, a retry, an unread message) starts three times at most, counted on disk before each start, and then the person is told. A recurring job left this way tells the owner once.

A person's task and a scheduled job follow the same table. The differences:

- A recurring job that stops tells nobody per run: its next time runs it. A one-time job that stops tells the owner.
- At a restart, a one-time job that no session had yet stays in the schedule, which fires it. It fires at most twice, so a job that stops the hub cannot do it for ever.
- A run that could not reach Claude and never got there is not counted for a scheduled job: it keeps retrying with longer waits for 12 hours, because nobody is waiting on it. A person's task runs again once, after 5 minutes.
- Work a kagelet holds (a handoff, a need, a hand-over) is queued again by the kagelet's own code, which has its own cap. A hand-over with an open approval card is not covered here.
- A run cut by a signed-out or refused Claude, a model or account error, a spend cap or a safety check is never run again by itself.

## Why

Three paths reran work and each had its own rule. The usage limit reran a half-done task as a new request, so a send or a deploy could happen twice. A restart asked the owner to send again a message that never ran. A lost connection ended a person's task that a restart would have resumed.

## Limits

The note is an instruction to a model, not a gate. A send that never reached the `posted` ledger is not listed.

## How it is checked

`src/core/tests/rerun.test.ts` (the table), `src/runtime/tests/limit-pause.test.ts`, `src/hub/tests/turn-ends.test.ts`, `src/runtime/tests/sdk-sessions.test.ts`, `src/runtime/tests/lost-runs.test.ts`, `src/runtime/tests/scheduler.test.ts`, `src/hub/tests/rerun-crash.test.ts` (a stop at each crash point, then a start on the same store), `tests/hub-rerun.test.ts` (the real hub with a fake Claude), `src/hub/tests/rerun-property.test.ts` (random histories from a fixed seed).
