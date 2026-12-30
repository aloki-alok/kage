```mermaid
sequenceDiagram
    participant Session as Owner's Kage session
    participant Hub
    participant Extension as Chrome extension
    participant DM as Owner's private DM
    Session->>Hub: List, read, capture, or inspect controls
    Hub->>Extension: Local authenticated command
    Extension-->>Hub: Page data
    Session->>Hub: One step
    opt The step cannot be undone, or sends something you did not ask for
        Hub->>DM: Site, control, and optional picture
        DM-->>Hub: Yes or no
    end
    Hub->>Extension: Act only if site and control still match
```

# Kage in Chrome

Kage connects to the owner's browser through a local extension. A shared token authenticates the extension to the hub.

Only the owner's own tasks can use browser tools. Teammates, agents, callers, and kagelets cannot reach them.

Kage can list tabs, read page text, capture the front tab, and inspect controls. Page words always arrive as data.

Only web pages are readable. The block list also excludes every subdomain of a blocked site.

Most steps run at once: a click, a typed value, a key press, a new address or a new tab. A private approval card comes first when a step cannot be undone, such as paying, deleting, changing access, going public, merging or deploying. A send or post you did not ask for waits for a card too.

The card names the real site and the control's current page label. A front tab can also provide a picture.

Kage checks the site and selected control again after approval. A change to either cancels the action.

Run `kage connector on browser` to set it up: it opens Chrome's Extensions page and prints each click. See [the settings reference](../settings.md) for browser policy.
