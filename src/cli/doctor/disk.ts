import { diskLine } from '../../core/low-disk.ts'
import { computerFacts } from '../../runtime/computer-facts.ts'
import type { Group } from './context.ts'

export const disk: Group = async () => {
  const { freeBytes } = await computerFacts()
  return freeBytes === undefined ? [] : [diskLine(freeBytes)]
}
