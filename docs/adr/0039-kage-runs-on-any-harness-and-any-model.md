# 0039. Kage runs on any harness and any model, and the safety stays in Kage

Status: Accepted, being built (#1135, #1136, #1137, #1138).

A harness is the program that runs the model in a loop and gives it tools. Claude Code is one harness.

## Decision

1. Kage owns the tools, the guards, the approval cards, the memory and the reply path. The harness and the model are parts that the owner can swap.
2. A guard sits inside Kage's own tool or in Kage's hub. A rule that lives only in a prompt, or only in one harness's settings, is not a guard.
3. Kage gives its tools to a harness over MCP, and it talks to a harness over the Agent Client Protocol (ACP). A new harness is then a setting and not new code. A harness that offers more, as the Claude Agent SDK does, may keep its own runner behind the same `Runner` type (`src/core/runners.ts`).
4. A harness gets work only after it passes a refusal test: Kage asks for a harmless command, refuses it, and checks that it did not run. A harness that acts without asking is refused, and Kage shows the reason.
5. A small question to a model (a judge, a summary) goes through one function, and a setting names its model. When no answer comes, the safe choice stands.
6. No new file calls one vendor directly. The files that do so today are a list that only gets shorter.

## Why

The owner picks the model that is best or cheapest this month, and keeps the same Kage. A Kage tied to one vendor stops when that vendor has an outage, changes its price or closes an account.

Two harnesses were measured over ACP on 2 January 2027, with one run of the first and two of the second, which also ran the command in its ask-first mode:

| Question | First harness | Second harness |
|---|---|---|
| Did it call a tool that the client gave it over MCP? | Yes | Yes |
| Did it ask before a shell command? | Yes, and it obeyed the refusal | No, the command ran |
| Did it name the tool when it asked? | No, it wrapped the call in its own code | It did not ask |

So the protocol alone does not make a harness safe (point 4). A guard that reads the tool name from the harness can miss a call (point 2).

## What is true today

Every task still runs on the Claude Agent SDK, and 26 files call Claude directly. Those files are the debt list `oneHarnessOnly` in `tests/structure.test.ts`.

## How it is checked

- `tests/structure.test.ts` fails when a file that is not on the list imports the vendor's SDK, calls `claudeOnce` or `claudeBin`, or starts the `claude` command. It also fails when a file on the list no longer does, so the list cannot keep old names.
- #1138 runs the same five jobs on three models from different providers.
