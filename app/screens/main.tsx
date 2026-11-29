import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import { App } from './App.tsx';

if ('__TAURI__' in window) document.documentElement.dataset.glass = '';

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
