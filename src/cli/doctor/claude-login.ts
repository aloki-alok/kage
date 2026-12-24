import { loginLine } from '../../core/claude-login.ts'
import { readClaudeLogin } from '../../runtime/claude-login.ts'
import { settings } from '../home.ts'
import { dir, type Group } from './context.ts'

export const claudeLogin: Group = async () => {
  const login = await readClaudeLogin({ dir, hasToken: !!settings().secrets.claudeToken })
  return [login ? loginLine(login, Date.now()) : { kind: 'note', text: 'claude auth status gave no answer, so Kage cannot say when its Claude login ends', app: { say: 'Kage could not read when its Claude sign-in ends.' } }]
}
