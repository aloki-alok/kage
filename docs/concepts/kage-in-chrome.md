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

Kage can list tabs, read page text, take a picture of a tab, and inspect controls. Page words always arrive as data.

## Kage works behind you

Kage uses your own Chrome profile, so your sign-ins work. It opens its tabs in the background, in a group named Kage, and your tab stays in front. When a page opens another tab or a dialog, Kage gives you your tab back at once. It never sends one of your own tabs to another address: it opens a new one. It can close only the tabs it opened.

A background page normally stops drawing. Kage keeps its tab drawing for 90 seconds after each step through Chrome's debugger, so Chrome shows a bar that says Kage is debugging the browser. Press **Cancel** on that bar to stop Kage: every browser step fails for the next minute, and Kage asks you before it goes on.

A page dialog, such as "Are you sure?", reaches Kage as text. Kage can dismiss it, but accepting it waits for your yes on a card, because the words often do not say what they do. A plain notice, with only an OK button, needs no card.

A sign-in window that a site opens as a separate window can still come to the front.

Only web pages are readable. The block list also excludes every subdomain of a blocked site.

Most steps run at once: a click, a typed value, a key press, a new address or a new tab. A private approval card comes first when a step cannot be undone, such as paying, deleting, changing access, going public, merging or deploying. A send or post you did not ask for waits for a card too.

The card names the real site and the control's current page label, with a picture of the control when Chrome can take one.

Kage checks the site and selected control again after approval. A change to either cancels the action.

Kage can fill a form in one go: several clicks, typed values and keys in one call. Each step still passes the same checks and can still wait for your yes. The rest stop when the tab moves to another page, a control changes its name, or you say no.

Run `kage connector on browser` to set it up: it opens Chrome's Extensions page and prints each click. See [the settings reference](../settings.md) for browser policy.
