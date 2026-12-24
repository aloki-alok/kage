# 0036. A yes answers one ask, and an order says to do it now

Status: Accepted. Builds on ADR 0024 (saved yeses) and ADR 0027 (a teammate's prod step).

## Decision

1. **An order runs, a preference asks.** A one-way step runs on the owner's words only when they say to do it now, and those words or the thread hold what, how much and on what. A preference, a choice or a plan gets one question that names the action, the amount, the target, the cost and who pays. This rule is `ORDER` in `src/core/instructions.ts`.
2. **One reading of the words.** `src/core/yes-words.ts` reads every typed yes, no and always. Under a card, everyday words count, because the reply sits on that one ask. Tagged in a thread, a bare yes counts, and words that name a step ("merge it") or thank stay a task, because they may be about something else. Untagged in a shared thread, the words must name the step, because they may be meant for a teammate. A saved yes needs a plain yes with nothing else in it.
3. **No model reads a yes.** The words are a fixed list. A reply with a question, a condition or anything not on the list answers nothing.
4. **The hard floor stays.** `decide` in `src/core/trust.ts` always asks for money, deletes, access, prod writes, secrets and messages to outsiders, whatever is saved.

## Why

The owner asked how to add capacity, then wrote "we need to do X, not Y", and Kage started a paid step that could not be undone (#726). On the old rules, runs of that shape bought in 8 of 13. With `ORDER` they bought in 0 of 15, and clear orders still ran in 10 of 10.

Three parsers read a yes, so "yep" or "do it" worked in one place and failed in another (#850). A model could read wider wording (#851), but one wrong yes costs more than one more question.

## Limits

Rule 1 is an instruction to a model, not a gate. The live evals show how often it holds, they do not prove that it always will.

## How it is checked

`evals/live/cases.json` (the eleven `consent-` cases), `src/core/tests/yes-words.test.ts` (each phrase in each place), `src/core/tests/trust.test.ts` (the floor).
