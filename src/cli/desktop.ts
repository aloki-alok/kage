import { spawnSync } from 'node:child_process'
import { readFileSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHOICE, details, fullDisk, reasonFrom, STEPS, Stuck, STUCK } from '../core/install-plan.ts'
import { currentLink, versionOf } from '../runtime/core-files.ts'
import { prepare } from '../runtime/desktop-start.ts'
import { coreEnv } from '../runtime/service-run.ts'
import { askSocket } from '../runtime/hub-client.ts'
import { lockHeld } from '../runtime/hub-lock.ts'
import { ENV_FILE, HUB_LOG, SOCK } from './home.ts'

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const SUPPORT = join(process.env.HOME!, 'Library', 'Application Support', 'Kage')
const out = (line: string) => writeSync(1, `${line}\n`)
const read = (of: () => string, otherwise: string) => { try { return of() } catch { return otherwise } }

async function signedInUrl() {
  const at = await prepare({
    bundle: ROOT, support: SUPPORT, envFile: ENV_FILE, env: process.env, waitMs: 60_000, say: step => out(`step ${step}`),
    chosen: process.argv.includes('--use-this-app'), locked: () => lockHeld(join(dirname(ENV_FILE), 'hub.lock')),
    answers: () => askSocket(SOCK, { type: 'board' }, 2_000).then(() => true, () => false),
  })
  const core = at.kind === 'core' ? at.dir : undefined
  if (core) out(`step ${STEPS.open}`)
  const done = spawnSync(core ? join(core, 'node', 'bin', 'node') : process.execPath, [join(core ?? ROOT, 'src', 'cli', 'app.ts'), 'url'],
    { encoding: 'utf8', timeout: 90_000, ...core && { env: coreEnv(core, process.env) } })
  if (done.status === 0) return done.stdout.trim()
  throw new Stuck(at.kind === 'terminal' && at.ifStuck || reasonFrom(done.stderr ?? ''), { cause: done.stderr || done.error?.message })
}

try {
  out(await signedInUrl())
} catch (e) {
  const said = e instanceof Stuck ? e.message : fullDisk(String(e)) ? STUCK.full : STUCK.unknown
  const cause = e instanceof Error ? String(e.cause ?? (e instanceof Stuck ? '' : e.stack)) : String(e)
  if (CHOICE.includes(said)) out('choose')
  out(`details ${JSON.stringify(details({ app: read(() => versionOf(ROOT), 'unknown'), core: read(() => versionOf(currentLink(SUPPORT)), 'none'), said, cause, log: read(() => readFileSync(HUB_LOG, 'utf8'), '') }))}`)
  writeSync(2, `${said}\n`)
  process.exit(1)
}
