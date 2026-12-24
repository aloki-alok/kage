import { useCallback, useEffect, useRef, useState } from 'react';

const FILES = import.meta.glob<string>('./voices/*.mp3', { eager: true, query: '?url', import: 'default' });
const fileOf = (name: string) => FILES[`./voices/${name}.mp3`];

type Sound = { audio: HTMLAudioElement; ears: AnalyserNode; room: AudioContext; seen: Uint8Array<ArrayBuffer> };

function makeSound(): Sound {
  const audio = new Audio(), room = new AudioContext(), ears = room.createAnalyser();
  ears.fftSize = 512;
  room.createMediaElementSource(audio).connect(ears);
  ears.connect(room.destination);
  return { audio, room, ears, seen: new Uint8Array(ears.fftSize) };
}

export function usePlayer(pace: number) {
  const sound = useRef<Sound>(undefined), turn = useRef(0), speed = useRef(pace);
  const [playing, setPlaying] = useState<string>();
  useEffect(() => () => { sound.current?.audio.pause(); void sound.current?.room.close(); sound.current = undefined; }, []);
  useEffect(() => { speed.current = pace; if (sound.current) sound.current.audio.playbackRate = pace; }, [pace]);
  const stop = useCallback(() => { turn.current += 1; sound.current?.audio.pause(); setPlaying(undefined); }, []);
  const play = useCallback(async (names: readonly string[], onEach?: (at: number) => void) => {
    const mine = ++turn.current, { audio, room } = sound.current ??= makeSound();
    await room.resume();
    for (const [at, name] of names.entries()) {
      const file = fileOf(name);
      if (!file || turn.current !== mine) return;
      setPlaying(name);
      onEach?.(at);
      audio.src = file;
      audio.playbackRate = speed.current;
      const over = new Promise(done => { audio.onended = done; audio.onerror = done; });
      try { await audio.play(); }
      catch (problem) { console.debug('The sample stopped early', problem); if (turn.current !== mine) return; break; }
      await over;
      if (turn.current !== mine) return;
      await new Promise(done => setTimeout(done, 260));
    }
    if (turn.current === mine) setPlaying(undefined);
  }, []);
  const level = useCallback(() => {
    const now = sound.current;
    if (!now || now.audio.paused) return 0;
    now.ears.getByteTimeDomainData(now.seen);
    return Math.min(1, Math.sqrt(now.seen.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / now.seen.length) * 4.5);
  }, []);
  return { playing, play, stop, level };
}
