# 0029. The app acts as the owner, through a listed set of actions

Status: Accepted. Changes step 4 of ADR 0028, where the page could only read.

## Decision

The owner can do everything in the app that they do in Slack or in their terminal: chat with Kage, stop a turn, answer an approval, pause a job, turn a connector on. Slack becomes one connector, not the way in.

1. The page asks the bridge for an action with `POST /api/act/<name>`. `src/core/app-contract.ts` lists every action the app may take. A name not on the list gets 404.
2. The bridge sends a listed action to the hub with the owner key. The page never sees the key, as in ADR 0028.
3. A request to act must carry the session cookie and the loopback Host (ADR 0028), and its `Origin` must be the bridge's own origin. Any other request to act gets 403 and never reaches the hub.
4. A task the owner types in the app is an owner task, with the owner's tools and trust. The guards for teammates, agents and outside text stay as they are (ADR 0004, 0005), because they protect the owner from other people, not from themselves.
5. A chat started in the app is a Mac chat. It has its own session, and its replies show only in the app. When a reply asks a question that waits on the owner, the question also goes on the waiting list, as from a Slack thread, so the list's other readers show it too. A newer question from the app replaces the older one from the app, and never one from Slack. A typed message, an answer on the card or an archive clears it. The once a day limit on asking in a Slack thread does not apply to an app chat, because the owner is there.
6. Reading a chat with `GET /api/chat?key=<key>&after=<bytes>` also goes to the hub with the owner key, not the read token. A transcript holds every thread's private words, and an owner thread's read token must not reach them. The hub masks each saved secret, the owner key and the tokens made from it before the answer leaves. The bridge refuses a read that the browser marks with a `Sec-Fetch-Site` other than `same-origin`.

## Why

The app is meant to replace Slack for the owner, so a page that can only read leaves the work in Slack.

The `Origin` check is what makes a session cookie safe to act with. A browser sends the cookie with any request to 127.0.0.1, even from another program's page on another local port, because a cookie is not scoped by port. That page cannot set its `Origin` to the bridge's origin, so the bridge can tell its own page from any other.

## How it is checked

- `src/core/tests/app-contract.test.ts`: only the listed actions route, and only by POST.
- `src/runtime/tests/app-chat-ask.test.ts`: a question in an app chat waits on the owner, a plain reply does not, and a typed message or an archive clears it.
- `src/runtime/tests/session-link-chat.test.ts` and `src/runtime/tests/chat-page.test.ts`: only the owner key reads a chat, and no secret survives in one.
- `src/runtime/tests/app-bridge.test.ts`: a chat read from another page gets 403. An action without a session, with another `Origin`, or with none gets 401 or 403 and never reaches the hub. A listed action reaches the fake hub with the owner key.
