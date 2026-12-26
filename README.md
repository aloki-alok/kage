<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/hero-dark.png">
  <img src="docs/brand/hero-light.png" alt="@kage cover for me, and its shadow: Kage set your status, answered 5 of 6 people, and kept 1 refund for your yes" width="100%">
</picture>

[![release](https://img.shields.io/github/v/release/aloki-alok/kage?label=release)](https://github.com/aloki-alok/kage/releases)
[![ci](https://img.shields.io/github/actions/workflow/status/aloki-alok/kage/ci.yml?branch=main&label=ci)](https://github.com/aloki-alok/kage/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-PolyForm%20Noncommercial-blue)](./LICENSE)

Kage is your own Claude Code, reachable from Slack. Tag `@kage` in any thread and a Claude Code session on your machine does the work and answers there, with your setup and your access. You choose who else may tag it: teammates and their agents get a teammate's limits, and a voice caller or a Meet gets a guest's.

Kage runs on your Mac or Linux computer, so your own tools, MCP servers and logins come along, and nothing is hosted for you. Slack is the main door. WhatsApp, email, phone calls, Google Meet, GitHub, SMS, Siri and your Chrome are other doors, and each one stays off until you turn it on.

**Learn more in the [docs](https://aloki-alok.github.io/kage/docs/).**

```
#incidents  ▸ thread
  Priya      checkout is throwing 500s since the 14:05 deploy
  You        @kage what changed in that deploy?
  Kage    🥷 Looking at the deploy diff and the error logs...
  Kage       The 14:05 deploy renamed `order.total` to `order.amount`.
             3 callers still read the old name. Fix is on branch fix/order-amount.
```

## Why people use it

- It answers in the thread where you were asked, so nobody pastes context into a terminal.
- Only you can approve a risky action. Teammates get a teammate's limits, callers and Meet guests get a guest's.
- Slack never has to reach your laptop. Kage opens the connection out to Slack.
- An always-on check can watch something with no model call, and wake Claude only when the output changes.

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
