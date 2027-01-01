import { spawnSync } from 'node:child_process'

export type Output = { json: boolean; jq?: string; args: string[] }

export function outputFlags(argv: string[]): Output {
  const args: string[] = []
  let json = false, jq: string | undefined
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') json = true
    else if (argv[i] === '--jq') {
      jq = argv[++i]
      if (jq === undefined) { console.error('--jq takes a filter, such as --jq ".[].id"'); process.exit(2) }
      json = true
    } else args.push(argv[i]!)
  }
  return { json, ...jq !== undefined && { jq }, args }
}

function runFilter(jq: string, input: string, stdout: 'inherit' | 'ignore') {
  const r = spawnSync('jq', [jq], { input, stdio: ['pipe', stdout, 'pipe'], encoding: 'utf8' })
  if ((r.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') { console.error('--jq needs jq on your PATH (macOS: brew install jq). --json alone prints the same rows.'); process.exit(1) }
  process.stderr.write(r.stderr ?? '')
  if (r.status) process.exit(/compile error/.test(r.stderr ?? '') ? 2 : 1)
}

export const checkFilter = (jq?: string) => { if (jq !== undefined) runFilter(jq, '', 'ignore') }

export async function printJson(value: unknown, jq?: string): Promise<void> {
  const text = `${JSON.stringify(value, null, 2)}\n`
  if (jq === undefined) { await new Promise<void>(done => process.stdout.write(text, () => done())); return }
  runFilter(jq, text, 'inherit')
}
