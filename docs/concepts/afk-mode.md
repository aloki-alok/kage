```mermaid
flowchart TD
    Away[Owner says they are away] --> Watch[Watch mentions and direct messages]
    Watch --> Triage[Classify urgency and keep a note]
    Triage -->|Low| Quiet[Note only]
    Triage -->|P0| Call[Phone and notify the owner]
    Triage -->|Listed teammate, in a channel| Session[Kage session at the teammate's trust]
    Session -->|Can check it| Answer[Answer as Kage]
    Session -->|Needs the owner| Draft[Draft on the owner's waiting list]
    Triage -->|Anyone else| Guard[Read-only stand-in, guarded]
    Back[Owner returns] --> Summary[Restore status and summarize]
```

# AFK mode

AFK mode covers for the owner in Slack while they are away. It watches direct messages and threads that mention them.

A listed teammate's question in a channel gets a real answer. Kage takes it as if the teammate had tagged `@kage`, at that teammate's trust. It answers what it can check, such as code, docs and issues. When the question needs the owner, Kage says the owner is away and puts its drafted answer on the owner's waiting list.

Kage never promises a price, a date, a deploy or a decision for the owner.

A low message, such as a thanks, gets a note and no answer. A P0 can phone the owner. Calls are limited across threads, so one burst cannot keep calling.

Guests, bots, shared channels and customer channels never get an answer. Kage still records urgent items for the owner. A DM to the owner, or a message from someone who is not a listed teammate, goes to a read-only stand-in. It posts only a reply that passes a secret check and a second guard. It has no fixed reply, so when it cannot help, it posts nothing.

When the owner returns, Kage restores the earlier status when safe. It then lists items that still need attention first.

See [the settings reference](../settings.md) for the AFK controls, and ADR 0030 for why a teammate gets a real session.
