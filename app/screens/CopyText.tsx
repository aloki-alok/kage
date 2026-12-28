import { useState } from 'react';
import { Button } from '../design/Button.tsx';
import { copyText } from '../host/prefs.ts';
import styles from './Options.module.css';

export function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <span className={styles.made}><code>{text}</code><Button size="small" onClick={() => void copyText(text).then(setCopied)}>{copied ? 'Copied' : 'Copy'}</Button></span>;
}
