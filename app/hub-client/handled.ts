import { plain, plainSlack } from '../../src/core/app-contract.ts';

export type HandledRow = { id: string; key: string; when: string; what: string; title: string; why: string; place?: string; at: number };

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

export function handledRows(rows: Record<string, unknown>[]): HandledRow[] {
  return rows.flatMap(r => {
    const key = text(r.thread), when = text(r.when), what = text(r.what), why = text(r.why), at = Date.parse(text(r.handledAt) ?? ''), place = plain(r.place);
    if (!key || !when || !what || !why || Number.isNaN(at)) return [];
    return [{ id: `${key}:${at}:${what}`, key, when, what, title: plainSlack(what), why: r.sure === true ? why : `${why}, so this is probably handled`, ...(place && { place }), at }];
  });
}

export const reopenFields = (h: HandledRow) => ({ thread: h.key, when: h.when, what: h.what, action: 'reopen' });
