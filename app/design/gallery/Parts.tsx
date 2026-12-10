import { Mark, Spinner } from '../Mark.tsx';
import { Button, IconButton, Kbd } from '../Button.tsx';
import { Glyph } from '../Glyph.tsx';
import { Label } from '../Label.tsx';
import { Cast } from '../Cast.tsx';
import { Hero } from '../Hero.tsx';
import { Tallies, Tally } from '../Tally.tsx';
import { List, ListRow } from '../List.tsx';
import { Dialog, Toasts } from '../Overlays.tsx';
import { StepLine } from '../Chat.tsx';
import { EmptyState, Skeleton, Banner } from '../Feedback.tsx';
import styles from './gallery.module.css';

const marks = ['needs', 'work', 'done', 'failed', 'watch', 'sched', 'plug'] as const;

function Sheet() {
  return (
    <div className={styles.sheet}>
      <section><Label>Marks</Label><div className={styles.line}>{marks.map(kind => <span key={kind} className={styles.chip}><Mark kind={kind} />{kind}</span>)}</div></section>
      <section><Label>Buttons</Label>
        <div className={styles.line}><Button tone="primary">Retry</Button><Button>Not now</Button><Button tone="quiet">Copy</Button><Button tone="primary" busy>Retrying</Button><Button disabled>Off</Button></div>
        <div className={styles.line}><Button size="small">Small</Button><IconButton label="Edit"><Glyph name="pen" /></IconButton><IconButton label="Panel" pressed><Glyph name="panel" /></IconButton><Kbd>⌘K</Kbd><Spinner /></div>
      </section>
      <section><Label>Steps</Label>
        <StepLine state="live" text="Reading the dialer log" />
        <StepLine state="done" text="Read 4 log files and ran 2 queries" took="38s" onOpen={() => undefined} />
        <StepLine state="failed" text="Could not reach the billing database" took="12s" onOpen={() => undefined} />
      </section>
      <section><Label aside="04">Connectors</Label>
        <List label="Connectors">
          <ListRow mark={<Mark kind="done" />} title="Slack" detail="Two workspaces" action={<Button size="small" tone="quiet">Manage</Button>} />
          <ListRow mark={<Mark kind="done" />} title="GitHub" detail="sam-test" action={<Button size="small" tone="quiet">Manage</Button>} />
          <ListRow mark={<Mark kind="needs" />} title="Email" detail="The sign-in expired" action={<Button size="small" tone="primary">Reconnect</Button>} />
          <ListRow mark={<Mark kind="idle" />} title="WhatsApp" detail="Not connected" action={<Button size="small">Connect</Button>} />
        </List>
      </section>
      <section><Label>Hub down</Label><Banner onRetry={() => undefined}>Kage's hub is not running on this Mac.</Banner><div className={styles.gap} /><Banner onRetry={() => undefined} retrying>Trying the hub again.</Banner></section>
      <section><Label>Loading</Label><Skeleton lines={[60, 90, 75]} /></section>
      <section><Label>Empty</Label><EmptyState glyph="zz" lead="No jobs yet" action={<Button>New job</Button>}>Ask Kage to watch something or run a check on a clock.</EmptyState></section>
      <section><Label>Hero</Label><Hero word="kage" /></section>
      <section><Label>Tallies</Label><Tallies><Tally value={5} label="need you" tone="needs" onOpen={() => {}} /><Tally index={1} value={0} label="working now" /><Tally index={2} value={27.48} label="spent today" format={n => `$${n.toFixed(2)}`} /></Tallies></section>
      <section><Label>Cast</Label><div className={styles.line}><Cast text="kage" size="word" /><Cast text="ok" size="glyph" /></div></section>
    </div>
  );
}

export function Parts() {
  return (
    <div className={styles.parts}>
      <div data-theme="light" className={styles.half}><Sheet /></div>
      <div data-theme="dark" className={styles.half}><Sheet /></div>
    </div>
  );
}

export type OverlayName = 'dialog' | 'toast';

export function OverlayDemo({ overlay }: { overlay: OverlayName }) {
  if (overlay === 'dialog') {
    return <Dialog open onOpenChange={() => undefined} title="Stop this job?" description="Watch deploy alerts stops now. Its memory stays, so you can start it again." actions={<><Button>Keep it</Button><Button tone="primary">Stop job</Button></>} />;
  }
  return <Toasts items={[{ id: 'a', text: 'Archived the chat', mark: 'done', action: { label: 'Undo', onClick: () => undefined } }]} onDismiss={() => undefined} />;
}
