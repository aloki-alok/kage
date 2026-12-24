const UNDO_MS = 5_000;

type Later = (run: () => void) => () => void;
const afterUndo: Later = run => { const timer = setTimeout(run, UNDO_MS); return () => clearTimeout(timer); };

export function heldBack(later: Later = afterUndo) {
  const held = new Map<string, { cancel: () => void; run: () => void }>();
  function take(id: string) {
    const entry = held.get(id);
    entry?.cancel();
    held.delete(id);
    return entry;
  }
  return {
    hold(id: string, run: () => void) { held.set(id, { run, cancel: later(() => take(id)?.run()) }); },
    drop: (id: string) => take(id) !== undefined,
    any: () => held.size > 0,
    flush() { for (const id of [...held.keys()]) take(id)?.run(); },
  };
}
