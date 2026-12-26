import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import torch
from faster_qwen3_tts import FasterQwen3TTS

PORT = 8801
SPEAKERS = {"aiden", "ryan", "eric", "dylan", "uncle_fu", "vivian", "serena", "sohee", "ono_anna"}
LANGUAGES = {"English", "Chinese", "German", "Italian", "Portuguese", "Spanish", "Japanese", "Korean", "French", "Russian"}
MAX_TEXT = 1200

model = FasterQwen3TTS.from_pretrained("Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice", device="cuda", dtype=torch.bfloat16)


def spoken(text: str, speaker: str, language: str):
    for audio, _rate, _timing in model.generate_custom_voice_streaming(text=text, speaker=speaker, language=language, chunk_size=4):
        yield (np.clip(np.asarray(audio).reshape(-1), -1, 1) * 32767).astype("<i2").tobytes()


class Voice(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(min(int(self.headers.get("content-length", 0)), 16384)))
        text, speaker, language = str(body.get("text", "")).strip(), str(body.get("speaker", "")), str(body.get("language", ""))
        if not text or len(text) > MAX_TEXT or speaker not in SPEAKERS or language not in LANGUAGES:
            self.send_error(400)
            return
        self.send_response(200)
        self.send_header("Transfer-Encoding", "chunked")
        self.send_header("Connection", "close")
        self.end_headers()
        pieces = spoken(text, speaker, language)
        try:
            for pcm in pieces:
                if pcm:
                    self.wfile.write(b"%x\r\n%s\r\n" % (len(pcm), pcm))
                    self.wfile.flush()
            self.wfile.write(b"0\r\n\r\n")
        except (BrokenPipeError, ConnectionResetError):
            print("cut off", flush=True)
        finally:
            pieces.close()

    def log_message(self, format: str, *args: object) -> None:
        return


for _ in range(2):
    for _pcm in spoken("Okay, give me a second.", "aiden", "English"):
        pass
server = HTTPServer(("127.0.0.1", PORT), Voice)
print("VOICE READY", flush=True)
try:
    server.serve_forever()
except KeyboardInterrupt:
    sys.exit(0)
