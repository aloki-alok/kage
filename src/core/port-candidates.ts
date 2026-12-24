type Wanted = { remembered?: number; first: number; spareFrom: number; spares: number; reserved: ReadonlySet<number> }

export function portCandidates({ remembered, first, spareFrom, spares, reserved }: Wanted): number[] {
  const all = [remembered, first, ...Array.from({ length: spares }, (_, i) => spareFrom + i), 0]
  return [...new Set(all.filter((p): p is number => p !== undefined && !reserved.has(p)))]
}
