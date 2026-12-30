# 0032. A voice talk hands work to the open chat, and only the owner's own words can do it

Status: Accepted

## Decision

1. A talk is two parts. A quick talker, one Claude process with no tools, holds the conversation. Kage does the work in the chat that is open, in the same session as typed messages. When the owner names another open session, the task goes there. A Slack thread is never posted to: its work goes to its private chat. (`src/runtime/talk/brain.ts`, `src/runtime/talk/desk.ts`)
2. Only a turn the owner spoke can hand over a task, end the talk, mute it, make Kage quiet or change its speed. When Kage reads out a result, a task or a control inside that text is ignored. (`src/runtime/talk/line.ts` `news`)
3. An approval is answered on screen, never by voice. The talk says that a card is waiting.
4. The talk runs in the app's own server, behind its signed session and its same-origin check, and it asks the hub the same questions the typed chat asks. (`src/runtime/app-bridge.ts`)
5. Speech becomes text on the Mac. The voice is the Mac's own, or runs on a computer the owner reaches over ssh. No paid voice service is used.
6. The talk opens an app by itself, or the front page of a site whose name the owner just said, because the owner waits for it on screen. Any other address goes to Kage as a task in the owner's own words, without the address, because the talker also reads text from other people. Only a turn the owner spoke can open anything. (`src/core/talk-open.ts`)
7. A task with no answer after 8 seconds tells which steps are finished. The chat's session can be busy long after the step the owner waits for.
8. Each talk is written to a file only the owner can read, with the words, the tasks and the times. It is kept 30 days and never sent anywhere. (`src/runtime/talk/log.ts`)
9. Words that are not for Kage get no answer. The talker judges this from the words, so a second person or a television stays unanswered, and anything that could be a request is answered. The talk remembers only the last answer such words cut off, for 30 seconds. A request that started nothing is asked again once in its exact words, and anything else is only finished aloud and starts nothing. Newer words from the owner always win. (`src/runtime/talk/cut-turns.ts`)
10. Asked to be quiet, Kage keeps listening and holds every result that comes in until the owner speaks to it again. A result the owner stopped halfway is not read out again. Words that are not for Kage do not end the quiet. Another session is mentioned unasked only when it needs an answer. (`src/runtime/talk/line.ts`, `src/runtime/talk/desk.ts`)
11. A task spoken in a call that the app on the computer opened counts as typed on that computer, so it can reach servers. A task spoken in a call on a phone does not, and a phone cannot speak in a call that the computer opened. (`src/runtime/talk/index.ts`, `src/runtime/talk/desk.ts`)

## Why

A Kage turn can take minutes, and a person who talks expects an answer in a second or two. One session cannot do both. With the talker apart from the work, the owner can keep talking while the work runs.

A result can hold text that a stranger wrote, such as a mail. If that text could start a task, a stranger could command Kage through the talker with nobody speaking.

Speech recognition gets words wrong, so a spoken yes is weaker than a click.

## Limits

The talker sees the names and last messages of the owner's recent sessions, and some of that text comes from other people. Brackets, quotes and tags are taken out and the text is marked as information. It can still influence the task written when the owner next speaks, as a result can.

The talker still remembers a result it read out, so text in that result can influence the task it writes when the owner next speaks. The typed chat has the same limit, because Kage's own session read the same text. A guarded step still needs the click, whatever the task says. Reading a server is not a guarded step, so in a call on the computer that text could shape what Kage looks at there.

The microphone hears anyone in the room, and Kage cannot tell whose voice it is. Each spoken task tells Kage that it came by voice, and that it must check before a step that cannot be undone. Guarded steps still need the click. A call on the computer also reaches servers, so anyone near its microphone can ask for a server check unless **Only listen to me** is on.

The chat shows the words the owner said, not the instruction the talker wrote from them. Only the spoken words count as the owner's words, for what Kage learns about them. A spoken yes never answers an approval.

Speech to text needs macOS 26 or later.

## How it is checked

`src/runtime/talk/tests/line.test.ts` checks that a task inside a result never starts, that a result waits for the answer being spoken, that cutting in stops the old answer, and that an ended talk says nothing more. `src/runtime/talk/tests/app-talk.test.ts` checks that one window cannot speak in, or end, another window's talk. `src/runtime/tests/app-talk.test.ts` checks that a page that is not signed in, or not the app itself, is refused.
