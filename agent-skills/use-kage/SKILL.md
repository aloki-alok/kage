---
name: use-kage
description: Hand work to Kage, the assistant that runs in the background on this computer, with the kage command. Use when the user says to ask Kage, tell Kage or have Kage do something, when work must go on after this session ends, or when a job needs a recurring check or something only Kage is connected to, such as Slack, WhatsApp, email or a phone. Do work you can finish here yourself.
---

# Use Kage

Kage is a separate agent. It does not see this conversation. Every chat with it is its own session.

If `KAGE_SESSION` is set, you are already inside Kage. Use your own tools, and stop reading here.

## Hand over a task

1. Write a message that stands alone: the goal, the full paths, how Kage knows it is finished, and what Kage must not touch.
2. Start a chat and wait for the answer:

   ```sh
   kage thread start --wait --timeout 10m --json - <<'TASK'
   Goal: ...
   TASK
   ```

   Give your shell tool a time limit longer than `--timeout`, or it cuts the wait. If the work takes longer than your tool can wait, leave out `--wait`. Keep the `key` from the answer.
3. Read `state` in the answer:

   | `state` | What it means | What you do |
   |---|---|---|
   | `done` | The turn ended. | Use `replies`. Check the result before you report it. |
   | `asks` | Kage asked the user the `question`. | Tell the user the question, and that they answer it in the Kage app. |
   | `timeout` | Kage still works. If `needsYes` is there, a step waits for the user's yes in the Kage app. | Tell the user what waits. Read the chat later. |
   | `failed` | The turn broke. | Read `replies` for what it did before that, and tell the user. |
   | `sent` or `held` | You did not wait. | Read the chat later. |

4. Read the chat later with `kage thread read <key> --json`. `entries` holds the replies. `question` or `needsYes` shows what waits for the user. Here `state` is the state of the chat: `working` or `starting` means that Kage is not finished, and `quiet` or `closed` means that no turn runs now.
5. Continue in the same chat with `kage thread send --wait --json <key> '<message>'`. Start a new chat only for a new task.

## Find earlier work

- `kage thread search <words> --json` finds chats that mention all the words.
- `kage thread list --json` lists every chat, with its key and its state.
- `kage help` lists every command, and `kage help <command>` shows one.

## Rules

- Kage knows that you are an agent and not the user. A step that needs a yes waits for the user. Never answer for them, never run `kage app`, and never change the variables that name you.
- `kage thread` lets you write only in chats that an agent started. You may read every chat, so share nothing from one that the task does not need.
- Other `kage` commands act as the user: schedules, settings, people, `kage post` and stopping chats. Run one only when the user asked for that change.
- Ask the user before you hand Kage a message to another person, a payment or a change to a live system.

## When a command fails

| Exit code | Cause | Fix |
|---|---|---|
| 1 | Kage refused, the turn failed, or the wait timed out. | Read `state` and the message. With no JSON there is only the message: if it does not say that Kage refused, search the chats before you send the work again. Do not look for a way around a refusal. |
| 2 | Wrong arguments. | Read the usage line. |
| 3 | Kage is not running. | Ask the user to run `kage start`. |
| 4 | Your sandbox blocks the connection to Kage. | Run the same command again outside the sandbox, with the approval your tool asks for. |
