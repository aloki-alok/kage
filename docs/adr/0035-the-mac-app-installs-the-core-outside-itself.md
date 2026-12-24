# 0035. The Mac app installs the core outside itself

Status: Accepted.

## Decision

The Mac app is the installer. A person opens it, and Kage runs. The window can close and the app can go, and Kage keeps running.

1. The app decides who owns the Kage on this computer, in one place (`src/core/ownership.ts`), and says one of four things.
   - Ours: `current` points into our folder, or our own record says a first install was started. The app installs or repairs.
   - Someone else's: a usable checkout, a service file that is not ours and whose `hub.ts` is there or cannot be read, or a hub that answers with no service of ours. The app installs nothing and touches no service file.
   - Unclear: settings or chats exist, and nothing above fits. The app asks the person: "Try again" or "Use this app". "Use this app" keeps the settings and chats. It never starts a second hub while one holds the lock.
   - Unclear too: a service file whose folder is missing (an unplugged disk or a deleted folder), with no checkout and no hub that answers. After "Use this app", the app keeps a copy of that file in `replaced-services`, then removes the service and sets up its own.
   - None: the app installs.
2. The app installs nothing from a disk image or from the read-only copy macOS makes of a new download. It asks the person to move Kage to Applications.
3. The core lives in `~/Library/Application Support/Kage/versions/<version>/`: the code, the packages, Node and the app page. `current` links to the one in use. The service runs `current`, never a path inside `Kage.app`.
4. The copy is an APFS clone under a temporary name. Kage checks every file and size against a list taken from the app, renames the folder, then moves `current`. A crash or a full disk leaves no half version in use, and the next open finishes the job.
5. Each open checks the installed core: every file, size and right to run. A damaged core is copied again, and a missing or stopped service is set up or started. A core that looks whole but does not come up is copied again once. Nothing is replaced under a hub that answers or holds the lock. A silent hub of our own service gets one restart. After a rename, the service moves to the new name. A second open waits for the first and takes its failure.
   - `service.sh` writes a service file to a temporary name, checks its last line, then renames it.
   - An empty or cut service file under our name is ours to repair when `current` or our record exists.
   - If the settings cannot be read, no service changes, because the service name comes from them.
6. The app writes `config.json` with `"version": 1` only when no settings exist. It never changes a file that exists.
7. A newer app keeps an older healthy core running, and writes both versions to `waiting-version.json`. Updates are a later step. An older app never replaces a newer core. If the newer core is damaged, it says "Get the newest Kage app".
8. Kage finds Claude Code on the PATH first, else the program inside the Agent SDK packages (`src/runtime/claude-bin.ts`). It does not change that program.
9. Sessions are refused when a file tool writes under `Application Support/Kage`, or a shell command names that folder from a home path. With the sandbox on, the system also refuses the write. With the sandbox off, this is the same kind of check as for `owner.key`: it reads the command text. A command that reaches the folder another way (a `cd` first, a variable, a script) is not caught.

## Why

macOS can run a new download from a random read-only place, so a service must not point into the app. An update also needs the old version beside the new one, to go back.

The check is a list of files, sizes and rights to run, not a trial start. A trial start needs a second hub, and two hubs must never run. It also misses a file that only a later task loads. The list does not catch a change that keeps the size. The real start is the second check: if the hub does not answer, the app copies the core again once.

## How it is checked

- `tests/install-states.test.ts` is the table of states: what each press shows and what changes on disk.
- `tests/core-install.test.ts` runs the install on fake folders with a fake `launchctl` and `systemctl`.
- `tests/desktop-install.test.ts` takes an empty home to a real hub that answers, on Linux, with a fake `claude` inside the packages.
