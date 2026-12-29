import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Permission } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow } from '../design/Form.tsx';
import { act } from '../hub-client/chat.ts';
import { askerName, fetchPeople } from '../hub-client/details.ts';
import { fetchPermissions, shortGrant, type Permissions } from '../hub-client/permissions.ts';

function day(at: number) {
  const then = new Date(at);
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(then.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}

function usePermissions() {
  const [read, setRead] = useState<Permissions>();
  const [names, setNames] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => setRead(await fetchPermissions()), []);
  useEffect(() => {
    void load();
    void fetchPeople().then(next => next && setNames(next));
  }, [load]);
  async function remove(id: string) {
    setRemoving(id);
    setProblem(undefined);
    const done = await act('permission-remove', { id });
    if (!done.ok) setProblem(done.why);
    await load();
    setRemoving(undefined);
    list.current?.focus();
  }
  return { list, read, names, removing, problem, remove, load };
}

export function PermissionsGroup({ children }: { children: ReactNode }) {
  const { list, read, names, removing, problem, remove, load } = usePermissions();
  const rows = read?.kind === 'rows' ? read.rows : [];
  const given = rows.filter(r => !r.config), filed = rows.filter(r => r.config);
  const line = (row: Permission) => {
    const who = askerName(row.who, id => names[id]), short = shortGrant(row.what, who);
    return (
      <FoldRow key={row.id} label={short} aside={row.at ? day(row.at) : undefined}>
        <FormRow label={row.what} description={`${row.source}${who ? `, for ${who}` : ''}.`} below={row.tool && <code>{row.tool}</code>} flush>
          {!row.config && <Button size="small" aria-label={`Remove: ${short}`} busy={removing === row.id} disabled={removing !== undefined && removing !== row.id} onClick={() => void remove(row.id)}>Remove</Button>}
        </FormRow>
      </FoldRow>
    );
  };
  return (
    <FormGroup title="Safety" note={problem} groupRef={list}>
      {children}
      <FoldRow label="Always allowed" aside={read?.kind === 'rows' ? rows.length || 'Nothing yet' : undefined}>
        {!read && <FormRow label="Loading…" />}
        {read?.kind === 'failed' && <FormRow label={read.why}><Button size="small" onClick={() => void load()}>Try again</Button></FormRow>}
        {read?.kind === 'rows' && !rows.length && <FormRow label="Nothing yet" />}
        {given.map(line)}
        {filed.length > 0 && <FoldRow label="Set in files" aside={filed.length}>{filed.map(line)}</FoldRow>}
      </FoldRow>
    </FormGroup>
  );
}
