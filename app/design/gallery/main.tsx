import { createRoot } from 'react-dom/client';
import '../tokens.css';
import { Scene, type SceneName } from './Scenes.tsx';
import { Library } from './Library.tsx';
import { Parts, OverlayDemo, type OverlayName } from './Parts.tsx';
import styles from './gallery.module.css';

const scenes: SceneName[] = ['needs', 'done', 'stress', 'empty', 'loading', 'offline'];
const overlays: OverlayName[] = ['dialog', 'toast'];

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'needs';
const theme = params.get('theme');
const overlay = overlays.find(name => name === params.get('overlay'));
const menuOpen = params.get('overlay') === 'menu';
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;

const scene = scenes.find(name => name === view);
const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    scene
      ? <><Scene scene={scene} panel={params.get('panel') !== '0'} menuOpen={menuOpen} /><span className={styles.lights} aria-hidden><i /><i /><i /></span>{overlay && <OverlayDemo overlay={overlay} />}</>
      : view === 'library' ? <Library /> : <Parts />,
  );
}
