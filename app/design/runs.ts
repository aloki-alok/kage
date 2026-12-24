export type RunCell = 'ok' | 'failed' | 'none'

export const RUN_CELLS = 16

export function parseRuns(runs: string): RunCell[] {
  const cells = [...runs.slice(-RUN_CELLS)].map((c): RunCell => (c === 'x' ? 'failed' : c === 'o' ? 'ok' : 'none'))
  return [...Array<RunCell>(RUN_CELLS - cells.length).fill('none'), ...cells]
}

export function describeRuns(cells: readonly RunCell[]): string {
  const ok = cells.filter(c => c === 'ok').length
  const failed = cells.filter(c => c === 'failed').length
  if (ok + failed === 0) return 'No runs yet'
  return `Last ${ok + failed} runs: ${ok} ok, ${failed} failed`
}
