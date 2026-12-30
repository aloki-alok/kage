```mermaid
flowchart TD
    Threads[Daily thread transcripts] --> Dream[Nightly dream]
    Dream --> Local[Kage's local memory]
    Dream --> Check{Lesson applies everywhere?}
    Check -->|No| Local
    Check -->|Yes, hub has repository push access| PR[Skill change in a reviewable PR]
    Skills[Shipped skills] --> Sessions[Every Kage session]
    Local --> Sessions
    Owner[Owner memory] -->|Read only checks| Dream
```

# Memory and skills

Kage keeps its own local memory. Claude Code loads that memory into Kage sessions automatically.

The nightly dream reads recent thread transcripts only while every session is quiet. It saves lasting lessons and tidies duplicates.

The dream also notes what you said you would do later, such as "I'll check the deploy tomorrow". Only your own words in a thread count, never a teammate's. Your daily note names each promise on the day it is due.

## Your private thoughts

Drop a thought, an idea or a to-do in your private chat with Kage. Kage saves it in your words, answers "Saved." and asks nothing. If your words name a day, it comes back in your daily note that day. Otherwise it stays quiet until you ask for it.

Thoughts stay on this computer. The Claude session you talk to reads them, and teammates, kagelets and the nightly dream have no tool for them. Kage never copies one to memory, an issue or a board unless you ask. It refuses to save a text that looks like a password or key.

## How the dream learns from your answers

The dream also saves how you answered teammates, again only from your own words. When Kage drafts an answer for you, it follows the saved reply that fits, and your inbox shows that reply under the draft.

Kage snapshots its memory before each dream. An undo restores that snapshot and archives the replaced state.

The owner's memory is a separate source. The dream can inspect it for conflicts, but cannot change it.

Shipped skills hold lessons that apply to every owner. The repository plugin loads them into every session.

Only a hub with repository push access can propose a shared skill change. A person still must merge the proposal.

Shared lessons must exclude names, ids, dates, quotes, emails, and personal paths. Local lessons stay local.

## What Kage knows about you

Kage keeps one owner profile: your name, home, phone, time zone, language, how you like replies, who you work with, and the names and words you use. Each fact records where it came from (you said it, your Slack profile, your linked WhatsApp, this Mac, or learned) and when. Kage fills what it can read before it asks, and never asks for a fact it already has. A fact you state always beats one Kage read.

Voice calls use the names and words to read what the speech reader misheard. The list grows when you correct a name in a call, when a session saves one and in the nightly dream. It keeps the newest 80. Forget clears the whole list.

Every session gets a short block with these facts. It lists what is still unknown and tells the session not to assume it. A session saves a new fact with the `owner_profile` tool, and the nightly dream adds learned ones.

Kage also learns when you work, from the hours you reply on Slack and WhatsApp. After 20 replies it knows your window. A non-urgent line to you waits until the window opens, and an incident (a P0 call, a production failure) goes out at once. The nightly dream runs outside the window. Until Kage has learned hours, nothing waits.
