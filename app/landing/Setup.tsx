import { CommandChip } from '../design/CommandChip.tsx';
import { Icon } from '../design/Icon.tsx';
import { usePhone } from '../design/phone.ts';
import { DownloadMac, GetKage, PASTE, copy } from './GetKage.tsx';
import { Installer } from './Installer.tsx';
import { Title } from './Title.tsx';
import styles from './landing.module.css';

export const QUESTIONS = [
  ['Does my code leave my computer?', 'Kage runs your own Claude Code on your computer, so your files are handled the same way as in any Claude Code session. It opens the connection out to Slack, so it needs no public address and no open port.'],
  ['Who can use it?', 'You, and the teammates you add. A teammate gets a teammate’s limits, and a caller or a meeting guest gets a guest’s. Only you can approve a risky step.'],
  ['What do I need?', 'A Claude account that works with Claude Code. The Mac app needs an Apple chip and macOS 13 or later. The setup prompt works on any Mac or Linux computer with Node 22.18 or newer.'],
  ['Why does my Mac stop Kage the first time?', 'Apple has not checked this app yet. Open System Settings, then Privacy & Security, and click Open Anyway. You do this once.'],
  ['What does it cost?', 'Kage is free for personal and other noncommercial use. It uses your own Claude plan. Commercial use needs a separate license.'],
] as const;

export function Setup() {
  const phone = usePhone();
  return (
    <section className={styles.scene} data-sky="dawn" id="setup">
      <div className={styles.install}>
        <div className={styles.words}>
          <Title>Have it running by morning</Title>
          <p>The Mac app comes with Kage inside. Open it, sign in to Claude, and give Kage its first job. You don’t need a terminal to set it up.</p>
          <div className={styles.get}>{phone ? <GetKage /> : <DownloadMac />}</div>
        </div>
        <Installer />
      </div>
      <div className={styles.setup}>
        <div className={styles.paste} data-cast="24" data-round="18"><p>On Linux, or if you like a terminal, paste this into Claude Code</p><CommandChip command={PASTE} copy={copy} /></div>
        <div className={styles.questions} data-cast="22" data-round="18">
          {QUESTIONS.map(([ask, answer]) => <details key={ask} name="questions"><summary>{ask}<Icon name="down" size={18} /></summary><p>{answer}</p></details>)}
        </div>
      </div>
    </section>
  );
}
