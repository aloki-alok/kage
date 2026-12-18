const SHOWN = 6;

export function visibleSteps<T>(steps: readonly T[], all: boolean): { shown: readonly T[]; hidden: number } {
  const shown = all ? steps : steps.slice(-SHOWN);
  return { shown, hidden: steps.length - shown.length };
}
