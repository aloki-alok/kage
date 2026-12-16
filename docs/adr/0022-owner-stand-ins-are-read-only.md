# 0022. A stand-in that speaks as the owner is read-only and fails closed

Status: Accepted. ADR 0030 replaces its line about sessions. ADR 0031 replaces its line about guests, only in a place the owner asked Kage to follow.

## Decision

- The AFK stand-in and the WhatsApp stand-in run as a separate Claude with read-only memory and read-only GitHub, no MCP, settings or CLAUDE.md. (`src/core/afk.ts`, `src/core/whatsapp.ts`, `src/runtime/claude-once.ts`)
- Every stand-in post passes the secret check, then a guard model that must answer exactly `SEND`. (`src/core/afk.ts`, `src/core/whatsapp.ts`)
- The AFK stand-in never starts a session for a guest, an unlisted person or a DM. A listed teammate's question in a channel goes to a real Kage session at their trust (ADR 0030). Guests, Slack Connect people, bots and shared channels never get an answer, and an unknown lookup counts as outside. (`src/connectors/slack/afk.ts`, `src/core/afk.ts`)
- A Jev outage never loses a P0. If Jev fails, the Claude triage runs, and the P0 call still goes out. (`src/connectors/jev.ts`, `src/connectors/slack/afk.ts`)
- A failed status read leaves the owner's Slack status alone, because the owner may have set it since. (`src/connectors/slack/afk.ts`)
- WhatsApp: only the owner's own `@kage` tag reaches a session. A forward's tag never starts a task. (`src/hub/connectors.ts`, `src/core/whatsapp.ts`)
- WhatsApp: a group chat is never armed. The owner's tag there still starts a task, but no stand-in answers the group, because any member could steer it and only the guard model would stand between them and a message sent as the owner. (`src/core/whatsapp.ts`, `src/connectors/whatsapp.ts`)
- WhatsApp stand-in replies are capped per armed chat, to stop a loop with another bot. A reply goes only to the session's own chat. (`src/core/whatsapp.ts`, `src/connectors/whatsapp.ts`)
- WhatsApp: the owner's own task may send a message to another chat they name (`whatsapp_send`). A teammate, an agent, a call, a kagelet or a scheduled job never may. From Slack the owner's words are the yes. From WhatsApp the exact text needs a yes on a Slack card, because a chat there holds other people. The secret check and the guard model still read every message. (`src/runtime/tools/whatsapp-tools.ts`)
- WhatsApp: a name picks a chat only when exactly one fits, and only by the name in the owner's own contacts or a group's title. The name people give themselves never picks one, because anyone can call themselves "Mom". Two fits, or none, send nothing and ask. (`src/core/whatsapp-people.ts`)
- WhatsApp: with `carry_on` the same stand-in, with the same hour, cap and guard, answers in that chat. A group is still never armed. (`src/connectors/whatsapp.ts`)
- Every WhatsApp message from the owner's number ends with a footer, and history strips it so a model never copies it. (`src/core/whatsapp.ts`)
- The Meta bot (ADR 0020) needs `ourAppId` for `team` and `live`, or it reads its own echoes as a person. A redelivered webhook never answers twice. (`metabot/config.ts`, `metabot/store.ts`)
- A held Meta reply sends the owner's fixed line under the same mode gate and cap. A reply link must be a pack link, and a price must match the pack. (`metabot/reply.ts`, `metabot/prompt.ts`)
- Telemetry sends nothing before the owner's one DM. Turning it off forgets the cursor, so turning it on sends only what comes after. (`src/hub/telemetry.ts`)

## How it is checked

`src/core/tests/afk.test.ts`, `src/core/tests/whatsapp.test.ts`, `src/connectors/tests/whatsapp.test.ts` and the `metabot/tests/` files check each guard: a stand-in post without an exact `SEND` is held, a forward's tag starts nothing, and `dry` or `team` never sends to a lead.
