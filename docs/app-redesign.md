# App redesign: one chat with Kage, one list of everything else

18 December 2026. The product brief for the next version of the Kage app (`app/`), updated to match what was built. Alok approved the direction on 18 Dec. The review gate at the end lists which versions he said yes to.

## The problem

The owner can't tell where anything is. One job shows up in up to three places:

| Place | What is there today |
|---|---|
| Sidebar | The main chat, Threads (app and Slack mixed), Waiting, Automations |
| Right panel | Needs you, Working now, Paused, Spend, a featured card with an illustration |
| Chats | The job's messages land in the main chat or in a thread of its own |

The look copies Grok Bot's shell: a white card on a grey stage, the same Slack tile on every row, a right column. Parts also break:

1. Clicking an older "Ran 1 command" row turns its chevron and shows nothing (`app/screens/ChatBody.tsx:89`, `app/screens/useWorkOpen.ts:7`).
2. Search (⌘K) finds only the first 5 chats, 5 asks and 5 automations, because it cuts before it filters (`app/screens/Palette.tsx:22`).
3. The chat asks the hub every second forever, and again every second after an error (`app/screens/useChatLog.ts:6`).
4. Expanded steps keep only the last 6 with no "N more", and each step's output shows only its first line, cut at 45% width (`ChatBody.tsx:91`, `app/screens/App.module.css:80`).
5. Every picture in the chat, Kage's screenshots included, is a 34 px thumbnail (`app/design/Chat.tsx:16`). Markdown images are not supported. PDFs and other files can't be opened or saved.
6. Every notification plays a sound, says "Kage replied", stacks without grouping and has no buttons (`desktop/src/notifications.m:65`, `app/hub-client/alerts.ts:99`).
7. 15 corner radii, two sidebar heading styles, and a pixel mono font mixed into running text.

## The rules every part follows

1. **One place for each thing.** Kage's chat is pinned on top. Everything else is one list. A thing never shows up in two places.
2. **Kage tells you in its own chat.** A decision arrives as Kage's message, with the answers on it. There is no Needs-you panel and no separate list of asks.
3. **Every part has its waiting, empty and failed states.** Loading looks like the content. Empty says what goes there. A failure sits next to what failed, with a retry. A lost connection backs off and says so.
4. **Nothing is cut without a way to see all of it.** A long title shows in full on hover. Long output opens. "Show all 9 steps", never a silent limit.
5. **Pictures and files are content.** A picture shows at a readable size, up to the column width, with its real shape. Every file opens or saves.
6. **A sound means you're needed.** Only decisions and failures that need the owner make a sound and carry buttons. Everything else is silent and grouped per chat.
7. **One system.** Two corner sizes (12 and 18 px), one spacing scale (4, 8, 12, 16, 24, 32, 48), SF Pro for every word, the system mono only for code. Departure Mono is the one pixel font, and it only stands alone. The type rules below say where. The Kage icon is the only brand mark.
8. **Motion confirms, it never decorates.** A panel moves 8 px in 200 ms with ease-out. Nothing pulses or loops. Reduced motion turns movement into a fade.

## The layout

1. **Window:** a sidebar and the chat. No right panel and no card on a grey stage: the chat is the window.
2. **Sidebar top:** the window controls, then search and new chat as icons. No brand row. The search tooltip names the key for the platform: ⌘K on a Mac, Ctrl+K elsewhere.
3. **Kage tile:** pinned at the top of the list, centered in the sidebar's width. A 104 px wide button holds the Kage mark at 48 px with 12 px corners, and "kage" under it in Departure Mono at 22 px. The spacing is 14 px above the mark, 12 px from the mark to the wordmark's cap top, and 12 px below its ink. The orange badge sits on the mark's top right, 4 px over the corner, with the number of decisions waiting. It is the only place the name and icon appear.
4. **Sidebar width:** 300 px to start. The drag edge on its right resizes it from 240 to 400 px, in even pixels. Dragged left past 180 px it collapses, and dragging out brings it back. ⌃⌘S on a Mac and Ctrl+Alt+S elsewhere hide and show it. The app remembers the width and the collapsed state.
5. **Phones:** below 720 px, and on a sideways touch screen, a bar holds four tabs: Kage, Chats, Needs you and Settings. Settings is a list of sections. A chat, a settings section or the connectors page slides in with a back button. Details, menus and pickers are sheets that rise from the bottom.
6. **Everything else:** one list, newest activity first. App chats, Slack threads, GitHub and checks mix. Each row has a small icon for its kind, a title, a time, and a second line saying where it lives ("In #support", "Runs every hour").
7. **Bold means unread.** No dot on every row.
8. **The chat:** the main chat has no title bar text. Other chats show their title, and details open from it. Messages sit in a centred column of about 700 px, with 36 px between turns. Kage's messages carry no avatar.
9. **Steps:** one quiet line in the body font, such as "Read 1 article and searched the code, 26 s". Opening it shows each step with its result on the line below, in full, and "Show all N steps" when there are more.
10. **Decisions:** a card inside Kage's message: the question, one line on why it can't be undone, and the answers as buttons.
11. **Composer:** one plain box. The plus sits inside on the left. Send is quiet until there is text.
12. **Icons:** one outline set at one stroke weight (Phosphor regular).

## Type rules

Every screen uses the same five SF Pro styles:

