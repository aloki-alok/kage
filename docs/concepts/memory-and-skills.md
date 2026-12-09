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

The dream also saves how you answered teammates, again only from your own words. When Kage drafts an answer for you, it follows the saved reply that fits, and your inbox shows that reply under the draft.

Kage snapshots its memory before each dream. An undo restores that snapshot and archives the replaced state.

The owner's memory is a separate source. The dream can inspect it for conflicts, but cannot change it.

Shipped skills hold lessons that apply to every owner. The repository plugin loads them into every session.

Only a hub with repository push access can propose a shared skill change. A person still must merge the proposal.

Shared lessons must exclude names, ids, dates, quotes, emails, and personal paths. Local lessons stay local.
