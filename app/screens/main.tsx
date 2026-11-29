import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import { App } from './App.tsx';
import { glassInMacApp } from '../host/glass.ts';

glassInMacApp();

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
