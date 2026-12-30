<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/hero-dark.png">
  <img src="docs/brand/hero-light.png" alt="@kage cover for me, and its shadow: Kage set your status, answered 5 of 6 people, and kept 1 refund for your yes" width="100%">
</picture>

[![release](https://img.shields.io/github/v/release/aloki-alok/kage?label=release)](https://github.com/aloki-alok/kage/releases)
[![ci](https://img.shields.io/github/actions/workflow/status/aloki-alok/kage/ci.yml?branch=main&label=ci)](https://github.com/aloki-alok/kage/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-PolyForm%20Noncommercial-blue)](./LICENSE)

**Kage is a self-hosted AI assistant that runs your own Claude Code from Slack.** Tag `@kage` in any thread, and a Claude Code session on your Mac or Linux computer does the work and answers there, with your setup and your access.

Your own tools, MCP servers, skills and logins come along, and nothing is hosted for you. You choose who else may tag it: teammates and their agents get a teammate's limits, and a phone caller or a Google Meet gets a guest's.

**Learn more in the [docs](https://aloki-alok.github.io/kage/docs/).**

```
#incidents  ▸ thread
  Priya      checkout is throwing 500s since the 14:05 deploy
  You        @kage what changed in that deploy?
  Kage    🥷 Looking at the deploy diff and the error logs...
  Kage       The 14:05 deploy renamed `order.total` to `order.amount`.
             3 callers still read the old name. Fix is on branch fix/order-amount.
```

## What it can do

- **Work where you asked.** It reads the thread, your code and your logs, then answers there. Each thread keeps its own session, even after a restart.
- **Wait for your yes.** A risky step shows up as a card in your DM, and you can answer from your phone. Only you can approve. For small questions, you can [write your own rules](docs/settings.md#slack-and-identity) for what it settles alone. Approval cards still come to you.
- **Speak for you.** Ask it to post somewhere, or to carry on one conversation. Turn on [away mode](docs/concepts/afk-mode.md), and it covers your mentions.
- **Run on a schedule.** "Check the deploy every 30 minutes" works. A check can watch a command with no model call and wake Claude only when the output changes. [Kagelets](docs/concepts/kagelets.md) are named jobs with their own tools.
- **Remember.** It keeps [local memory](docs/concepts/memory-and-skills.md) of your corrections and promises, and sends a daily note of what waits on you. Drop a [private thought](docs/concepts/memory-and-skills.md) in your chat with it, and it saves it and asks nothing back.
- **Use your browser, screen and mail.** It reads and clicks in [Chrome](docs/concepts/kage-in-chrome.md) once you add the extension. On a Mac, it can also [see and record your screen](docs/using-kage.md#let-it-see-and-record-your-screen-macos) and work your apps. With your own Google OAuth app, it [reads Gmail and Calendar](docs/settings.md#read-gmail-and-calendar-and-watch-for-mail-that-needs-you).

## Where you can reach it

Slack and the Kage app are the main places. The others need their own setup first.

| Place | What you do there | What it needs |
|---|---|---|
| [Slack](docs/using-kage.md#use-it) | Tag `@kage` in a thread, or DM it | A Slack app you create during setup, and no public address |
| [Kage app](docs/using-kage.md#use-it-without-slack) | Chat without Slack | The Mac app, or `kage app` in your browser |
| [Voice talk](docs/talk.md) | Talk to it out loud | The app on macOS 26 or newer |
| [Siri](docs/siri.md) | "Hey Siri, ask Kage" | Tailscale on your Mac and iPhone |
| [WhatsApp](docs/concepts/whatsapp.md) | Tag it in a chat, or hand it a chat for an hour | An unofficial bridge in Docker. WhatsApp can ban the number |
| [Email](docs/concepts/email.md) | Mail it. It always gets teammate limits | Your own Amazon SES address |
| [Phone calls](docs/concepts/voice-and-calls.md) | Callers get an answer. A call Kage places to you can do more | Your own voice agent or dialer |
| [Google Meet](meetbot/README.md) | It joins, answers to its name and sends notes | The meeting bot |
| [GitHub](docs/using-kage.md#let-people-tag-kage-on-github) | Tag it on an issue or pull request | Your own GitHub App and Tailscale Funnel |
| [SMS](docs/settings.md#sms) | Send text campaigns to US numbers after your yes | A Telnyx or Twilio account |

A separate [Meta bot](metabot/README.md) can answer a business's Facebook Page and Instagram messages. It never reaches your Kage.

## Get started

**On a Mac with an Apple chip,** [download Kage for Mac](https://github.com/aloki-alok/kage/releases/tag/mac-app) (macOS 13 or newer, early build). It brings everything it needs, and you sign in to Claude inside it. macOS warns you the first time, and the download page shows what to click.

**On Linux, an Intel Mac or a server,** use the terminal. You need Node 22.18 or newer, and [Claude Code](https://code.claude.com/docs/en/quickstart) logged in.

1. Install Kage:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/aloki-alok/kage/main/install.sh | bash
   ```
2. Follow the setup. It opens your Slack app with everything filled in. You click **Create** and **Allow**, then paste three tokens into the terminal. To start without Slack, press `s`.
3. Tag `@kage` in any Slack thread. Without Slack, run `kage app` and write in the main chat.

Or let a coding agent do it. Paste this into Claude Code, and it stops only for the clicks a person has to make:

```text
Set up Kage for me: run curl -fsSL https://raw.githubusercontent.com/aloki-alok/kage/main/install.sh | bash and follow what it prints.
```

If something is off, run `kage doctor`. It names the fix.

## Docs

- [How Kage works](https://aloki-alok.github.io/kage/docs/): one page per part, each with a diagram.
- [Use Kage day to day](docs/using-kage.md): commands, kagelets, teammates, security and troubleshooting.
- [Settings](docs/settings.md): every setting and its default.
- [Kage on alokranjan.me](https://alokranjan.me/projects/kage/)

## Get help

1. Run `kage doctor`. It checks your setup and names the fix for each problem.
2. Look up what you see in [Troubleshooting](docs/using-kage.md#troubleshooting).
3. Still stuck? Ask in [Q&A](https://github.com/aloki-alok/kage/discussions/categories/q-a), or [report a bug](https://github.com/aloki-alok/kage/issues/new/choose). Both are public, so leave out messages, names and tokens.

To take Kage off your computer, follow [Remove Kage](docs/using-kage.md#remove-kage).

To change the code, start with [CONTRIBUTING.md](CONTRIBUTING.md). Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

Free for personal, research, hobby and other noncommercial use, under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use needs a separate license: open an issue to ask.

Releases before this change stay under MIT, and so do the files listed in [LICENSE-MIT](LICENSE-MIT).

The source is public, but this is not an open-source license.
