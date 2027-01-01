# 0038. A closed phone hears of what waits through its own push service

Status: Accepted. Builds on ADR 0033 (phones connect through Tailscale).

## Decision

When Kage needs the owner and the phone app is closed or the phone is locked, the computer sends an alert through the phone's own push service: Google's for Chrome on Android, Apple's for an iPhone, Mozilla's or Microsoft's for their browsers. The phone needs no other app, and Kage runs no server for it.

1. **Only a paired phone can ask for alerts.** It sends its push address over the phone listener. Kage takes an address only at those four services, over HTTPS, so a phone cannot point Kage at another host. Removing the phone deletes the address.
2. **The service cannot read an alert.** The text is encrypted for that one phone ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)). The service sees the address, the time, the size, whether it is urgent, and Kage's public web page as the contact.
3. **Alerts show text by default.** The old alert hid the task. Now you can see what needs your help or which chat ended without opening the app. The text is encrypted for that one phone. Anyone near the lock screen may see it, so you can turn off Message previews on each device. The phone sends its choice when it signs up and when you change it. A phone saved with no choice gets previews.
4. **What is told** (`src/core/phone-alerts.ts`): a question or a card still open after 20 seconds, work that failed, and work of half a minute or more that ended with new words in the main chat or an app chat. An answer counts as an end even when other work still runs in the background, as it does on the computer. A chat that waits for you is never called finished. A session that was closed says nothing, unless a step in it failed. One failed step is told once. A muted chat is never told. With notifications off in Settings, nothing is sent.
5. **Each thing is told once.** What was open before the app's server started is not told again. When the service is busy, Kage tries again after 10, 20, 40 seconds and so on, for ten minutes, unless the question was answered meanwhile. A refused message is not sent again. A second alert for one chat replaces the first, also when the first is still waiting to go out. A question that is still open always goes out.

The addresses and the signing key are in `phone-alerts.json`, mode 0600, apart from `phones.json`. An older Kage ignores the file and still reads the list of phones. A damaged file, or one from a newer Kage, is kept as `phone-alerts.json.unread`, and each phone joins again when it opens Kage.

## Limits

- The computer must be awake and online. A sleeping computer sends nothing.
- Kage does not know if you are at the computer. A question you see there and leave for 20 seconds also reaches the phone.
- With Kage open in front of you on the phone, the alert still shows, without sound: iPhones require that every push shows one.
- With Kage in the background but still running on the phone, one question can alert twice: from the page at once, and from the computer 20 seconds later. The second replaces the first.
- An alert that was answered on the computer stays on the phone until it is swiped away.
- Tapping an alert opens the app, which still needs Tailscale to reach the computer.
- A call cannot ring a locked phone this way. That needs a native app.

## Why no library

Node's crypto has every step. The code is one small file, and the example in RFC 8291 proves it byte for byte. The usual package adds dependencies and does the same work.

## How it is checked

`src/runtime/tests/web-push.test.ts` (the example in RFC 8291, and the signature), `src/core/tests/phone-alerts.test.ts` (what is told and when), `src/runtime/tests/phone-push.test.ts` (addresses, retries, a removed phone, the file), `src/runtime/tests/phone-door.test.ts` (a paired phone over the real listener), `app/host/tests/phone-alerts.test.ts` (the page asks the phone for its address, and renews one made for another computer).
