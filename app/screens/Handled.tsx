import { useState } from 'react';
import { HandledList } from '../design/HandledList.tsx';
import { ageLabel } from '../hub-client/age-label.ts';
import { act } from '../hub-client/chat.ts';
import { reopenFields, type HandledRow } from '../hub-client/handled.ts';

type Tried = { busy: true } | { problem: string };

export function Handled({ rows }: { rows: readonly HandledRow[] }) {
  const [tried, setTried] = useState<Record<string, Tried>>({});
  async function reopen(row: HandledRow) {
    setTried(t => ({ ...t, [row.id]: { busy: true } }));
    const reply = await act('inbox', reopenFields(row));
    if (!reply.ok) setTried(t => ({ ...t, [row.id]: { problem: reply.why } }));
  }
  return <HandledList items={rows.map(row => {
    const state = tried[row.id], age = ageLabel(row.at, Date.now());
    return { id: row.id, question: row.title, why: row.why, from: row.place, age: /^\d+[mhd]$/.test(age) ? `${age} ago` : age, busy: state !== undefined && 'busy' in state, problem: state && 'problem' in state ? state.problem : undefined, onReopen: () => void reopen(row) };
  })} />;
}
