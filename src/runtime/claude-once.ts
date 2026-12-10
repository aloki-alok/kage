import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'

export const CLAUDE_MISSING = 'The claude command was not found on this Mac.'

type Once = { model: string; system: string; prompt: string; cwd: string; tools: string; allowed?: string; connectors?: string[]; timeoutMs?: number }

export function claudeArgs(o: Once): string[] {
  const connectors = o.connectors
    ? ['--allowedTools', o.connectors.join(','), '--permission-mode', 'dontAsk', '--permission-prompts', 'none']
    : [...o.allowed ? ['--allowedTools', o.allowed] : [], '--strict-mcp-config']
  return ['-p', '--tools', o.tools, ...connectors, '--setting-sources', '', '--no-session-persistence', '--model', o.model, '--system-prompt', o.system]
}

export function claudeOnce(o: Once): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn('claude', claudeArgs(o), { cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', c => { out += c })
    const timer = setTimeout(() => p.kill(), o.timeoutMs ?? 120_000)
    p.on('error', e => { clearTimeout(timer); reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error(CLAUDE_MISSING) : e) })
    p.on('close', code => { clearTimeout(timer); code === 0 ? resolve(out.trim()) : reject(new Error(`claude exited ${code}`)) })
    p.stdin.end(o.prompt)
  })
}

export function emptyRoom(configDir: string): string {
  const room = `${configDir}/standin`
  mkdirSync(room, { recursive: true, mode: 0o700 })
  return room
}
