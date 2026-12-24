import { useState } from 'react';
import { Button } from '../design/Button.tsx';
import { PaceSlider } from '../design/PaceSlider.tsx';
import { TalkBar, type TalkPhase, type TalkWords } from '../design/TalkBar.tsx';
import { VoicePicker } from '../design/VoicePicker.tsx';
import { Title } from './Title.tsx';
import { usePlayer } from './usePlayer.ts';
import styles from './landing.module.css';

const SAID: readonly TalkWords[] = [
  { who: 'you', text: 'What is still open from today?' },
  { who: 'kage', text: 'Two things. The checkout fix is live, and the price email waits for your yes.' },
  { who: 'you', text: 'Hold the email until Thursday.' },
  { who: 'kage', text: 'Done. I will ask you again on Thursday at 9.' },
];
const CLIPS = SAID.map((_, i) => `call-${i}`);

const VOICES = [
  { value: 'aiden', label: 'Aiden', about: 'Sunny and clear' },
  { value: 'ryan', label: 'Ryan', about: 'Lively and quick' },
  { value: 'eric', label: 'Eric', about: 'Bright, a bit husky' },
  { value: 'dylan', label: 'Dylan', about: 'Young and natural' },
  { value: 'uncle_fu', label: 'Uncle Fu', about: 'Low and mellow' },
  { value: 'vivian', label: 'Vivian', about: 'Bright, a bit edgy' },
  { value: 'serena', label: 'Serena', about: 'Warm and gentle' },
  { value: 'sohee', label: 'Sohee', about: 'Warm, expressive' },
  { value: 'ono_anna', label: 'Ono Anna', about: 'Playful and light' },
] as const;
type Voice = (typeof VOICES)[number]['value'];

export function Call() {
  const [pace, setPace] = useState(1), [voice, setVoice] = useState<Voice>('aiden');
  const [at, setAt] = useState(SAID.length), [muted, setMuted] = useState(false), [whole, setWhole] = useState(true);
  const { playing, play, stop, level } = usePlayer(pace);
  const calling = playing?.startsWith('call-') ?? false, heard = calling ? undefined : playing;
  const phase: TalkPhase = muted ? 'muted' : !playing ? 'listening' : calling && SAID[at - 1]?.who === 'you' ? 'hearing' : 'speaking';
  const hear = (name: Voice) => { if (heard === name) stop(); else { setAt(SAID.length); void play([name]); } };
  const call = () => { if (calling) { stop(); setAt(SAID.length); } else void play(CLIPS, i => setAt(i + 1)); };
  return (
    <section className={styles.scene} data-sky="dusk" data-beside>
      <div className={styles.words}>
        <Title>Talk to it out loud</Title>
        <p>Press the phone in any chat and speak. Cut in, change your mind, or type while you talk. The work starts while you are still on the call.</p>
        <Button tone="primary" size="large" className={`${styles.go} ${styles.hearCall}`} onClick={call}>{calling ? 'Stop the call' : 'Hear a sample call'}</Button>
        <p className={styles.small}>These voices run free on your own Linux computer with an NVIDIA card. Without one, Kage uses your Mac’s voice. Calls need macOS 26 and Apple’s free command line tools.</p>
      </div>
      <div className={styles.talk}>
        <div className={styles.call} data-cast="40" data-round="26">
          <TalkBar phase={phase} name="Kage" mark="kage" muted={muted} lines={SAID.slice(0, at)} level={level} options={<PaceSlider label="Speaking speed" min={0.8} max={1.5} step={0.1} value={pace} onChange={setPace} />} onMute={setMuted} onEnd={() => { stop(); setAt(SAID.length); }} whole={whole} onWhole={setWhole} />
        </div>
        <div className={styles.voices} data-cast="26" data-round="18">
          <div className={styles.speed}><b>Pick who you talk to</b><PaceSlider label="Speaking speed" min={0.8} max={1.5} step={0.1} value={pace} onChange={setPace} /></div>
          <VoicePicker voices={VOICES} value={voice} heard={heard} playing={Boolean(heard)} onHear={hear} onChange={name => { setVoice(name); setAt(SAID.length); void play([name]); }} />
        </div>
      </div>
    </section>
  );
}
