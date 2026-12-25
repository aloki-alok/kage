import { useCallback, useEffect, useRef, useState } from 'react';
import type { Permission } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow, MoreRow } from '../design/Form.tsx';
import { act } from '../hub-client/chat.ts';
import { askerName, fetchPeople } from '../hub-client/details.ts';
import { fetchPermissions, shortGrant, type Permissions } from '../hub-client/permissions.ts';

const SHOWN = 5;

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
    void fetchPeople().then(setNames);
  }, [load]);
  async function remove(id: string) {
    setRemoving(id);
    setProblem(undefined);
    const done = await act('permission-remove', { id });
    if (!done.ok) setProblem(done.why);
    await load();
    setRemoving(undefined);
    if (done.ok) list.current?.focus();
  }
  return { list, read, names, removing, problem, remove, load };
}

export function PermissionsGroup() {
  const { list, read, names, removing, problem, remove, load } = usePermissions();
  const [all, setAll] = useState(false);
  const rows = read?.kind === 'rows' ? read.rows : [];
  const given = rows.filter(r => !r.config), filed = rows.filter(r => r.config);
  const line = (row: Permission) => {
    const who = askerName(row.who, id => names[id]), short = shortGrant(row.what, who);
    return (
      <FoldRow key={row.id} label={short} aside={row.at ? day(row.at) : undefined}>
        <FormRow label={row.what} description={`${row.source}${who ? `, for ${who}` : ''}.`} below={row.tool && <code>{row.tool}</code>} flush>
          {!row.config && <Button size="small" aria-label={`Remove: ${short}`} busy={removing === row.id} disabled={removing !== undefined} onClick={() => void remove(row.id)}>Remove</Button>}
        </FormRow>
      </FoldRow>
    );
  };
  return (
    <FormGroup title="Always allowed" note={problem} groupRef={list}>
      {!read && <FormRow label="Loading…" />}
      {read?.kind === 'failed' && <FormRow label={read.why}><Button size="small" onClick={() => void load()}>Try again</Button></FormRow>}
      {read?.kind === 'rows' && !rows.length && <FormRow label="Nothing yet" />}
      {(all ? given : given.slice(0, SHOWN)).map(line)}
      {!all && given.length > SHOWN && <MoreRow label={`Show all ${given.length}`} onSelect={() => setAll(true)} />}
      {filed.length > 0 && <FoldRow label={`${filed.length} set in files`}>{filed.map(line)}</FoldRow>}
    </FormGroup>
  );
}
