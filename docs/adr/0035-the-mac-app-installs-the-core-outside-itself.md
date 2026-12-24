# 0035. The Mac app installs the core outside itself

Status: Accepted.

## Decision

The Mac app is the installer. A person opens it, and Kage runs. The window can close and the app can go, and Kage keeps running.

1. A terminal install wins. A usable checkout, a service that runs another folder, or a hub that already answers with no core of ours means the app installs nothing and behaves as before.
2. The app installs nothing from a disk image or from the read-only copy macOS makes of a new download. It asks the person to move Kage to Applications.
3. The core lives in `~/Library/Application Support/Kage/versions/<version>/`: the code, the packages, Node and the app page. `current` links to the one in use. The service runs `current`, never a path inside `Kage.app`.
4. The copy is an APFS clone under a temporary name. Kage checks every file and size against a list taken from the app, renames the folder, then moves `current`. A crash or a full disk leaves no half version in use, and the next open finishes the job.
5. Each open checks the installed core against its list. A damaged core is copied again, and a missing or stopped service is set up or started.
6. The app writes `config.json` with `"version": 1` only when no settings exist. It never changes a file that exists.
7. A newer app keeps an older healthy core running, and writes both versions to `waiting-version.json`. Updates are a later step.
8. Kage finds Claude Code on the PATH first, else the program inside the Agent SDK packages (`src/runtime/claude-bin.ts`). It does not change that program.
9. No session may write to `Application Support/Kage`, so none can point `current` at its own code.

## Why

macOS can run a new download from a random read-only place, so a service must not point into the app. An update also needs the old version beside the new one, to go back.

The check is a list of files and sizes, not a trial start. A trial start needs a second hub, and two hubs must never run. It also misses a file that only a later task loads. The list does not catch a change that keeps the size. The real start is the second check: the hub must answer.

## How it is checked

- `tests/core-install.test.ts` runs the install on fake folders with a fake `launchctl` and `systemctl`.
- `tests/desktop-install.test.ts` takes an empty home to a real hub that answers, on Linux, with a fake `claude` inside the packages.
