import { TooltipProvider } from '../design/Tooltip.tsx';
import { Asks } from './Asks.tsx';
import { Call } from './Call.tsx';
import { Doors } from './Doors.tsx';
import { SetupMenu } from './GetKage.tsx';
import { Hero } from './Hero.tsx';
import { Night } from './Night.tsx';
import { Setup } from './Setup.tsx';
import { useWall } from './useWall.ts';
import styles from './landing.module.css';

const SOURCE = 'https://github.com/aloki-alok/kage';

export function Landing() {
  const canvas = useWall();
  return (
    <TooltipProvider>
      <canvas ref={canvas} className={styles.wall} aria-hidden="true" />
      <header className={styles.bar}><div className={styles.nav}>
        <a className={styles.brand} href="#top" data-letters data-cast="16">kage</a>
        <nav aria-label="Main"><a href="docs/">Docs</a><a href={SOURCE}>GitHub</a></nav>
        <SetupMenu />
      </div></header>
      <main id="top"><Hero /><Doors /><Asks /><Call /><Night /><Setup /></main>
      <footer className={styles.foot}>
        <p className={styles.giant} data-letters data-cast="70" aria-hidden="true">kage</p>
        <nav aria-label="Footer"><a href="docs/">Docs</a><a href={SOURCE}>GitHub</a><a href="llms.txt">For agents</a></nav>
      </footer>
    </TooltipProvider>
  );
}
