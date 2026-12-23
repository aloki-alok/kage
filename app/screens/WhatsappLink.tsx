import { useEffect, useReducer } from 'react';
import { Dialog } from 'radix-ui';
import { Button } from '../design/Button.tsx';
import { Spinner } from '../design/Mark.tsx';
import { nextLink, pollLink, type Link, type LinkEvent } from '../hub-client/whatsapp-link.ts';
import { useDialogManners } from '../design/dialog-manners.ts';
import styles from './WhatsappLink.module.css';

const EVERY_MS = 3_000;

export function WhatsappLink({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [link, send] = useReducer((l: Link, e: LinkEvent) => nextLink(l, e), { phase: 'asking' } as Link);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = (opening: boolean) => void pollLink(opening).then(event => {
      if (stopped) return;
      send(event);
      if (event.kind === 'answer') timer = setTimeout(() => ask(false), EVERY_MS);
    });
    ask(true);
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  useEffect(() => { if (link.phase === 'done') onDone(); }, [link.phase, onDone]);
  return <WhatsappLinkView link={link} onClose={onClose} />;
}

export function WhatsappLinkView({ link, onClose }: { link: Link; onClose: () => void }) {
  const manners = useDialogManners();
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.scrim} />
        <Dialog.Content className={styles.sheet} {...manners} aria-describedby={undefined}>
          <Dialog.Title className={styles.title}>Link WhatsApp</Dialog.Title>
          <p className={styles.lead}>On your phone, open WhatsApp, then Settings, Linked devices, Link a device. Scan this code.</p>
          {link.phase === 'scan' && <div className={styles.code}><img src={link.qr} alt="WhatsApp link code" /></div>}
          <span className={styles.status} role="status">
            {(link.phase === 'asking' || link.phase === 'starting') && <><Spinner cell={2} />Getting the code…</>}
            {link.phase === 'scan' && <><Spinner cell={2} />Waiting for your scan…</>}
            {link.phase === 'done' && 'Linked'}
            {link.phase === 'failed' && <span className={styles.problem}>{link.why}</span>}
          </span>
          <p className={styles.risk}>WhatsApp does not allow unofficial clients, so the number you link can be banned. Link a number only if you accept that risk.</p>
          <div className={styles.foot}><Dialog.Close asChild><Button tone="quiet">Close</Button></Dialog.Close></div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
