import { runnerLine, type RunnerHealth } from '../../core/runner-health.ts'
import { askHub } from '../home.ts'
import type { Group } from './context.ts'

export const runner: Group = async () => {
  const { runner: now } = await askHub<{ runner?: RunnerHealth }>({ type: 'health' }, 3000).catch(() => ({ runner: undefined }))
  const line = now && runnerLine(now)
  return line ? [line] : []
}
