# 0033. Phones connect through Tailscale to a separate listener

Status: Accepted. The rules and the listener are built, the screens are not wired. Amends ADR 0028, where phones waited for a relay.

## Decision

A phone reaches Kage on the owner's own computer over the owner's private Tailscale network. No relay is needed.

`tailscale serve` takes HTTPS on port 8444 and passes each request to a listener of its own on `127.0.0.1`. The loopback app keeps its listener and its rules (ADR 0028, 0029). Port 8444 is not one of the ports [Funnel can listen on](https://tailscale.com/docs/features/tailscale-funnel), so the phone address cannot be made public.

Before any of them, the listener checks that a process running as root opened the connection, as Tailscale's does. It reads `/proc/net/tcp` on Linux and `netstat -anv` on macOS. Where Tailscale runs as the owner (the Mac App Store app, userspace networking) or on any other system, every phone is refused.

The listener then applies four rules in this order. Each is a pure function in `src/core/`.

1. **Who may knock** (`phone-knock.ts`). `Tailscale-User-Login` equals the login of this computer. `Host` is exactly `<computer>.<tailnet>.ts.net:8444`. A request that writes has exactly that `https` origin. A request marked `Tailscale-Funnel-Request` is refused. So is one whose `X-Forwarded-For` is missing or is this computer's own Tailscale address, because a local program can reach the listener through Tailscale too. A tagged computer has no owner login, so it refuses everyone and says why.
2. **Which phone** (`phone-devices.ts`). A paired phone holds a random 32 byte token. Kage stores only its hash. A removed phone, an unknown token and a phone not used for 60 days are refused. A damaged list lets nobody in.
3. **Pairing** (`phone-pairing.ts`). The owner opens a window on the computer. The phone shows a 6 digit number. The owner types it on the computer and presses Allow within 5 minutes of the number showing. Allow lets in the one request that holds that number. The computer is never told the number. The phone collects its token once, by proving it holds the secret it got when it asked. Five wrong numbers close the window. At most 3 phones wait. A window takes no new phone after 30 minutes. A clock that goes back closes it.
4. **What a phone may do** (`phone-actions.ts`). Every action, field, question, request kind and talk step is refused unless listed. A phone cannot add or remove phones, connect accounts, set keys, change options, start, stop or update Kage, or answer a card with "always".

**A paired phone's chat has the owner's tools.** An unlocked, lost phone can ask Kage for anything the owner can, until the owner removes it. The list in rule 4 limits the buttons, not what a person asks for in chat.

### What the listener must do

- Keep the pairing state in one process, and give each step the current time and a cryptographic random source.
- Send the hub only the fields that `phoneMay` returns, never the body the phone sent.
- Take Open, Allow, Refuse, Rename and Remove only from the loopback app, never from a phone, a hub tool or a session.
- Save the device list before it sends the token, in a file only the owner can read.
- Close a removed phone's event stream and end its call.
- Keep every session's file tools away from the list, or a session could add a phone with no Allow.

A phone with no cookie loads the app page and its files with `GET`, so it can show the number, and reaches the two pairing requests. Nothing else opens. The page is public code.

Deny or Remove after Allow stops a phone that has not collected its token. Closing the window does not, because the owner already said yes.

## When Kage is not running

A clean stop removes the route, and the next start opens it again after the same checks. A crash leaves it, and another program that binds the port is then sent the phone's requests, cookie included.

The cookie is of no use to that program: Kage refuses its connections, and refuses what it sends through Tailscale from this computer. The program can still show the phone a page of its own until Kage is back. A sandboxed session started while phones are on gets no local port binding.

A Unix socket target would close that gap, and Kage cannot use one. Serve has `unix:` targets [since 1.94.0](https://github.com/tailscale/tailscale/blob/v1.94.0/ipn/ipnlocal/serve.go), only root may set one [since 1.98.9](https://tailscale.com/security-bulletins#ts-2026-005), and the standalone Mac app [dropped them in 1.106.5](https://tailscale.com/changelog).

## Why

A separate listener means a mistake in the phone rules cannot widen what the computer app accepts, and the computer app's loopback check stays as strict as it is.

Tailscale Serve [fills the identity headers and removes any a client sent](https://tailscale.com/docs/features/tailscale-serve). It sends none for Funnel traffic or for a tagged device. It marks Funnel traffic with [`Tailscale-Funnel-Request`](https://github.com/tailscale/tailscale/blob/71dd0c84df5ff1b85cbe07bf5bdcef1a51b48238/ipn/ipnlocal/serve.go#L1229-L1246), and it keeps the `Host` the phone asked for. It encodes a login with letters outside ASCII, so such a login is refused rather than compared.

A program on the same computer can write these headers itself. That is why the token is still needed, and why only a person at the computer can press Allow.

`SameSite` cookies do not separate two computers of one tailnet, so the exact `Origin` check carries that job.

## How it is checked

`src/runtime/tests/phone-door.test.ts` and `phone-switch.test.ts` send real requests to a running listener with a stand-in `tailscale`. `src/core/tests/phone-knock.test.ts`, `phone-devices.test.ts`, `phone-pairing.test.ts` and `phone-actions.test.ts`. The last one fails when `src/core/app-contract.ts` gains an action, a question, a request kind or a talk step with no decision for phones.
