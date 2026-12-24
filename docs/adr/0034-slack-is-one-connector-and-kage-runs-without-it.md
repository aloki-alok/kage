# 0034. Slack is one connector, and Kage runs without it

Status: Accepted.

## Decision

The hub starts with no Slack token. The owner then talks to Kage in the Kage app, and adds Slack later when they want it.

1. The hub picks the Slack side once, at start (`src/hub/slack-side.ts`). The rest of the hub gets the same shape either way. `connectSlack` returns it, and `src/connectors/slack/absent.ts` builds it with no Slack.
2. No Slack token at all means Slack is not set up. Some tokens, or tokens that Slack refuses, mean Slack is off: Kage runs, and the app and `kage doctor` show the reason. A network fault is neither. The hub fails and tries again, as before. When a `secrets.json` command for a Slack token fails, Kage runs without Slack, runs the command again by itself, and restarts at a quiet moment once it answers.
3. With no Slack, what is for the owner goes to the app, or to WhatsApp when the owner chose it and it is on. Every other Slack call fails with a sentence that a session can read. Sessions do not get the tools that only work in Slack.
4. With no Slack, the owner is the person at this computer, proved by the owner key. The local ids hold a colon (`local:owner`), so no Slack user, email address, GitHub login or phone number can equal them.
5. The main chat has a local id until Slack arrives. At the first start with Slack, the hub moves the main chat and its open questions to the real DM. The move is safe to run twice.
6. A kagelet made with no Slack reports in its own app chat (`kage:app/<name>`), and stays there after Slack arrives.
7. Kage still needs a `config.json` with `"version": 1`. `kage setup` writes it, and the hub does not invent one.

## Why

A person who installs the app has no reason to create a Slack app before they see Kage answer. One seam keeps the hub free of a second code path for every feature.

A silent fallback would be worse than a crash for a person who has Slack, because they would wait for messages that never come. So only a clear refusal of a token turns Slack off, and the reason shows in two places.

## How it is checked

- `node tests/no-slack-run.ts` runs the real hub with a fake `claude` and a fake Slack, and prints one line per step. It adds Slack, removes it, then refuses the app token.
- `src/hub/tests/slack-side.test.ts` covers the three cases and the move of the main chat.
- `src/core/tests/slack-setup.test.ts` checks that no Slack sender can hold a local id.
