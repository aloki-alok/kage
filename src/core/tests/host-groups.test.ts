import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { cpuSeconds, labelOf, lsofSockets, procStatTicks, safeName, type Proc } from '../host-procs.ts'
import { resourceGroups, type ResourceReading } from '../host-groups.ts'
import { containerRows, parseInspect, parseStats, sizeBytes } from '../host-containers.ts'

const SECRETS = ['sk-live-PLANTED', 'hunter2', 'AKIAPLANTED', 'PLANTED_TOKEN']
const proc = (pid: number, ppid: number, comm: string, args: string, rss = 100, startedAt = '2026-11-29T00:00:00.000Z'): Proc =>
  ({ pid, ppid, startedAt, residentBytes: rss * 1024 * 1024, label: labelOf(comm, args) })

describe('a process gets a label only from an allowlist', () => {
  test('known tools are named from their command line, without keeping it', () => {
    assert.deepEqual(labelOf('node', 'node /x/typescript/lib/tsserver.js --cancellationPipeName /tmp/a'), { kind: 'language-server', name: 'TypeScript server', evidence: 'its command line names TypeScript server' })
    assert.equal(labelOf('node', 'node /repo/node_modules/.bin/vite --port 5173').name, 'Vite')
    assert.equal(labelOf('node', 'node hub.ts').kind, 'kage')
    assert.equal(labelOf('claude', 'claude --dangerously-skip-permissions').kind, 'claude')
    assert.equal(labelOf('containerd-shim-runc-v2', 'x').name, 'Docker engine')
    assert.equal(labelOf('/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper', '').name, 'Google Chrome')
    assert.deepEqual(labelOf('python3', 'python3 job.py'), { kind: 'process', name: 'python3', evidence: 'grouped by process name only' })
  })
  test('only the program and its script or subcommand name a tool, never words later in the line', () => {
    assert.equal(labelOf('git', 'git commit -m bump vite').kind, 'process')
    assert.equal(labelOf('claude', 'claude -p why does next dev crash').kind, 'claude')
    assert.equal(labelOf('bash', "bash -c 'tail -f vite'").kind, 'process')
    assert.equal(labelOf('node', 'node /repo/node_modules/.bin/next dev --port 3000').name, 'Next.js')
    assert.equal(labelOf('python3', 'python3 -m uvicorn app:app').name, 'uvicorn')
    assert.equal(labelOf('python3', 'python3 manage.py runserver').name, 'Django')
    assert.equal(labelOf('node', 'node /x/@anthropic-ai/claude-code/cli.js').kind, 'claude')
    assert.equal(labelOf('/Applications/Docker.app/Contents/MacOS/Docker Desktop', '').name, 'Docker engine')
    assert.equal(safeName('https://u:pw@h/sk-live-PLANTED'), 'renamed process')
  })
  test('secrets in argv, URLs and environment-shaped titles never reach a label', () => {
    const cases: [string, string][] = [
      ['node', 'node server.js --token=sk-live-PLANTED'],
      ['psql', 'psql postgres://admin:hunter2@db.internal/app'],
      ['API_KEY=AKIAPLANTED', 'API_KEY=AKIAPLANTED node run.js'],
      ['postgres: PLANTED_TOKEN idle', 'postgres: PLANTED_TOKEN idle'],
      ['vite', 'vite --secret PLANTED_TOKEN'],
    ]
    const text = JSON.stringify(cases.map(([c, a]) => labelOf(c, a)))
    for (const s of SECRETS) assert.ok(!text.includes(s), s)
    assert.equal(safeName('API_KEY=AKIAPLANTED'), 'renamed process')
    assert.equal(safeName('postgres: PLANTED_TOKEN idle'), 'renamed process')
  })
})

describe('readers', () => {
  test('lsof sockets keep listening and connected TCP only', () => {
    const text = 'p10\nf3\nn*:5173\nTST=LISTEN\nTQR=0\nf4\nn127.0.0.1:5173->127.0.0.1:50000\nTST=ESTABLISHED\nf5\nn127.0.0.1:6000->1.2.3.4:443\nTST=CLOSE_WAIT\np11\nf3\nn127.0.0.1:50000->127.0.0.1:5173\nTST=ESTABLISHED\n'
    assert.deepEqual(lsofSockets(text), [
      { pid: 10, local: '*:5173', state: 'LISTEN' },
      { pid: 10, local: '127.0.0.1:5173', remote: '127.0.0.1:50000', state: 'ESTABLISHED' },
      { pid: 11, local: '127.0.0.1:50000', remote: '127.0.0.1:5173', state: 'ESTABLISHED' },
    ])
  })
  test('CPU time from ps and from /proc/<pid>/stat', () => {
    assert.equal(cpuSeconds('0:01.25'), 1.25)
    assert.equal(cpuSeconds('1:02:03.50'), 3723.5)
    assert.equal(cpuSeconds('2-00:00:01'), 172801)
    assert.equal(cpuSeconds('soon'), undefined)
    assert.equal(procStatTicks('42 (my (odd) name) S 1 42 42 0 -1 4194304 100 0 0 0 700 300 0 0 20 0 1 0 1000 0 0'), 1000)
  })
})

