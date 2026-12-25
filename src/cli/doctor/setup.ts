import { lstatSync, statSync } from 'node:fs'
import { jevLine, tokenLines, toolsLine } from '../../core/doctor.ts'
import { slackSetup } from '../../core/slack-setup.ts'
import { slackTransport } from '../../core/slack-transport.ts'
import { findClaude } from '../../runtime/claude-bin.ts'
import { settings, settingsExist, settingsProblem } from '../home.ts'
import { dir, onPath, read, runtime, sh, type Group } from './context.ts'

const mode = (f: string) => { try { return (statSync(f).mode & 0o777).toString(8) } catch { return undefined } }

export const setup: Group = () => {
  const tools = toolsLine({ nodeVersion: process.versions.node, claude: !!findClaude(), tmuxNeeded: runtime === 'tmux', tmux: onPath('tmux') })
  if (!settingsExist()) return [tools, ...tokenLines({ hasSettings: false, dir, slack: {} })]
  const problem = settingsProblem()
  if (problem) return [tools, { kind: 'fail', text: `settings: ${problem}. Fix that file in ${dir}, then run kage doctor again`, app: { say: 'A settings file has a mistake, so Kage cannot read it.' } }]
  const loaded = settings(), none = slackSetup(loaded.config, loaded.secrets, loaded.failed()).kind === 'none'
  const j = sh('node', ['src/cli/jev-doctor.ts'])
  const jev = jevLine({ status: j.status ?? 1, out: j.stdout.trim() })
  if (none && mode(`${dir}/secrets.json`) === undefined && mode(`${dir}/env`) === undefined) return [tools, ...(jev ? [jev] : [])]
  const file = read(`${dir}/secrets.json`) !== undefined ? `${dir}/secrets.json` : `${dir}/env`
  const transport = slackTransport(settings())
  const slack = Object.fromEntries((none ? [] : transport === 'http' ? ['user', 'bot'] as const : ['app', 'user', 'bot'] as const).map(k => {
    const status = sh('node', ['src/cli/config.ts', 'check-slack', k], 15000).status
    return [k, status === 0 || status === 1 ? status === 0 : 'unavailable']
  }))
  return [tools, ...tokenLines({ hasSettings: true, dir, file, mode: mode(file), link: (() => { try { return lstatSync(file).isSymbolicLink() } catch { return false } })(), slack, none, transport, failed: settings().failed() }), ...(jev ? [jev] : [])]
}
