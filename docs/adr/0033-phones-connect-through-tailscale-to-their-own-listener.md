# 0033. Phones connect through Tailscale to a separate listener

Status: Accepted. The rules and the listener are built, the screens are not wired. Amends ADR 0028, where phones waited for a relay.

## Decision

A phone reaches Kage on the owner's own computer over the owner's private Tailscale network. No relay is needed.

`tailscale serve` takes HTTPS on port 8444 and passes each request to a listener of its own on `127.0.0.1`. The loopback app keeps its listener and its rules (ADR 0028, 0029). Port 8444 is not one of the ports [Funnel can listen on](https://tailscale.com/docs/features/tailscale-funnel), so the phone address cannot be made public.

The listener applies four rules in this order. Each is a pure function in `src/core/`.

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

## Three rules for turning phones on and off

`phone-switch.ts` keeps one value, what the owner asked for. Only On and Off set it. It keeps two facts: whether it holds the port, and on which accounts it made a route. A recorded route counts as up until Kage sees it gone.

1. A phone gets an answer only when the owner asked for On, the last check succeeded and the request was saved.
2. Kage does not let go of the port while the route may be up. The one exception is the process ending. A clean stop first tries to remove the route, for at most 4 seconds. The next start takes the port and repairs what is left.
3. What the owner reads says why a phone gets no answer.

`src/runtime/tests/phone-table.test.ts` holds the state table. It also runs random sequences of events and failures against the three rules.

- Phones turn on only when Tailscale uses its network device. In userspace mode, any member of the tailnet reaches a local port directly.
- A TCP forward to the port skips the identity headers, so phones stay off while one exists.
- While phones are wanted, Kage checks every minute, and every 3 seconds after a failure. It also checks when the phone settings open. A forward or a userspace switch that appears is seen at the next check, not at once. A request still needs a paired token.
- Off refuses phones at once. The listener stays and answers only that phones are off, until the route is gone.
- When the port cannot be opened, Kage tries to remove its own route and says why.
- A failed On stays asked for and is tried again, until the owner presses Off. A save that fails is the exception: then phones stay off.
- A record of the request that cannot be read opens nothing. Kage treats it as Off with a route that may be left.
- A renamed computer gets a new address. Kage keeps the name that phones opened under, compares it at each opening, and names the new address until a phone is added again.

## One port per Kage, and one record per account

- Kage picks a local port once and keeps it in `phones.on`. It tries 8799 first, then spares, then any free port. It skips a port that a route already leads to, and the ports other parts of Kage reserve.
- A route on 8444 that leads to another port is not this Kage's. Kage never changes or removes it, and says that something else, perhaps another Kage, uses that port. Only one Kage on a computer can have phones on.
- Tailscale keeps serve settings for each account profile: the state key is [`_serve/<profile>`](https://github.com/tailscale/tailscale/blob/27047635f237d1f3e0b08c0f487674757f30d2f7/ipn/serve.go#L30-L32), and the daemon [reloads it for the current profile](https://github.com/tailscale/tailscale/blob/27047635f237d1f3e0b08c0f487674757f30d2f7/ipn/ipnlocal/serve.go#L1687-L1697). So a route can be out of sight and come back.
- Kage records the account and computer name before it makes a route. While Tailscale shows another account, or none, Kage holds the port shut, also after a restart. When the account is back, Kage removes the route and lets go.
- If that account never comes back, Kage keeps holding one local port and says why in phone settings, with no alert. Sandboxed sessions get no local port binding for as long. Turning phones on under the new account works.
- [Logging out deletes the profile](https://github.com/tailscale/tailscale/blob/27047635f237d1f3e0b08c0f487674757f30d2f7/ipn/ipnlocal/local.go#L7192), so its route does not come back. Kage learns that only when it sees the same account and tailnet again.
- While Kage holds the port, it removes any route that leads there, under whichever account is signed in.
- On answers within 10 seconds and the settings page within about one, also when Tailscale hangs. The work goes on.

## What a phone is told

The owner's phone gets a code and one sentence for: Tailscale is not ready, another Tailscale account, phones are off, phones are not working, the list is damaged. Another account gets only that it is another account. Everything else is refused with no reason.

## What is left open

- **Another user account on the same computer** can connect to the listener and write the headers itself. It still needs a paired token, or the owner typing its number.
- **An unsandboxed program run by the owner** already has the owner's access.
- **A crash, or a stop that cannot remove the route,** leaves it. Another program that binds the port is then sent the phone's requests, cookie included, and can replay the cookie. A sandboxed session started while phones are on, or while a route may be left, gets no local port binding. A session started earlier keeps the binding it had.
- **A stop while Tailscale is still opening the route** kills that command and then removes the route. Tailscale may still apply the command afterwards. Kage records that a route may be left, and the next start removes it.
- **Another program holds the port at start.** Kage cannot hold it. It tries to remove its route. If it cannot, it says the old address may still reach that program.
- **A second Kage takes the port of a crashed one.** This needs a crash, a route removed by hand, a second Kage that then takes the same port, and a restart of the first. The first Kage removes the second one's route once, because its record says it made that route. Then it drops the record, takes another local port and opens 8444 again within seconds. The second Kage keeps its phones shut and says that something else holds 8444. The first Kage could leave alone a route to a program that answers like a phone listener. Any program can answer that way, and it would then be sent the phone's requests, cookie included. `phone-two-kages.test.ts` shows the case.
- **The account changes twice while one serve command runs,** or changes once while Tailscale cannot be read. A route can then stay under an account that Kage never recorded. Kage removes it the next time it sees that account while it holds the port.
- **A damaged `phones.on`** loses the port and the accounts. Kage cannot tell which route was its own, so a route to the old port can stay.

Kage does not check which process opened a connection. On macOS `netstat` started by Node prints nothing, and the check refused the Mac App Store Tailscale.

A Unix socket target would close the crash gap, and Kage cannot use one. Serve has `unix:` targets [since 1.94.0](https://github.com/tailscale/tailscale/blob/v1.94.0/ipn/ipnlocal/serve.go), only root may set one [since 1.98.9](https://tailscale.com/security-bulletins#ts-2026-005), and the standalone Mac app [dropped them in 1.106.5](https://tailscale.com/changelog).

## Why

A separate listener means a mistake in the phone rules cannot widen what the computer app accepts, and the computer app's loopback check stays as strict as it is.

Tailscale Serve [fills the identity headers and removes any a client sent](https://tailscale.com/docs/features/tailscale-serve). It sends none for Funnel traffic or for a tagged device. It marks Funnel traffic with [`Tailscale-Funnel-Request`](https://github.com/tailscale/tailscale/blob/71dd0c84df5ff1b85cbe07bf5bdcef1a51b48238/ipn/ipnlocal/serve.go#L1229-L1246), and it keeps the `Host` the phone asked for. It encodes a login with letters outside ASCII, so such a login is refused rather than compared.

A program on the same computer can write these headers itself. That is why the token is still needed, and why only a person at the computer can press Allow.

`SameSite` cookies do not separate two computers of one tailnet, so the exact `Origin` check carries that job.

## How it is checked

`src/runtime/tests/phone-door.test.ts`, `phone-switch.test.ts`, `phone-faults.test.ts` and `phone-owners.test.ts` send real requests to a running listener with a stand-in `tailscale`. `src/core/tests/phone-knock.test.ts`, `phone-devices.test.ts`, `phone-pairing.test.ts` and `phone-actions.test.ts`. The last one fails when `src/core/app-contract.ts` gains an action, a question, a request kind or a talk step with no decision for phones.
