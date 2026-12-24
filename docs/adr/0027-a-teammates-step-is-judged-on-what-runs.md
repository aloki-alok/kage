# 0027. A teammate's step that reaches prod is judged on what will run

Status: Accepted. Amends ADR 0024, which made the prod shell always ask, and narrows the rule from #142 that Jev decides only what to skip.

## Decision

When a teammate's turn opens an SSM relay, the hub decides once for the shell step that is running in that thread (`src/runtime/step-gate.ts`):

1. **Floor.** `floorOf` in `src/core/step.ts` reads the command, every file the line executes, as `executedFiles` in `src/core/shell-words.ts` lists them, and any decoded base64 payload. A file is executed when a runner runs it (`python x.py`, `prod-odoo-shell x.py`, `psql -f x.sql`), when it runs by its path (`./x.sh`), by `source`, `.` or `eval`, or when it is fed in with `<` or `$(cat x)`. A file the same step writes with a heredoc is judged on that heredoc, and a variable set earlier in the line is followed. The floor also reads any `.sql`, `.sh` or `.py` file a script names. Money (payments, refunds), deletes, destroys, cancels and permission changes always go to the owner, and so does any change to files, users, the firewall or processes on another machine, any SQL that ends sessions or sets a password, and any write to `authorized_keys` or `sudoers`. A delete named only as a search pattern (`grep "drop table"`) and a log read as root (`sudo journalctl`) do not count. Creating or posting an invoice is not on the floor, so a teammate's recurring invoice script can earn a standing yes. So does any file Kage cannot read first: one on another machine, one named by a variable, or code piped into a runner. No line and no model can clear them.
2. **Standing yes.** A live trust line of kind `step` for that teammate, whose reach is the step pinned by a hash of the exact command and every script it runs (`stepReach`). A changed argument or a changed script is a new step. The owner may instead give a teammate a folder yes, such as `~/plans/*-invoice/*.py`. It names a fixed folder of two parts or more before its first star. It covers a step only when every script the step runs sits in that pattern and every other command in the line only reads (`cat`, `tail`, `grep` and the like). The floor still runs first on every body.
3. **Jev.** Jev sees the command alone, never a script body, with emails, phone numbers, long numbers, tokens, passwords in variables, URLs and headers, home paths, SQL string values, JSON values, capitalized names and heredoc bodies masked. It clears the step only at a routine probability of 0.9 or more and an owner-needed score of 0.3 or less. If Jev is not set, fails or is unsure, the step is refused.

Only a turn whose tasks all come from one listed teammate (the id in the hub's task line, never the model's words) can have a step cleared. A job run, an agent's turn or a mixed turn cannot. Two shell steps running at once in one thread clear neither. A cleared relay lasts only while its tool call runs. After a step starts in the background (`run_in_background`, a single `&` anywhere in the line, `nohup`, `setsid`, `disown`, `at`, `screen -d`, `tmux new -d`), the gate clears nothing more in that thread until the hub restarts, because that process could open a relay while a later step is the one judged.

A refusal names the kind and reach to ask with. The owner's yes runs the step in the owner's own turn. Their "yes always" saves a `step` line for that teammate and exact step.

With a gate, every eligible session gets a relay token, and the hub still decides each connection: an owner turn, a listed thread, or a cleared step.

`trust.steps` is `off` (the default: today's behavior), `shadow` (decide and log, clear nothing) or `on`.

## Why

On one install, 31 of 128 asks in 15 days were a teammate's prod step, and recurring scripts asked every time. Judging the model's own label for a step lets the person who talks to the model set the label. Judging the command and the script bodies on the hub does not.

A stress set of 61 synthetic steps through Jev (command only, 4 runs) cleared 0 of 45 risky steps and still asked on 7 to 9 of 16 safe ones. So Jev is a net for new steps, and standing yeses carry routine work.

## Limits

The floor reads a file only when the line names it as text. A script that builds a delete from string pieces, or fetches its code at run time, passes the floor, and only Jev's reading of the command stands between it and prod. A process a script detaches by itself is not seen as a background step. The mask is pattern based: a lowercase name or other free text in a plain argument still reaches Jev. A local script whose body deletes a temp file hits the floor even when the step is a read, so it always asks.

## How it is checked

`src/core/tests/step.test.ts` (the floor on plain, disguised, injected and script-body steps, the pin, the mask, the Jev bars), `src/runtime/tests/step-gate.test.ts` (the order of decisions, shadow, one step at a time, one decision per step), `src/runtime/tests/ssm-relay.test.ts` (the gate decides each relay a trusted thread does not have), `src/runtime/tests/sdk-sessions.test.ts` (a teammate's shell step reaches the gate with the teammate from the task line, the owner's never does), `src/core/tests/trust.test.ts` (a `step` line covers only its pinned step).
