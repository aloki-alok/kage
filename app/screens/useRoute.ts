import { useEffect, useRef, useState } from 'react';
import { rowId, type SideRow } from '../hub-client/sidebar.ts';
import { writePref } from '../host/prefs.ts';
import { createRoutes } from './route.ts';
import type { Section } from './Settings.tsx';

export function useRoute() {
  const [routes] = useState(() => createRoutes(history));
  const [{ here, behind }, setShown] = useState(routes.now);
  useEffect(() => routes.watch(setShown), [routes]);
  return {
    here,
    view: behind.at === 'chat' ? 'row' as const : behind.at,
    section: behind.at === 'settings' ? behind.section : 'you',
    creating: here.at === 'new',
    go: routes.go,
    replace: routes.replace,
    leave: routes.leave,
    popped: routes.popped,
    openSettings: (section: Section = 'you') => routes.go({ at: 'settings', section }),
    openConnectors: () => routes.go({ at: 'connectors' }),
  };
}

type Followed = { row: SideRow | undefined; complete: boolean; setOpenRow: (row: SideRow | undefined) => void; onBack: () => void };

export function useFollowRoute({ here, replace, popped }: ReturnType<typeof useRoute>, { row, complete, setOpenRow, onBack }: Followed) {
  const visited = useRef(new Map<string, SideRow>()), back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
    if (row) visited.current.set(rowId(row), row);
  });
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const to = popped(event.state);
      if (to.at === 'chat') {
        setOpenRow(visited.current.get(to.id));
        writePref('kage.open', to.id);
      }
      back.current();
    };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, [popped, setOpenRow]);
  useEffect(() => {
    if (complete && row && here.at === 'chat' && here.id !== rowId(row)) replace({ at: 'chat', id: rowId(row) });
  }, [complete, row, here, replace]);
}
