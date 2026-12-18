import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import { App } from './App.tsx';
import { TooltipProvider } from '../design/Tooltip.tsx';
import { applyTheme, savedTheme } from '../host/theme.ts';

applyTheme(savedTheme());

const root = document.getElementById('root');
if (root) createRoot(root).render(<TooltipProvider><App /></TooltipProvider>);
