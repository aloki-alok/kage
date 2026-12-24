import { useEffect, useReducer, useRef } from 'react';
import { Dialog } from 'radix-ui';
import { Button } from '../design/Button.tsx';
import { Spinner } from '../design/Mark.tsx';
import { nextLink, watchLink, type Link, type LinkEvent } from '../hub-client/whatsapp-link.ts';
import { useDialogManners } from '../design/dialog-manners.ts';
import styles from './WhatsappLink.module.css';

export function WhatsappLink({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [link, send] = useReducer((l: Link, e: LinkEvent) => nextLink(l, e), { phase: 'asking' } as Link);
  const watch = useRef<ReturnType<typeof watchLink>>(undefined);
  useEffect(() => {
    watch.current = watchLink(send);
    return () => watch.current?.stop();
  }, []);
  useEffect(() => { if (link.phase !== 'done') return; watch.current?.stop(); onDone(); }, [link.phase, onDone]);
  return <WhatsappLinkView link={link} onClose={onClose} onRetry={() => watch.current?.retry()} />;
}

export function WhatsappLinkView({ link, onClose, onRetry }: { link: Link; onClose: () => void; onRetry?: () => void }) {
  const manners = useDialogManners();
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.scrim} />
        <Dialog.Content className={styles.sheet} {...manners} aria-describedby={undefined}>
          <Dialog.Title className={styles.title}>Link WhatsApp</Dialog.Title>
          {link.phase !== 'failed' && <p className={styles.lead}>On your phone, open WhatsApp, then Settings, Linked devices, Link a device. Scan this code.</p>}
          {link.phase === 'scan' && <div className={styles.code}><img src={link.qr} alt="WhatsApp link code" /></div>}
          <span className={styles.status} role="status">
            {(link.phase === 'asking' || link.phase === 'starting') && <><Spinner cell={2} />Getting the code…</>}
            {link.phase === 'scan' && <><Spinner cell={2} />Waiting for your scan…</>}
            {link.phase === 'done' && 'Linked'}
            {link.phase === 'failed' && <span className={styles.problem}>{link.why}</span>}
          </span>
          <p className={styles.risk}>WhatsApp does not allow unofficial clients, so the number you link can be banned. Link a number only if you accept that risk.</p>
          <div className={styles.foot}><Dialog.Close asChild><Button tone="quiet">Close</Button></Dialog.Close>{link.phase === 'failed' && <Button size="small" onClick={onRetry}>Try again</Button>}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