const reading = (procs: Proc[], cpu: Record<string, number> = {}, over: Partial<ResourceReading> = {}): ResourceReading =>
  ({ monoMs: 0, procs, cpuSeconds: Object.fromEntries(Object.entries(cpu).map(([pid, s]) => [`${pid}@2026-11-29T00:00:00.000Z`, s])), folders: {}, sockets: [], ...over })

describe('processes group under the nearest named ancestor', () => {
  const tree = [
    proc(100, 1, 'node', 'node hub.ts', 200),
    proc(110, 100, 'claude', 'claude', 300),
    proc(120, 110, 'node', 'node /x/tsserver.js', 400),
    proc(121, 120, 'node', 'node typingsInstaller.js', 50),
    proc(130, 110, 'node', 'node /repo/node_modules/.bin/vite', 80),
    proc(131, 130, 'esbuild', 'esbuild --service', 20),
    proc(200, 1, 'node', 'node /other/tsserver.js', 90),
    proc(300, 1, 'python3', 'python3 a.py', 10),
    proc(301, 1, 'python3', 'python3 b.py', 10),
  ]
  test('a dev server keeps its children, and a language server names its parent session as an inference', () => {
    const g = resourceGroups(reading(tree, {}, { folders: { 130: '/repo' } }))
    const by = (name: string) => g.filter(x => x.name === name)
    assert.deepEqual(by('Vite')[0]!.processes.map(p => p.pid), [130, 131])
    assert.equal(by('Vite')[0]!.folder, '/repo')
    const ts = by('TypeScript server')
    assert.equal(ts.length, 2)
    assert.deepEqual(ts.find(t => t.processes[0]!.pid === 120)!.processes.map(p => p.pid), [120, 121])
    assert.deepEqual(ts.find(t => t.processes[0]!.pid === 120)!.parent, { name: 'Claude Code session', pid: 110, inferred: true })
    assert.equal(ts.find(t => t.processes[0]!.pid === 200)!.parent, undefined)
    assert.deepEqual(by('Claude Code session')[0]!.parent, { name: 'Kage hub', pid: 100, inferred: true })
    assert.match(by('Claude Code session')[0]!.evidence.join(' '), /inferred from parent processes; no session record/)
    assert.equal(by('python3')[0]!.residentBytes, 20 * 1024 * 1024)
    assert.deepEqual(g.map(x => x.residentBytes), [...g.map(x => x.residentBytes)].sort((a, b) => b - a))
  })
  test('an engine with several daemons and shims is one total that holds its containers, and so is an app', () => {
    const g = resourceGroups(reading([
      proc(10, 1, 'dockerd', 'dockerd', 40), proc(11, 1, 'containerd', 'containerd', 20),
      proc(20, 1, 'containerd-shim', 'containerd-shim -id x', 8), proc(21, 20, 'crwl-api', 'python -m api', 50),
      proc(30, 1, 'containerd-shim', 'containerd-shim -id y', 8), proc(31, 30, 'mcp', 'mcp', 17),
      proc(40, 1, '/Applications/Slack.app/Contents/MacOS/Slack', '', 100), proc(41, 1, '/Applications/Slack.app/Contents/Frameworks/Slack Helper.app/Contents/MacOS/Slack Helper', '', 60),
    ]))
    assert.deepEqual(g.map(x => [x.name, x.residentBytes / 1024 / 1024, x.processes.length]), [['Docker engine', 143, 6], ['Slack', 160, 2]].sort((a, b) => (b[1] as number) - (a[1] as number)))
  })
  test('a dev server inside a container counts in the engine total, not as its own group', () => {
    const g = resourceGroups(reading([proc(20, 1, 'containerd-shim', 'containerd-shim', 8), proc(21, 20, 'python3', 'python3 -m uvicorn app:app', 50)]))
    assert.deepEqual(g.map(x => [x.name, x.processes.length]), [['Docker engine', 2]])
  })
  test('a parent loop does not hang', () => {
    assert.equal(resourceGroups(reading([proc(5, 6, 'a', 'a'), proc(6, 5, 'b', 'b')])).length, 2)
  })
})

