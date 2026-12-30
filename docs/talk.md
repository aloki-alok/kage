# Talk to Kage out loud

Open a chat in the Kage app and press the phone in the message box. Talk as you would to a person. You can cut in at any time, stay silent, or type while you talk.

When you ask for work, Kage says it is on it and the work starts in the same chat. The chat shows the words you said. Kage also gets a short written instruction made from the talk. Kage also knows your other open sessions. Ask what is running, or name one, and the task goes into that session. From a Slack thread, the work goes to your private chat about that thread. Kage tells you the result when it arrives. You can open another chat, Settings or Connectors while you talk: the bar stays on screen and names the chat your talk is in. Only one talk runs at a time, so starting one in a second window ends the first. You can also ask for anything the app does, such as "dismiss the alert question", "pin the billing chat" or "open voice settings". An approval card still needs your click on screen.

Your speech is turned into text on this Mac. The text goes to Claude, along with the names and last messages of your recent Kage sessions, so it knows what is going on. It also gets the time where you are and what Kage has saved about you under **Settings > General**, but never your phone number. The talk ends when you hang up, turn voice off in Settings, or close the window.

## Control the talk

Click a button on the bar, or say it.

| To | Click | Or say |
|---|---|---|
| End the talk | The red button | "Hang up" or "goodbye" |
| Make Kage stop talking, and keep it listening | | "Be quiet for a while" |
| Turn your microphone off | The microphone | "Mute me" |
| Turn it back on | The microphone | Only by click, because Kage cannot hear you |
| Speak faster or slower | The two sliders, then **Speaking speed** | "Speak faster" or "speak slower" |
| Read the whole talk | The speech bubble | |

While Kage is quiet, it keeps working and holds its results. Speak to it, and it tells you what came in.

The two sliders open a small panel on the call with the speaking speed and the voices. **All voice settings** there opens **Settings > Voice**, and the talk goes on. In Settings you also pick the language and turn the sound effects off. Press play on a voice to hear it. The first talk in a new language downloads it from Apple, which can take a few minutes. `~/.config/kage/app.log` keeps one line of totals for each talk.

If Kage mishears a name, correct it or spell it out. Kage saves the right spelling under **Settings > General** and uses it in the next call.

**Speaking speed** goes from 0.8x to 1.5x and keeps the pitch. It stops at 1.5x because a voice computer has to make speech faster than you hear it.

Kage uses the microphone your Mac uses. To change it, open System Settings, Sound, and start the talk again.

A Claude model that answers without thinking first talks with you, so you do not wait. A question that needs careful thought goes to Kage as a task, and tasks run on Kage's usual model.

## Only listen to me

Turn on **Settings > Voice > Only listen to me** and Kage ignores the TV and other people in a call. Read three sentences once, so Kage learns how you sound. It is off until you turn it on.

If someone at home sounds like you, add their voice too. Then Kage asks whose voice is closer. **Try it** shows who Kage hears.

When it ignores a voice, the call says "Ignored another voice". If that was you, teach it again or turn it off. If the check stops working, Kage listens to everyone.

It is a filter, not a password. A recording or a copy of your voice can pass, so an approval card still needs your click. Setup downloads a 30 MB voice model once ([CAM++](https://github.com/modelscope/3D-Speaker)). The voices stay in one private file on your computer, and **Forget** deletes it.

## What you need

- macOS 26 or later.
- The Xcode command line tools. If they are missing, run `xcode-select --install`.

The first talk builds a small speech reader, so it starts slower than the next ones.

## The voice on this Mac

Kage speaks with [Supertonic](https://github.com/supertone-inc/supertonic), a small voice model that runs on this Mac and knows 31 languages, Hindi included. It needs no other computer, and what Kage says stays on this Mac. It has eight voices to pick from, and Mac 8 speaks when you pick none.

The first talk downloads it once, about 130 MB, and it takes 145 MB of disk. Until it arrives, or if it cannot run, Apple's built-in voice speaks. Apple's voice also speaks the languages Supertonic does not know, such as Chinese, and a sentence with a number Supertonic could misread. The model comes under the [OpenRAIL-M license](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE), which lists what it may not be used for.

## Use Aiden or Serena

These voices need a Linux computer with an NVIDIA graphics card and about 3 GB of free video memory. This Mac must reach it with `ssh <name>` and no password.

1. On that computer, make the folder and install the voice:
   ```sh
   mkdir -p ~/kage-voice && cd ~/kage-voice && python3 -m venv v && v/bin/pip install faster-qwen3-tts==0.5.4 transformers==5.16.1
   ```
2. Make a program named `start` in that folder:
   ```sh
   printf '#!/usr/bin/env bash\nexec v/bin/python "$@"\n' > start && chmod +x start
   ```
3. In the app, open **Settings > Voice**, type the computer's ssh name under **Voice computer** and pick a voice. Aiden is made for English, and Serena has an accent in it. **Check** tells you whether Kage can reach it and finds the voice there.

The first start downloads the voice model and may take longer than the 90 seconds Kage gives it. Kage then tries again at the next answer. Kage frees the graphics card 10 minutes after your last talk. Change that under **More options**.

If that computer is not ready within 2 seconds, the talk starts with the voice on this Mac, and your picked voice takes over from the next answer once it is ready. If the computer stops in the middle of an answer, the Mac says the rest. After a failed try, the next talk starts with the Mac voice at once.
