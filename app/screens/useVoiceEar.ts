import { useEffect, useRef, useState } from 'react';
import { MIC_BLOCKED } from '../hub-client/words.ts';
import { micTrouble, openSound, type Sound } from '../host/sound.ts';
import { joined, listener } from '../host/turns.ts';

type Clip = Int16Array<ArrayBuffer>;
type Ear = { sound: Sound; stop: () => Clip };
const LOST = 'The microphone went away. Start again when it is back.';

export function useVoiceEar(onTurn?: (clip: Clip) => void) {
  const ear = useRef<Ear>(undefined), asked = useRef(0), [open, setOpen] = useState(false), [trouble, setTrouble] = useState<string>();
  const close = () => { asked.current++; const now = ear.current; ear.current = undefined; setOpen(false); now?.sound.close(); return now?.stop(); };
  async function start() {
    close();
    const mine = asked.current, frames: Int16Array[] = [];
    const turns = listener({ onStart: () => {}, onEnd: (heard, spoken) => { const [from, to] = spoken.split('-').map(Number); onTurn?.(joined(heard).slice(from, to)); } });
    setTrouble(undefined);
    try {
      const sound = await openSound({ onFrame: (frame, voice) => { if (onTurn) turns.push(frame, false, voice); else frames.push(frame); }, onLost: () => { close(); setTrouble(LOST); } });
      if (mine !== asked.current) return sound.close();
      ear.current = { sound, stop: () => joined(frames) };
      setOpen(true);
    } catch (e) { if (mine === asked.current) setTrouble(micTrouble(e, MIC_BLOCKED)); }
  }
  useEffect(() => () => { close(); }, []);
  return { open, trouble, start, stop: close, level: () => (ear.current?.sound.micLevel() ?? 0) * 0.45 };
}
