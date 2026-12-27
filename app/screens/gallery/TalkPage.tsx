import { useEffect, useRef, useState } from 'react';
import { MAIN_CHAT } from '../../../src/core/app-contract.ts';
import { Bubble, Prose } from '../../design/Chat.tsx';
import { useAttachments } from '../../design/useAttachments.ts';
import { Composer } from '../../design/Composer.tsx';
import { Icon } from '../../design/Icon.tsx';
import { IconButton } from '../../design/Button.tsx';
import { Menu } from '../../design/Menu.tsx';
import { Sheet } from '../../design/Dialog.tsx';
import { usePhone } from '../../design/phone.ts';
import { Shell } from '../../design/Shell.tsx';
import type { TalkWords } from '../../design/TalkBar.tsx';
import { TalkOptions } from '../TalkOptions.tsx';
import { useTalkDock } from '../TalkDock.tsx';
import { Waits } from '../WaitCards.tsx';
import { useWaits } from '../useWaits.ts';
import { MAIN_ROW, type SideRow } from '../../hub-client/sidebar.ts';
import { fullSettings, settingsState, sidebar } from './fixtures.ts';
import { newTitle } from '../../hub-client/titles.ts';
import { accentOf, chatIcon, lookMenu } from '../chat-look.ts';
import type { Talk } from '../useTalk.ts';
import { SettingsPage } from './FormPages.tsx';
import { useGallerySide } from './side.tsx';
import app from '../App.module.css';

const none = () => undefined;
const lines: TalkWords[] = [
  { who: 'kage', text: 'Hey, good to hear you. The refund for order 88213 is waiting for your yes. Want me to take it?' },
  { who: 'you', text: 'Yes. And ask the billing chat to add a date to the plan.' },
  { who: 'kage', text: 'Okay, both are on their way.' },
];
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const asked = (key: string, title: string, place: string, minutes: number, options?: string[]): SideRow => ({ kind: 'needs', key, title, mark: 'needs', meta: '', place, connector: 'slack', at: Date.parse(ago(minutes)), ...(options && { options }) });
const needs = [
  asked('C0TEST1:1700000000.000100', 'Reuse the saved search key and start the sign-in?', '#website', 180, ['Yes, reuse it and start the sign-in', 'No, leave it as is']),
  asked('D0TEST2:1700000000.000200', 'Three things are waiting: release the browser tools, publish the sign-in page, and open read-only keys. Which may go out tonight?', 'Direct message', 120, ['All three', 'The release and the page, not the keys', 'Only the release', 'None of them']),
  asked('C0TEST3:1700000000.000300', 'Which day works for the demo?', '#sales', 4),
];
const asking = new URLSearchParams(location.search).get('waits') === 'approval' ? [{ id: 'k1', key: needs[2]!.key, tool: 'Bash', preview: 'systemctl restart dialer', at: Date.now(), always: false, title: 'Restart the dialer' }] : [];
const other = 'Fix flaky retry test in billing';

const LONG = Array.from({ length: 9 }, (_, i) => `Line ${i + 1} of a long message`).join('\n');

function LatestButton() {
  return <div className={app.latestRail} data-shown><button type="button" className={app.latest} aria-label="Jump to latest"><Icon name="latest" size={16} /></button></div>;
}

export function TalkPage({ at }: { at: 'home' | 'away' | 'settings' }) {
  const attach = useAttachments();
  const crowd = new URLSearchParams(location.search).has('crowd');
  const side = useGallerySide(), [draft, setDraft] = useState(crowd ? LONG : ''), [details, setDetails] = useState(false), [muted, setMuted] = useState(false), [on, setOn] = useState(true), [away, setAway] = useState(at !== 'home');
  const key = away ? other : MAIN_CHAT, [, redraw] = useState(0);
  const icon = chatIcon({ kind: 'chat', key: other, title: other, connector: 'github', mark: 'code', meta: '' });
  const [named, setNamed] = useState(other), [renaming, setRenaming] = useState(false);
  const since = useRef(Date.now() - 48_000);
  const [trouble, setTrouble] = useState<string>();
  useEffect(() => { const tell = (e: Event) => setTrouble(e instanceof CustomEvent ? e.detail : undefined); addEventListener('gallery-trouble', tell); return () => removeEventListener('gallery-trouble', tell); }, []);
  const talk: Talk = { view: on ? { phase: muted ? 'muted' : 'speaking', muted, since: since.current, lines, trouble } : undefined, why: undefined, key: MAIN_CHAT, place: crowd ? 'Follow up with the carrier about every dropped call since Tuesday' : 'the main chat', start: () => setOn(true), end: () => setOn(false), endFor: none, mute: setMuted, level: () => muted ? 0 : 0.35 + 0.3 * Math.abs(Math.sin(Date.now() / 170)) * Math.abs(Math.cos(Date.now() / 90)) };
  const { stack } = useWaits({ sidebar, asks: needs, cards: asking, row: MAIN_ROW, chat: MAIN_ROW.key, pendingSent: false, onAdvance: none });
  const { docked, floating } = useTalkDock(talk, { phone: usePhone(), options: <TalkOptions settings={settingsState(fullSettings)} onAll={none} />, name: crowd ? 'Shadow assistant' : 'Kage', chat: at === 'settings' ? undefined : away ? other : MAIN_CHAT, archived: [], mustEnd: false, onBack: () => setAway(false) });
  if (at === 'settings') return <><SettingsPage kind="full" />{floating}</>;
  return (
    <>
      <Shell side={side} tools={<Menu items={[...lookMenu(key, away ? icon : undefined, () => redraw(n => n + 1)), ...(away ? [{ label: 'Rename', onSelect: () => setRenaming(true) }] : [])]} trigger={<IconButton label="More"><Icon name="dots" size={18} /></IconButton>} />} title={away ? named : 'Kage'} onRenamed={renaming ? typed => { setRenaming(false); setNamed(newTitle(typed ?? '', named) ?? named); } : undefined} accent={accentOf(key)} icon={away ? icon : 'kage'} onDetails={() => setDetails(true)} composer={<>{docked}<Composer attach={attach} value={draft} placeholder="Message Kage" onChange={setDraft} onSend={() => { setDraft(''); setAway(!away); }} onTalk={on ? undefined : talk.start.bind(undefined, MAIN_CHAT, 'the main chat')} /></>}>
        {crowd && Array.from({ length: 12 }, (_, i) => <Prose key={i}><p>Earlier line {i + 1}. The carrier returned errors, and the dialer gives up after one retry.</p></Prose>)}
        <Bubble>Why did so many calls drop on Tuesday afternoon?</Bubble>
        <Prose><p>The carrier returned errors from 13:50 to 15:10, and the dialer gives up after one retry. Raising the retry count to 3 fixes it.</p><p data-last>Want me to open the change?</p></Prose>
        {new URLSearchParams(location.search).has('waits') && <Waits stack={new URLSearchParams(location.search).has('act') ? stack : { ...stack, onAct: async () => undefined }} row={MAIN_ROW} onOpen={none} />}
        {crowd && <LatestButton />}
        {<Sheet open={details} onOpenChange={setDetails} title={other} description="Details"><p>Started 14 minutes ago.</p></Sheet>}
      </Shell>
      {floating}
    </>
  );
}
