import { useCallback, useEffect, useState } from 'react';
import type { Permission } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow } from '../design/Form.tsx';
import { act } from '../hub-client/chat.ts';
import { askerName, fetchPeople } from '../hub-client/details.ts';
import { fetchPermissions, type Permissions } from '../hub-client/permissions.ts';

const SHOWN = 5;

function day(at: number) {
  const then = new Date(at);
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(then.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}

function from(row: Permission, names: Record<string, string>): string {
  const who = askerName(row.who, id => names[id]);
  return `${row.source}${who ? `, for ${who}` : ''}.`;
}

function usePermissions() {
  const [read, setRead] = useState<Permissions>();
  const [names, setNames] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<string>();
  const [problem, setProblem] = useState<string>();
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
  }
  return { read, names, removing, problem, remove, load };
}

export function PermissionsGroup() {
  const { read, names, removing, problem, remove, load } = usePermissions();
  const [all, setAll] = useState(false);
  const rows = read?.kind === 'rows' ? read.rows : [];
  const given = rows.filter(r => !r.config), filed = rows.filter(r => r.config);
  const line = (row: Permission) => (
    <FoldRow key={row.id} label={row.what} aside={row.at ? day(row.at) : undefined}>
      <FormRow label={row.what} description={from(row, names)} below={row.tool && <code>{row.tool}</code>} flush>
        {!row.config && <Button size="small" aria-label={`Remove: ${row.what}`} busy={removing === row.id} disabled={removing !== undefined} onClick={() => void remove(row.id)}>Remove</Button>}
      </FormRow>
    </FoldRow>
  );
  return (
    <FormGroup title="Always allowed" note={problem}>
      {!read && <FormRow label="Loading…" />}
      {read?.kind === 'failed' && <FormRow label={read.why}><Button size="small" onClick={() => void load()}>Try again</Button></FormRow>}
      {read?.kind === 'rows' && !rows.length && <FormRow label="Nothing yet" />}
      {(all ? given : given.slice(0, SHOWN)).map(line)}
      {!all && given.length > SHOWN && <FormRow label={`${given.length - SHOWN} more`}><Button size="small" onClick={() => setAll(true)}>Show all</Button></FormRow>}
      {filed.length > 0 && <FoldRow label={`${filed.length} set in files`}>{filed.map(line)}</FoldRow>}
    </FormGroup>
  );
}
