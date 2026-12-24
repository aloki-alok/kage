# 0030. While the owner is away, a teammate's question goes to a real Kage session

Status: Accepted. Replaces the line "The AFK stand-in never starts a session" in ADR 0022.

## Decision

1. While the owner is away, Jev or the stand-in model still sorts each message to the owner by urgency. A low message gets a note and no answer. A P0 still phones the owner, with the same limits.
2. Any other message from a listed teammate, in a channel where the Kage bot is a member, starts a normal Kage task for that teammate. It runs at the teammate's trust, as if they had tagged `@kage`. One thread starts at most 5 such tasks while the owner is away, the same cap the stand-in had for its replies. If the hand-off fails, the stand-in takes the message. (`src/connectors/slack/connect.ts` `awayHandOff`, `src/connectors/slack/afk.ts` `handedOff`)
3. The task carries a brief from Kage: the owner is away until a time, Kage speaks as itself, it answers only what it can check, and it never promises a price, a date, a deploy or a decision. If the question needs the owner, the reply says so in one line and puts Kage's drafted answer on the owner's waiting list. (`src/core/afk.ts` `awayBrief`)
4. A DM to the owner, a group DM, a person who is not a listed teammate, and anyone outside the team keep the read-only stand-in of ADR 0022. It posts only a reply its model wrote and the guard passed. The fixed reply ("I noted this") is gone, so a message the stand-in cannot help with gets no post.

## Why

The old stand-in answered most messages with a fixed line, and ran a model only for a lookup. Teammates got "the owner is away" instead of help, even for a question Kage answers in seconds when tagged.

A session is safe here because it gives the teammate nothing new: the same teammate can tag `@kage` in the same thread and get the same session, at the same trust. The brief only narrows what Kage says. The read-only stand-in stays for people Kage would not take a task from, and for DMs, where the bot cannot post.

## How it is checked

`src/connectors/slack/tests/afk.test.ts` checks that a teammate's question goes to a session with the brief, that a low message starts none, and that nothing is posted when no session takes the message. `src/connectors/slack/tests/connect.test.ts` checks that a listed teammate's question reaches the hub as a task with the brief, and that an unlisted person's does not.
