import { createRoot } from 'react-dom/client';
import '../tokens.css';
import { Library } from './Library.tsx';
import { Components } from './Components.tsx';
import { Screen, type ScreenName } from './Screens.tsx';
import { TooltipProvider } from '../Tooltip.tsx';

const params = new URLSearchParams(location.search);
const theme = params.get('theme');
const page = params.get('page');
const SCREENS: readonly string[] = ['main', 'thread', 'loading', 'empty', 'failed', 'many', 'files'];
const screen = params.get('screen') ?? 'main';
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;

const root = document.getElementById('root');
const view = page === 'components' ? <TooltipProvider><Components /></TooltipProvider> : page === 'screen' && SCREENS.includes(screen) ? <Screen name={screen as ScreenName} /> : <Library />;
if (root) createRoot(root).render(view);
