import { useEffect, useRef, useState } from 'react';
import { Button } from '../design/Button.tsx';
import { CommandChip } from '../design/CommandChip.tsx';
import { Popover } from '../design/Popover.tsx';
import { usePhone } from '../design/phone.ts';
import { onMac } from '../host/keys.ts';
import { copyText } from '../host/prefs.ts';
import styles from './landing.module.css';

export const PASTE = 'Set up Kage for me: run curl -fsSL https://raw.githubusercontent.com/aloki-alok/kage/main/install.sh | bash and follow what it prints.';
const SITE = 'https://aloki-alok.github.io/kage/';
const DMG = 'https://github.com/aloki-alok/kage/releases/download/mac-app/Kage.dmg';
const OPEN_ANYWAY = 'If your Mac stops it the first time, open System Settings, then Privacy & Security, and click Open Anyway.';
const MAC_NEEDS = 'For Macs with an Apple chip and macOS 13 or later, about 250 MB.';
const NEXT = 'It installs Kage and stops only for the clicks you have to make yourself.';

export const copy = copyText;

async function sendLink(): Promise<'sent' | 'copied' | 'failed' | 'closed'> {
  if (navigator.share) {
    try { await navigator.share({ title: 'Kage', url: SITE }); return 'sent'; }
    catch (problem) { if (problem instanceof DOMException && problem.name === 'AbortError') return 'closed'; }
  }
  return await copy(SITE) ? 'copied' : 'failed';
}

function useFading<T>(ms: number) {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    if (value === undefined) return;
    const timer = setTimeout(() => setValue(undefined), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return [value, setValue] as const;
}

function CopyPrompt({ tone }: { tone: 'primary' | 'ghost' }) {
  const [copied, setCopied] = useFading<boolean>(8_000);
  return (
    <Button tone={tone} size="large" className={styles.go} onClick={() => void copy(PASTE).then(setCopied)}>
      <span className={styles.stacked}><span data-shown={copied === undefined}>Copy the setup prompt</span><span data-shown={copied === true} role="status">{copied && 'Copied, paste it in Claude Code'}</span><span data-shown={copied === false}>Your browser blocked the copy</span></span>
    </Button>
  );
}

export function DownloadMac() {
  const [started, setStarted] = useState(false);
  return (
    <>
      <div className={styles.pair}>
        <a className={styles.download} href={DMG} onClick={() => setStarted(true)}>Download for Mac</a>
        <CopyPrompt tone="ghost" />
      </div>
      <p className={styles.after} role="status">{started ? `Open the download, drag Kage to Applications, then open it. ${OPEN_ANYWAY}` : `${MAC_NEEDS} On an Intel Mac or Linux, use the setup prompt.`}</p>
    </>
  );
}

function OnComputer() {
  const [copied, setCopied] = useFading<boolean>(12_000);
  return (
    <>
      <Button tone="primary" size="large" className={styles.go} onClick={() => void copy(PASTE).then(setCopied)}>
        <span className={styles.stacked}><span data-shown={!copied}>Copy the setup prompt</span><span data-shown={Boolean(copied)}>Copied</span></span>
      </Button>
      <p className={styles.after} role="status">{copied === false ? 'Your browser blocked the copy. Use “Set up Kage” at the top to select the text.' : copied ? `Now paste it into Claude Code. ${NEXT}` : `Paste it into Claude Code. ${NEXT}`}</p>
    </>
  );
}

const SENT = { sent: 'Open the link on your computer to set up Kage.', copied: 'Link copied. Open it on your computer to set up Kage.', failed: `Open ${SITE} on your computer.` } as const;

function OnPhone() {
  const [how, setHow] = useState<keyof typeof SENT>();
  return (
    <>
      <Button tone="primary" size="large" className={styles.go} onClick={() => void sendLink().then(done => { if (done !== 'closed') setHow(done); })}>Send the link to my computer</Button>
      <p className={styles.after} role="status">{how ? SENT[how] : 'Kage installs on a Mac or Linux computer. After that you can use it from this phone.'}</p>
    </>
  );
}

export function GetKage() {
  return <div className={styles.get}>{usePhone() ? <OnPhone /> : onMac(navigator) ? <DownloadMac /> : <OnComputer />}</div>;
}

export function SetupMenu() {
  const at = useRef<HTMLSpanElement>(null), phone = usePhone();
  return (
    <span ref={at}>
      <Popover label="Set up Kage" above={at} trigger={<Button tone="primary" className={styles.go}>Set up Kage</Button>}>
        <div className={styles.menu}>
          {phone ? <OnPhone /> : <>{onMac(navigator) && <><p className={styles.menuTitle}>Get the Mac app</p><a className={styles.download} href={DMG}>Download for Mac</a><p>{MAC_NEEDS} {OPEN_ANYWAY}</p></>}<p className={styles.menuTitle}>{onMac(navigator) ? 'Or paste this into Claude Code' : 'Paste this into Claude Code'}</p><CommandChip command={PASTE} copy={copy} /><p>{NEXT}</p><p>The prompt needs a Mac or Linux computer, Node 22.18 or newer, and Claude Code logged in.</p></>}
        </div>
      </Popover>
    </span>
  );
}
