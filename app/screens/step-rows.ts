import type { WorkStep } from '../hub-client/chat.ts';
import { visibleSteps } from '../design/steps-view.ts';

export type StepRow = { id: string; title: string; output?: string; failed: boolean };

export function stepRows(steps: readonly WorkStep[], all: boolean): { rows: StepRow[]; hidden: number } {
  const { shown, hidden } = visibleSteps(steps, all);
  const rows = shown.map(s => ({ id: s.id, title: s.title || s.tool, ...(s.result?.text && { output: s.result.text.trimEnd() }), failed: s.result?.failed === true }));
  return { rows, hidden };
}
