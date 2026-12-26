```mermaid
flowchart TD
    File[Kagelet file] --> Trigger{Trigger}
    Trigger -->|Cron schedule| Run[Isolated side-lane run]
    Trigger -->|After or message| Run
    Grant[Named tool grant] --> Run
    Run --> Report[Report and event rows]
    Report -->|Output| Next[Next kagelet]
    Report --> Dream[Nightly dream]
    Dream --> Proposal[Memory proposal]
    Proposal --> Review{Kage reviews}
    Review -->|Approve or edit| Notes[Approved notes]
    Review -->|Reject| End[No memory change]
```

# Kagelets

A kagelet is a named job with one thread, one trigger, and a fixed tool grant.

A schedule starts a run by time. An `after` link or message starts a run from another kagelet's output.

A specialist has a `takes:` line that says what to hand it, for example `takes: customer replies to draft`. It may have no schedule and no `after`. Then it runs only when Kage hands it work. A job file with none of the three is refused.

## Handed work comes back to the chat that asked

Kage hands work over with `tell_kagelet`, on the owner's task. The kagelet runs when it is free, one hand-over at a time. A scheduled kagelet does the same with `run_now`.

The chat that asked then gets one message. It holds the report, what the kagelet needs, or why the work failed or did not run. A hub restart does not lose the hand-over. If three turns end before the chat has the result, Kage puts it on the waiting list and tells you once.

Kage checks a specialist's draft before the chat gets it. A specialist is a kagelet with a `takes:` line. One call to `kagelets.reviewModel` (default `haiku`) reads its job, its notes, the handed work and the draft: its summary, needs and output. It looks for internal names, teammates, other customers, ticket numbers, file paths, and prices, dates or promises that nothing states.

A flagged draft still comes back to the chat. You get one private message that names what looks internal, with the draft under it, as soon as the check ends, even while that chat is busy. It stays due until it is sent, so a restart can repeat it. A refused send is tried five times in about an hour, then given up, and the note in the app remains. Kage reads the same line, and is told not to put it in the chat, because other people may read it there. A draft with a key or secret gets that line without a model call, and your private message leaves the draft out. If the call fails or takes more than 30 seconds, the line says that nobody checked the draft. A clean draft has no line.

The check is a warning, not a guarantee. A model can miss an item. It reads only the result that comes back to a chat. So a specialist with no schedule and no `after` posts nowhere: the hub refuses its posts, canvas edits and messages to other kagelets, and nothing may run after it. What it needs goes to Kage, and work that no chat waits for goes to you in private. A specialist that also has a schedule or an `after` can post, and those posts are not checked. A send tool that you granted, or `all`, is not checked either.

The message is data at teammate trust. It approves nothing, and it does not carry the owner's tools.

If the turn that reads the result sends nothing, Kage sends the result to you alone, once, unless your private message about its draft already held it. It never goes into the chat by itself, because other people may read that chat. A result that looks like it holds a key is not shown.

A result can hold a stranger's words, and those words stay in the chat. So the chat is no longer owner-only, and Kage does not give that back:

- The chat opens the SSM relay and the session keys only during your own turns.
- The scheduled jobs of that chat lose these rights too, because a job takes them from its chat.
- A chat in the Kage app does not reach servers any more. Start a new chat for that.

A chat on the relay allow list keeps the relay.

A report field holds at most 4000 characters. Kage refuses a longer one and asks for a link, so a result is never cut.

If the kagelet needs something, Kage's answer hands the same work over again, and the result still goes to the chat that asked. If two jobs of one kagelet need the very same thing, the answer carries neither, so hand the work over again.

Every run uses a side lane. The thread's main session remains separate.

Code assigns each tool to read, write, or act. Kage grants read tools without a card.

The owner's first approval can stand for one write tool. Act tools never enter a kagelet grant.

Chains cannot widen their grants. They also reject missing steps, cycles, and paths deeper than five kagelets.

Handoffs arrive as quoted data. A failed step, unmet need, refused tool, or missing report stops the chain.

A nightly dream reads one kagelet's events, reports, and approved notes. It can only propose a note change.

Kage must approve, edit, or reject every proposal. The dream never changes memory by itself.

See [the settings reference](../settings.md) for limits and cost controls.
