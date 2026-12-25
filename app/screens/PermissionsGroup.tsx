import { useCallback, useEffect, useState } from 'react';
import type { Permission } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { ExactName, FormGroup, FormRow } from '../design/Form.tsx';
import { act } from '../hub-client/chat.ts';
import { askerName, fetchPeople } from '../hub-client/details.ts';
import { fetchPermissions, type Permissions } from '../hub-client/permissions.ts';

const SHOWN = 8;
const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function about(row: Permission, names: Record<string, string>): string {
  if (row.config) return `${row.source}. Change it there.`;
  const who = askerName(row.who, id => names[id]);
  return `${row.source}${who ? `, for ${who}` : ''}. ${row.at ? `Given ${day(row.at)}.` : 'Date not recorded.'}`;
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
  return (
    <FormGroup title="Always allowed" note={problem ?? (rows.length ? 'Removing one takes effect on the next request.' : undefined)}>
      {!read && <FormRow label="Loading…" />}
      {read?.kind === 'failed' && <FormRow label={read.why}><Button onClick={() => void load()}>Try again</Button></FormRow>}
      {read?.kind === 'rows' && !rows.length && <FormRow label="Nothing yet. An always you give shows here." />}
      {(all ? rows : rows.slice(0, SHOWN)).map(row => (
        <FormRow key={row.id} label={row.what} description={about(row, names)} below={row.tool && <ExactName name={row.tool} />} flush>
          {!row.config && <Button aria-label={`Remove: ${row.what}`} busy={removing === row.id} disabled={removing !== undefined} onClick={() => void remove(row.id)}>Remove</Button>}
        </FormRow>
      ))}
      {!all && rows.length > SHOWN && <FormRow label={`${rows.length - SHOWN} more`}><Button onClick={() => setAll(true)}>Show all</Button></FormRow>}
    </FormGroup>
  );
}
