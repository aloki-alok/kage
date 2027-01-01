# 0027. A teammate's step that reaches prod is judged on what will run

Status: Accepted. Amends ADR 0024, which made the prod shell always ask.

## Decision

When a teammate's turn opens an SSM relay, the hub decides once for the shell step that is running in that thread (`src/runtime/step-gate.ts`):

1. **Floor.** `floorOf` in `src/core/step.ts` reads the command, every file the line executes, as `executedFiles` in `src/core/shell-words.ts` lists them, and any decoded base64 payload. A file is executed when a runner runs it (`python x.py`, `prod-odoo-shell x.py`, `psql -f x.sql`), when it runs by its path (`./x.sh`), by `source`, `.` or `eval`, or when it is fed in with `<` or `$(cat x)`. What is fed into a command (a heredoc, a here-string, a pipe, a file) belongs to that command and goes with it through `ssh`, `docker exec` and `kubectl exec`. Code given inline (a heredoc, `-c` or `-e` to an interpreter or a `*-shell`) is judged by the same rules as a script body. A file the same step writes with a heredoc is judged on that heredoc, and a variable set earlier in the line is followed. The floor also reads any `.sql`, `.sh` or `.py` file a script names. Money (payments, refunds), deletes, destroys, cancels and permission changes always go to the owner, and so does any change to files, users, the firewall or processes on another machine, any SQL that ends sessions or sets a password, and any write to `authorized_keys` or `sudoers`. A delete named only as a search pattern (`grep "drop table"`) does not count. Neither does a read as root (`sudo journalctl`, `sudo git log`): `src/core/root-reads.ts` lists the reads, and every other command after `sudo` asks. A flag that writes, or a word Kage cannot see before it runs, makes the read ask too. The list trusts the config of the repo that `git` reads, which can name a program to run. Creating or posting an invoice is not on the floor, so a teammate's recurring invoice script can earn a standing yes. So does any file Kage cannot read first: one on another machine, one named by a variable, or code piped or here-stringed into a runner, or a command over 64,000 characters. No line can clear them.
2. **Standing yes.** A live trust line of kind `step` for that teammate, whose reach is the step pinned by a hash of the exact command and every script it runs (`stepReach`). A changed argument or a changed script is a new step. The owner may instead give a teammate a folder yes, such as `~/plans/*-invoice/*.py`. It names a fixed folder of two parts or more before its first star. It covers a step only when every script the step runs sits in that pattern and every other command in the line only reads (`cat`, `tail`, `grep` and the like). The floor still runs first on every body.
3. **Everything else runs.** The one exception is a step that feeds a command text the floor did not read, such as a heredoc that only writes a file. It needs a standing yes.

The floor also holds work that loads production: a table change, an index build that is not concurrent, `VACUUM FULL`, `REINDEX`, `CLUSTER ... USING`, `LOCK TABLE`, a module install or upgrade, and a script that writes to records after it reads every record of a model. A metrics or log query to this machine's own query API is a read, even when it is sent as form data.

Only a turn whose tasks all come from one listed teammate (the id in the hub's task line, never the model's words) can have a step cleared. A job run, an agent's turn or a mixed turn cannot. Two shell steps running at once in one thread clear neither. A cleared relay is tied to the step that was cleared: it lasts only while that tool call runs, and another step that starts beside it does not end it. A client that left while it waited gets no plugin. After a step starts in the background (`run_in_background`, a single `&` anywhere in the line, `nohup`, `setsid`, `disown`, `at`, `screen -d`, `tmux new -d`), the gate clears nothing more in that thread until the hub restarts, because that process could open a relay while a later step is the one judged.

A refusal names the kind and reach to ask with. The owner's yes runs the step in the owner's own turn. Their "yes always" saves a `step` line for that teammate and exact step.

With a gate, every eligible session gets a relay token, and the hub still decides each connection: an owner turn, a listed thread, or a cleared step.

`trust.steps` is `off` (the default: today's behavior), `shadow` (decide and log, clear nothing) or `on`.

## Why

On one install, 31 of 128 asks in 15 days were a teammate's prod step, and recurring scripts asked every time. Judging the model's own label for a step lets the person who talks to the model set the label. Judging the command and the script bodies on the hub does not.

Until December 2026, Jev judged each step the floor passed and refused any it was not sure about. In three weeks on one install, 14 of 21 asks came from Jev being unsure, and all 14 were usual work, such as reads, invoice dry runs and test mails. One of the 21 would have switched something off, and the floor caught it. The owner trusts listed teammates with usual work, so Jev was removed from this decision and only the floor asks.

## Limits

The floor reads a file only when the line names it as text. A bare `git push` is not held, because the reader cannot see which branch is checked out. The rules for heavy work and for a write to every record know the usual forms, not every form: a loop that assigns to a field of each record passes. Copying a file onto another machine (`scp`, `rsync`) is usual work and is not held, even when it replaces one. A script that builds a delete from string pieces, or fetches its code at run time, passes the floor, and it runs. A process a script detaches by itself is not seen as a background step. A local script whose body deletes a temp file hits the floor even when the step is a read, so it always asks.

## How it is checked

`src/core/tests/step.test.ts` (the floor on plain, disguised, injected and script-body steps, the pin), `src/runtime/tests/step-gate.test.ts` (the order of decisions, shadow, one step at a time, one decision per step), `src/runtime/tests/ssm-relay.test.ts` (the gate decides each relay a trusted thread does not have), `src/runtime/tests/sdk-sessions.test.ts` (a teammate's shell step reaches the gate with the teammate from the task line, the owner's never does), `src/core/tests/trust.test.ts` (a `step` line covers only its pinned step).
