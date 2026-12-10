import { createRoot } from 'react-dom/client';
import '../tokens.css';
import { Library } from './Library.tsx';

const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;

const root = document.getElementById('root');
if (root) createRoot(root).render(<Library />);
