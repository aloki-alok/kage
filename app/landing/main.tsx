import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import './page.css';
import { Landing } from './Landing.tsx';

const root = document.getElementById('root');
if (root) createRoot(root).render(<Landing />);
