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

The chat that asked then gets one message. It holds the report, what the kagelet needs, or why the work failed or did not run. A hub restart does not lose the hand-over.

The message is data at teammate trust. It approves nothing, and it does not carry the owner's tools. Like a teammate's message, it leaves the SSM relay and the session keys open in that chat only during the owner's own turns.

If the kagelet needs something, Kage's answer hands the same work over again, and the result still goes to the chat that asked. If two jobs of one kagelet need the very same thing, the answer carries neither, so hand the work over again.

Every run uses a side lane. The thread's main session remains separate.

Code assigns each tool to read, write, or act. Kage grants read tools without a card.

The owner's first approval can stand for one write tool. Act tools never enter a kagelet grant.

Chains cannot widen their grants. They also reject missing steps, cycles, and paths deeper than five kagelets.

Handoffs arrive as quoted data. A failed step, unmet need, refused tool, or missing report stops the chain.

A nightly dream reads one kagelet's events, reports, and approved notes. It can only propose a note change.

Kage must approve, edit, or reject every proposal. The dream never changes memory by itself.

See [the settings reference](../settings.md) for limits and cost controls.