describe('activity is measured over a stated window, and quiet is never called unused', () => {
  const vite = [proc(130, 1, 'node', 'node vite', 80)]
  test('one sample is unknown; CPU used between two is observed; none used is no activity observed', () => {
    assert.equal(resourceGroups(reading(vite, { 130: 5 }))[0]!.activity.state, 'unknown')
    const a = reading(vite, { 130: 5 })
    const busy = resourceGroups(reading(vite, { 130: 5.25 }, { monoMs: 1000 }), a)[0]!
    assert.deepEqual(busy.activity, { state: 'observed', windowMs: 1000, text: 'activity observed: 250 ms of CPU in 1.0 s' })
    assert.equal(busy.cpuPercentOfOneCpu, 25)
    const quiet = resourceGroups(reading(vite, { 130: 5 }, { monoMs: 2000 }), a)[0]!
    assert.equal(quiet.activity.state, 'none')
    assert.match(quiet.activity.text, /in 2\.0 s \(not proof it is unused\)/)
  })
  test('a reused PID with a new start time is not compared with the old process', () => {
    const a = reading(vite, { 130: 5 })
    const reused = [proc(130, 1, 'node', 'node vite', 80, '2026-11-29T01:00:00.000Z')]
    const b: ResourceReading = { ...reading(reused), monoMs: 1000, cpuSeconds: { '130@2026-11-29T01:00:00.000Z': 1 } }
    assert.equal(resourceGroups(b, a)[0]!.activity.state, 'unknown')
  })
  test('client connections are counted on the listening port, and called connected, not busy', () => {
    const sockets = [
      { pid: 130, local: '*:5173', state: 'LISTEN' as const },
      { pid: 130, local: '127.0.0.1:5173', remote: '127.0.0.1:50000', state: 'ESTABLISHED' as const },
      { pid: 130, local: '127.0.0.1:41000', remote: '10.0.0.1:5432', state: 'ESTABLISHED' as const },
    ]
    const g = resourceGroups(reading(vite, {}, { sockets }))[0]!
    assert.deepEqual([g.listening, g.clients], [[5173], 1])
    assert.match(g.evidence.join(' '), /1 client connection \(connected, not proof of requests\)/)
  })
  test('a service whose process went away and came back shows both identities as a possible restart', () => {
    const before = reading([proc(130, 1, 'node', 'node vite', 80)], {}, { folders: { 130: '/repo' } })
    const after = reading([proc(140, 1, 'node', 'node vite', 80, '2026-11-29T00:00:01.000Z')], {}, { monoMs: 1000, folders: { 140: '/repo' } })
    const r = resourceGroups(after, before)[0]!.restart!
    assert.deepEqual([r.gone.pid, r.seen.pid], [130, 140])
    assert.match(r.text, /who restarted it is unknown/)
    assert.equal(resourceGroups(before, before)[0]!.restart, undefined)
  })
})

describe('containers', () => {
  test('sizes in both unit systems', () => {
    assert.deepEqual(['15.94MiB', '1.2MB', '512KiB', '0B', 'lots'].map(sizeBytes), [15.94 * 1024 ** 2, 1.2e6, 512 * 1024, 0, undefined])
  })
  test('a container listed by docker and by podman is one row, inside its engine total, with no environment read', () => {
    const stats = parseStats('858efb8e6b1a\t/api\t1.50%\t15.94MiB / 3.823GiB\nnot-an-id\tx\t1%\t1MiB / 2MiB\n')
    const inspected = parseInspect('858efb8e6b1a6d3b\t2\t2026-11-29T00:00:00Z\t{"8080/tcp":[{"HostIp":"0.0.0.0","HostPort":"8080"}],"9000/tcp":null}\n')
    const rows = containerRows([{ engine: 'docker', stats, inspected }, { engine: 'podman', stats, inspected: new Map() }], e => `${e} engine`)
    assert.deepEqual(rows, [{ engine: 'docker', id: '858efb8e6b1a', name: 'api', cpuPercentOfOneCpu: 1.5, memoryBytes: 15.94 * 1024 ** 2, restarts: 2, startedAt: '2026-11-29T00:00:00Z', ports: [8080], countedIn: 'docker engine', alsoListedBy: 'podman' }])
  })
  test('malformed port JSON gives no ports rather than a crash', () => {
    assert.deepEqual(parseInspect('abcdef123456\t0\t0001-01-01T00:00:00Z\t{oops\n').get('abcdef123456'), { restarts: 0, ports: [] })
  })
})
