type Answer = { ok: boolean; why?: string };
type Screen<V> = { show: (view: V) => void; trouble: (why: string | undefined) => void; saving: (count: number) => void };

export function saveQueue<V>(first: V, screen: Screen<V>) {
  let view = first, waiting = 0, chain: Promise<unknown> = Promise.resolve();
  const put = (next: V) => { view = next; screen.show(next); };
  function save<A extends Answer>(apply: (view: V) => V, send: () => Promise<A>, done?: (answer: A) => Promise<void>): Promise<boolean> {
    if (waiting === 0) screen.trouble(undefined);
    screen.saving(++waiting);
    const run = async () => {
      const before = view, tried = apply(before);
      put(tried);
      try {
        const answer = await send();
        if (answer.ok) await done?.(answer);
        else {
          if (view === tried) put(before);
          screen.trouble(answer.why);
        }
        return answer.ok;
      } finally { screen.saving(--waiting); }
    };
    const saved = chain.then(run, run);
    chain = saved;
    return saved;
  }
  return { put, save };
}