| Style | Used for |
|---|---|
| 15/24, 400 | List titles, chat text, form row labels |
| 15/24, 600 | Screen and dialog titles, unread titles, card titles |
| 14/20, 400 | Second lines, descriptions, panel lines, errors |
| 14/20, 500 | Buttons, segmented options, group headings |
| 12/16, 400 | Captions, notes, status pills, key hints |

First run adds one more, its 30/36 semibold title. Inputs use 14 px, and 16 px on touch screens so phones don't zoom.

Departure Mono appears only at 11 or 22 px, and only on its own: the wordmark, row times, the badge, the day line, tab and sidebar counts, the progress bars and the ask card's age. It never sits inside a sentence. The first-run wordmark may use any multiple of 11 px, because the pixel grid draws sharp there. `app/design/tests/fonts.test.ts` lists every place it may appear.

## Components follow shadcn/ui

The app already builds on Radix (`radix-ui` in `app/package.json`), the same primitives shadcn/ui uses. So take shadcn/ui's component designs and states, not its Tailwind setup:

- Button (default, secondary, outline, ghost, destructive; sizes sm, default, icon), DropdownMenu, Dialog, Sheet, Tooltip, Command (for ⌘K), Toast, Tabs, Switch, Input, Textarea, Skeleton, Badge.
- Copy each one's sizes, padding, focus ring (2 px ring with offset), hover, pressed, disabled and loading states, and keyboard behaviour, into the CSS modules in `app/design/`, on the tokens from slice 3.
- No Tailwind and no copied shadcn source files: the app styles with CSS modules, and one styling system stays.
- The ⌘K palette follows shadcn's Command: grouped results, a filter over every item (bug 2), arrow keys and Enter.
- Each component shows in the gallery in every state before a screen uses it.

## The work, in order

Each slice starts with a failing test where there is logic, and ends with a check.

1. **Fix what's broken (bugs 1 to 4).** Red tests first: an older work row opens its steps, the palette finds the 6th chat, polling backs off on errors, expanded steps say how many are hidden. These are bugs, so they can merge without a screenshot review.
2. **One chat, one list.** The sidebar model and the layout above. No right panel.
3. **One system.** Tokens for corners, spacing and fonts in `app/design/tokens.css`, then steps, composer and cards rebuilt on them.
4. **Pictures and files.** Inline pictures with width and height, open and save for every file, a size check before upload, progress while it uploads.
5. **Notifications that matter.** Sound and buttons only for decisions and failures, `threadIdentifier` per chat so banners group, the rest silent.
6. **Kage asks less.** Only one-way decisions reach the owner. This changes Kage's approval rules, not the app, and waits for its own yes from Alok.

## How a slice is checked

- `npm test` and `npm run typecheck` at the root, and `npm run typecheck` in `app/`.
- The design gallery (`app/gallery.html`, fixtures in `app/design/gallery/fixtures.ts`) shows each part in its states: loading, empty, failed, a 60-character title, 200 rows, a 4,000-pixel-wide screenshot. It imports only `app/design/`, as ADR 0028 asks.
- The screen gallery (`app/screens.html`, pages in `app/screens/gallery/`) shows the screens built from those parts, with invented data: settings, connectors, each first-run step, the new-chat and WhatsApp dialogs, the details sheet and the palette. Each has its worst case: a 60-character name, an empty list, an error, a long key and a connector that failed. It lives under `app/screens/` because screens may import `design/`, and design may not import screens.
- Screenshots in light and dark at 1280 by 800 and at 390.

### The audit

`app/design/audit.ts` opens every page of both galleries at 1280 and 390, in light and dark, and measures it. With the dev server on 127.0.0.1:5179, run it from `app/`:

```sh
node design/audit.ts
node design/audit.ts http://127.0.0.1:5179 settings,connectors
```

The second form audits only the pages named. A page is within budget when it has:

- at most 6 SF Pro styles and 2 Departure styles,
- no text under 12 px, and Departure only at 11 or 22 px,
- every padding, margin and gap on the 4 px grid,
- no text clipped without an ellipsis,
- no text within 8 px of a button it isn't part of,
- no more than 10 icons and no sideways scroll,
- the Kage tile centered with its 14, 12 and 12 px spacing, each within 1 px.

It ends with `every screen within budget`, or the count of pages over it, and exits 1 if any page is over.

## Review gate

- Slice 1 is a bug fix: it opens a pull request.
- Slices 2 to 5 change what the owner sees. They stay on the `app-redesign` branch, uncommitted or in local commits, and are not pushed until Alok says yes to the screenshots of that exact version.
- Slice 6 starts only after Alok's yes.

What happened:

| Version | What it changed | Review |
|---|---|---|
| v1 to v3 | The bugs, one list, the tokens, the phone drawer | Reworked in the next version |
| v4 | Centered title, plain row icons, a cleaner list | Approved |
| v5 to v8 | Pictures and files, notifications, the drawer swipe, the drag edge, the Kage tile, Departure back | Reworked in the next version |
| v8.1 | The tile's spacing, the badge on top, Departure kept out of sentences | Approved, pushed at `2e6ca29` |
| v9 | Every screen on the same type set and grid, the screen gallery, the audit on every page | Waiting for review |

## Not in this version

- A new character or mascot.
- Native phone apps. A phone uses the web app in its browser.
- Changes to the hub's routes beyond what a slice needs.
