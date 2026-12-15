# 0031. Kage carries on a conversation as the owner, in a place the owner names

Status: Accepted. In a followed place only, it replaces the line "Guests, Slack Connect people, bots and shared channels never get an answer" in ADR 0022, for people. Bots still never get an answer.

## Decision

1. The owner can ask Kage to carry on a conversation for them in one Slack thread, one DM or one group DM. Kage then hears each message there with no tag, and answers from the owner's account with the Kage footer. Only a message the owner typed can start this, with the `follow_thread` tool. A teammate, an agent, a job or a kagelet cannot. (`src/core/gate.ts` `askedByOwner`, `src/runtime/tools/follow-tools.ts`)
2. A whole channel is refused, because everyone in it would become a person Kage answers as the owner. The owner names a thread in it. (`src/connectors/slack/follow.ts`)
3. A follow always ends: at the time the owner gives, after 24 hours if they give none, after 30 messages, when the owner says so, or when the owner types in the place without a tag. Kage tells the owner in one line each time it ends on its own. (`src/core/follow.ts` `decideFollow`)
4. A listed teammate's message there runs at the teammate's trust, as if they had tagged `@kage`. Anyone else is a `guest`, the lowest kind of sender. A guest's task gets the reply tool and nothing else: no file, shell, web, memory, posting or approval card. (`src/core/gate.ts` `senderOf`, `src/core/guards.ts` `guestToolRefusal`)
5. Each reply to anyone but the owner passes the secret check, then a guard model that must answer exactly `SEND`. A held reply goes to the owner with the reason, and nothing is posted. An error or a missing guard holds the reply. After the guard, Kage checks again that the follow is live, so an owner who takes over stops a reply that is already being written. (`src/connectors/slack/follow.ts` `clear`)
6. Reactions, pause notices, failure notes and block notes never go to a followed place. The people there see only the replies. What needs the owner goes to the owner's DM. (`src/hub/router.ts` `postNotice`)
7. In a followed place, `reply` is the only tool that posts. Files, canvases, issue links and schedules are refused there, because the guard reads words only. (`src/runtime/followed-place.ts`)
8. The owner may name the thread they ask in. Kage then confirms in the owner's DM, so the other people never read the setup.

## Why

The owner is the only person who can allow Kage to speak as them, and they asked for it in a named place. Refusing there protects nobody. The risk is in what the other people type, because their words reach a model that can post as the owner. So the rights follow the person who typed, not the owner who started the follow, and the guard reads each reply before it goes out.

A guest gets less than an agent, because an agent may read files on the owner's machine and a guest has no reason to.

## Limits

Kage cannot prove that the owner meant the exact place the model passes to the tool. The gate proves that the owner typed the message that led to the call. The tool's answer links the place, so a wrong one shows at once.

## How it is checked

`src/core/tests/follow.test.ts` checks when a message is answered, and each way a follow ends. `src/core/tests/guards.test.ts` checks that a guest's task is refused every tool but reply. `src/connectors/slack/tests/follow.test.ts` checks that an untagged message reaches the hub as the right kind of sender, that no reaction is added, and that a reply is held when the guard errors. `src/runtime/tests/kage-tools.test.ts` checks that a reply goes out from the owner's account, and that only the owner's own message can start a follow.
