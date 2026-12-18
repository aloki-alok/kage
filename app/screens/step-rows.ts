import type { WorkStep } from '../hub-client/chat.ts';

export type StepRow = { id: string; title: string; output?: string; failed: boolean };

const SHOWN = 6;

export function stepRows(steps: readonly WorkStep[], all: boolean): { rows: StepRow[]; hidden: number } {
  const shown = all ? steps : steps.slice(-SHOWN);
  const rows = shown.map(s => ({ id: s.id, title: s.title || s.tool, ...(s.result?.text && { output: s.result.text.trimEnd() }), failed: s.result?.failed === true }));
  return { rows, hidden: steps.length - shown.length };
}
