# App redesign: one chat with Kage, one list of everything else

18 December 2026. The product brief for the next version of the Kage app (`app/`). Alok approved the direction on 18 Dec. Each screen still needs his yes on screenshots before it is committed.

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
7. **One system.** Two corner sizes, one spacing scale (4, 8, 12, 16, 24, 32, 48), SF Pro for words, a mono font only for code. No pixel glyphs or dots in the interface. The Kage icon is the only brand mark.
8. **Motion confirms, it never decorates.** A panel moves 8 px in 200 ms with ease-out. Nothing pulses or loops. Reduced motion turns movement into a fade.

## The layout

Reference mock: https://claude.ai/artifact/23JtcYyYwuL4nD594g527E (private to Alok).

1. **Window:** a sidebar and the chat. No right panel and no card on a grey stage: the chat is the window.
2. **Sidebar top:** the window controls, then search and new chat as icons. No brand row.
3. **Kage row:** pinned first, with the Kage icon and "Kage". It shows "1 decision" when one waits. It is the only place the name and icon appear.
4. **Everything else:** one list, newest activity first. App chats, Slack threads, GitHub and checks mix. Each row has a small icon for its kind, a title, a time, and a second line saying where it lives ("In #support", "Runs every hour").
5. **Bold means unread.** No dot on every row.
6. **The chat:** the main chat has no title bar text. Other chats show their title, and details open from it. Messages sit in a centred column of about 700 px, with 36 px between turns. Kage's messages carry no avatar.
7. **Steps:** one quiet line in the body font, such as "Read 1 article and searched the code, 26 s". Opening it shows each step with its result on the line below, in full, and "Show all N steps" when there are more.
8. **Decisions:** a card inside Kage's message: the question, one line on why it can't be undone, and the answers as buttons.
9. **Composer:** one plain box. The plus sits inside on the left. Send is quiet until there is text.
10. **Icons:** one outline set at one stroke weight (Phosphor regular).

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
- The design gallery (`app/gallery.html`, fixtures in `app/design/gallery/fixtures.ts`) shows each changed component in its states: loading, empty, failed, a 60-character title, 200 rows, a 4,000-pixel-wide screenshot.
- Screenshots in light and dark at 1280 by 800 and at the narrowest window width.

## Review gate

- Slice 1 is a bug fix: it opens a pull request.
- Slices 2 to 5 change what the owner sees. They stay on the `app-redesign` branch, uncommitted or in local commits, and are not pushed until Alok says yes to the screenshots of that exact version.
- Slice 6 starts only after Alok's yes.

## Not in this version

- A new character or mascot.
- Phone layouts.
- Changes to the hub's routes beyond what a slice needs.
