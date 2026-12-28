import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { claudeBin } from './claude-bin.ts'
import { log } from './log.ts'

const KILL_AFTER_MS = 3000
export const GITHUB_READS = ['gh pr view', 'gh pr list', 'gh issue view', 'gh issue list'].map(c => `Bash(${c}:*)`).join(' ')
export const CLAUDE_MISSING = 'The claude command was not found on this Mac.'

export function claudeOnce(o: { model: string; system: string; prompt: string; cwd: string; tools: string; allowed?: string; timeoutMs?: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(claudeBin(), ['-p', '--tools', o.tools, ...(o.allowed ? ['--allowedTools', o.allowed] : []), '--strict-mcp-config', '--setting-sources', '',
      '--no-session-persistence', '--model', o.model, '--system-prompt', o.system], { cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', c => { out += c })
    const limit = o.timeoutMs ?? 120_000
    const timer = setTimeout(() => p.kill(), limit), hard = setTimeout(() => { p.kill('SIGKILL'); p.stdout.destroy(); p.stderr.destroy() }, limit + KILL_AFTER_MS)
    const done = () => { clearTimeout(timer); clearTimeout(hard) }
    p.on('error', e => { done(); reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error(CLAUDE_MISSING) : e) })
    p.on('close', code => { done(); code === 0 ? resolve(out.trim()) : reject(new Error(`claude exited ${code}`)) })
    p.stdin.on('error', e => log('claude stopped reading its prompt', e.message))
    p.stdin.end(o.prompt)
  })
}

export function emptyRoom(configDir: string): string {
  const room = `${configDir}/standin`
  mkdirSync(room, { recursive: true, mode: 0o700 })
  return room
}
