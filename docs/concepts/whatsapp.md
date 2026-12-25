```mermaid
flowchart TD
    Event[Signed WhatsApp event] --> Who{Who sent it?}
    Who -->|Owner tags Kage| Task[Owner task]
    Task -->|Owner hands the chat over| Armed[Armed chat for one hour]
    Who -->|Other person in armed chat| StandIn[Restricted stand-in]
    Who -->|Anything else| Ignore[Store and ignore]
    Task --> Guard[Outbound guard]
    StandIn --> Guard
    Guard -->|Safe| Send[Send from owner's account]
    Guard -->|Held| DM[Hold and notify owner in Slack]
    OwnerTypes[Owner types again] --> Disarm[Disarm chat]
```

# WhatsApp

WhatsApp uses a signed webhook from WAHA, an unofficial bridge linked to the owner's account.

Only a fresh message the owner typed can start a Kage task. The message must contain Kage's tag.

Kage answers in the chat only when you ask for something the people there should read. When you ask it to do or check something, the result comes to you in private and the chat gets nothing. When Kage is not sure, it tells you, not the chat.

A tag alone answers nobody else. Kage goes on answering in a chat only when you hand that chat over in your tag, for example "take care of this one". Kage judges that from what you wrote, and when it is not sure, it does not take the chat over. Then the chat is armed for one hour, and a separate stand-in answers new messages there. Kage tells you once in your Slack DM that it answers there and how to stop it. A group chat is never armed. Kage never writes in a channel or a broadcast list.

When someone writes again before the answer is out, the stand-in writes it again with the new message read. After two such tries it sends what it has, so a person who never pauses still gets answers.

While a task runs for the chat, the stand-in waits. It stays silent about messages that came before the task's reply, and it answers them if the task ends with no reply.

A tag can miss the webhook, for example while the hub is down. So each time the bridge check finds a working session, Kage reads what you sent since the last check. A missed tag under an hour old runs, and its task says when you sent it. It does not arm the chat. An older one is not run: Kage lists it in your Slack DM with Kage at the next check, so you can send it again. If the read itself keeps failing, Kage says so there once. A message without a tag that you sent after a hand-over ends that hand-over then, as if the webhook had brought it. The same hour applies to a message WhatsApp delivers late. Kage reads back six days at most.

The stand-in reads only its dedicated notes and recent chat history. It has no MCP servers or project settings.

The hand-over ends when you type in that chat yourself, when a tag there has the word "stop" in it, or when the hour ends. If the hour ends while someone there still waits for an answer, Kage tells you once. Any other tag pauses the stand-in until its task is done, and keeps what you asked before: the stand-in and the guard read every ask since the hand-over. Kage also ends the hand-over, and tells you, when a task you gave it there does not finish, when it restarts, and after it wrote 30 answers. An answer it wrote again counts each time. It never takes the chat over again by itself.

If you type or tag in a chat after you asked for a reply there, that reply does not go out, and you get its text. A later tag does not hold the reply when its task has read that tag too. When Kage cannot tell whether you wrote there, for example for a tag from before a restart, it holds the reply too. If someone writes there while a reply goes out, the stand-in answers them. When the chat is not handed over, Kage tells you instead.

Every outgoing message passes a secret check and a guard. Unsafe text is held and sent to the owner's Slack DM.

WAHA is not an official WhatsApp client. Using it can put the linked account at risk.

See [the settings reference](../settings.md) for WhatsApp controls and the current risk note.
