# Talk to Kage out loud

Open a chat in the Kage app and press the microphone in the message box. Talk as you would to a person. You can cut in at any time, stay silent, or type while you talk.

When you ask for work, Kage says it is on it and the work starts in the same chat. The chat shows the words you said. Kage also gets a short written instruction made from the talk. From a Slack thread, the work goes to your private chat about that thread. Kage tells you the result when it arrives. You can open another chat while you talk: the bar names the chat your talk is in. Only one talk runs at a time, so starting one in a second window ends the first. An approval card still needs your click on screen.

Your speech is turned into text on this Mac. The text goes to Claude. The talk ends when you press **End**, open Settings or Connectors, or close the window.

## What you need

- macOS 26 or later.
- The Xcode command line tools. If they are missing, run `xcode-select --install`.

The first talk builds a small speech reader, so it starts slower than the next ones.

## Use Aiden or Ryan

These voices need a Linux computer with an NVIDIA graphics card and about 3 GB of free video memory. This Mac must reach it with `ssh <name>` and no password.

1. On that computer, make the folder and install the voice:
   ```sh
   mkdir -p ~/kage-voice && cd ~/kage-voice && python3 -m venv v && v/bin/pip install faster-qwen3-tts==0.5.4 transformers==5.16.1
   ```
2. Make a program named `start` in that folder:
   ```sh
   printf '#!/usr/bin/env bash\nexec v/bin/python "$@"\n' > start && chmod +x start
   ```
3. In the app, open **Settings > Kage > Voice**, pick a voice and type the computer's ssh name.

The first start downloads the voice model and may take longer than the 90 seconds Kage waits. If it does, start the talk again. Kage frees the graphics card 10 minutes after your last talk.

If that computer is off or cannot be reached, the talk uses the Mac voice. The next talk tries the computer again.
