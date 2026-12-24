import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import { App } from './App.tsx';
import { PhoneGate } from './PhoneGate.tsx';
import { TooltipProvider } from '../design/Tooltip.tsx';
import { alwaysPhone } from '../design/phone.ts';
import { throughDoor } from '../hub-client/door.ts';
import { keepShell } from '../host/offline-shell.ts';
import { applyTheme, savedTheme } from '../host/theme.ts';

applyTheme(savedTheme());
if (throughDoor) {
  alwaysPhone();
  void keepShell();
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<TooltipProvider>{throughDoor ? <PhoneGate /> : <App />}</TooltipProvider>);
