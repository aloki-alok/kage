# 0028. The app is one web UI, and each platform adds only a thin shell

Status: Accepted. Amended by ADR 0033: phones connect through Tailscale.

## Decision

The Kage app is one web UI in `app/`. Every platform runs that same UI in its own web view. A platform adds a shell and one host file, and never a second UI.

| Folder | Holds | May import |
|---|---|---|
| `app/design/` | Tokens, fonts and parts: marks, buttons, rows, chat lines, panels, overlays, the window layout. It knows nothing about Kage. | `design/` only |
| `app/screens/` | The sidebar, chat, work panel, connect and onboarding screens, put together from `design/` parts. | `design/`, `screens/`, `hub-client/`, `host/`, the contract |
| `app/hub-client/` | The only path from the app to the hub. | `hub-client/`, the contract |
| `app/host/` | Platform calls: notifications, the Dock badge, the clipboard, opening links. `web.ts` serves the browser and Add to Dock. A Tauri file joins it later. | `host/` only |

The app is a client of the running hub, and it reaches the hub through a bridge:

1. `kage app` starts the bridge if it is not running, asks it for a one-time token, and opens the page in the default browser with that token in the URL.
2. The bridge is its own process (`src/runtime/app-bridge.ts`), so a new bridge never restarts the hub. It listens on `127.0.0.1` only and refuses any request whose Host is not that loopback address. Its port is `app.port` when the owner set one, and only that. With none set, it takes the port it used last, then `8798`, then the next free port, never a connector's port.
   - Another account on the same computer may run its own Kage, so a port does not say whose bridge answers. `kage app` asks its bridge over `app.sock` in the Kage folder, and sends the owner's app token nowhere else. Only this account can write in the Kage folder, so only it can make a socket there, and a sandboxed session may not write it. A program that holds a port is never asked who it is.
   - Holding that socket is also the lock: one account has one bridge. A new bridge ends any other bridge of the folder before it listens, so a deleted `app.sock` does not leave two.
   - `kage app` removes the access of other accounts to the Kage folder each time it runs.
   - A bridge that holds the socket and does not answer within 8 seconds is ended. `kage app` ends only a process of this account that holds `app.sock` or writes `app.log`, and whose command runs `src/cli/app.ts`. A process that only reads `app.log` does not count. It asks `lsof` with a 2 second limit, and ends nothing when `lsof` gives no answer. It sends `SIGTERM`, then `SIGKILL` after 2 seconds, because a stopped process does not act on `SIGTERM`.
   - A bridge from before the socket cannot prove itself. The new bridge finds it as a process of this account that writes `app.log` and runs `src/cli/app.ts serve`, ends it with a signal, and sends it nothing. An old bridge has no socket, so if `app.log` was deleted while it ran, it stays until a restart, and Kage takes another port.
3. The bridge trades the one-time token for a session cookie (`HttpOnly`, `SameSite=Strict`). A request with no session, or a used or wrong token, gets 401.
4. The bridge reads the owner key and asks the hub over its socket with the read token made from it. ADR 0029 adds the listed actions the app takes as the owner. The page never sees the key or either token, and it may ask only the questions `src/core/app-contract.ts` lists. Both sides import that file.
5. The bridge serves the built page from `app/dist`, which `npm --prefix app run build` writes.

The stack is React, Vite and TypeScript, pinned to exact versions in `app/package.json`. Radix gives the menus, dialogs and tooltips their keyboard and screen reader behavior. The look lives in `app/design/tokens.css` and CSS Modules, with no utility class framework, so one file changes every color, size and font.

Colors use `light-dark()` under `[data-theme]`. Orange is kept for one meaning: something needs the person.

## Why

One UI means a fix or a new screen reaches every platform at once. Native UIs for Mac, Windows, Linux, iOS and Android would be five codebases that drift apart. A web view shell (Tauri) wraps the same UI for each of them.

The folder rules keep that promise true over time. A screen that calls a platform API directly works on one platform and breaks on the next. A design part that imports Kage code can no longer be reused or shown alone in the gallery.

The owner key proves a command came from the owner's terminal (ADR 0006). A page holds whatever scripts it loads, so the key stays in the hub, behind the bridge.

Over http, a browser sends the session cookie to every port on 127.0.0.1, because it cannot scope a cookie by port. We accept this: the cookie lets a page only read. The owner key signs every session, so a new key ends all of them at once:

1. Run `kage app stop`, then `kage stop`. Both prove the owner with the old key, so they must run before the key is gone. `kage stop` waits for running turns to end.
2. Delete `owner.key`, then run `kage start`. Kage makes a new key at start, and a new key closes Kage's own sessions that are still open.
3. Run `kage app` to open the app with the new key.

Phones reach the hub through Tailscale (ADR 0033). The contract is plain HTTP plus one event stream, so a relay can carry it later without a change to the app.

## How it is checked

- `tests/structure.test.ts`, "the app keeps one UI for every platform": the import table above, no platform API outside `host/` and `hub-client/`, no Tauri package outside `host/`, and `hub-client/` never touches notifications or `navigator`.
- `app/design/tests/contrast.test.ts`: every text and mark pair the parts use meets 4.5:1 for text and 3:1 for marks, in light and dark.
- `app/gallery.html` renders every part in every state (needs you, done, long text, empty, loading, offline), in light and dark.
