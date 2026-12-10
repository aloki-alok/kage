import { spawn } from 'node:child_process'

type Dial = { KAGE_CALL_REASON: string; KAGE_CALL_PHONE?: string } & ({ KAGE_CALL_CODE: string } | { KAGE_CALL_WHO: string })

export function callOwner(command: string | null | undefined, voice: { issueCode: () => string } | undefined, reason: string, phone?: string): Promise<string> {
  if (!command) return Promise.resolve('no connectors.call.command')
  if (!voice) return Promise.resolve('voice is off (voiceToken)')
  return dial(command, { KAGE_CALL_CODE: voice.issueCode(), KAGE_CALL_REASON: reason.slice(0, 300), ...phone && { KAGE_CALL_PHONE: phone } })
}

export function callPerson(command: string | null | undefined, who: string, reason: string): Promise<string> {
  if (!command) return Promise.resolve('no connectors.call.command')
  return dial(command, { KAGE_CALL_WHO: who, KAGE_CALL_REASON: reason.slice(0, 300) })
}

function dial(command: string, vars: Dial): Promise<string> {
  const { KAGE_CALL_CODE: _, KAGE_CALL_WHO: __, KAGE_CALL_PHONE: ___, ...env } = process.env
  const p = spawn(command, { shell: true, stdio: 'ignore', env: { ...env, ...vars } })
  const timer = setTimeout(() => p.kill(), 60_000)
  return new Promise(res => { p.on('error', e => res(String(e))); p.on('close', code => { clearTimeout(timer); res(code === 0 ? '' : `dialer exited ${code ?? 'on timeout'}`) }) })
}
