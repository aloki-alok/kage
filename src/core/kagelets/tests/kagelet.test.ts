import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { askable } from '../people.ts'
import { builtinTools, budgetLeft, capCheck, chainErrors, costFlags, grantRefusal, parseKagelet, resultLine, revokeTool, rowLine, setPaused, addAllow, kageletFile, kageletRows, starterFile, type Kagelet, type KageletRow } from '../kagelet.ts'

const file = (head: string, body = 'Post a summary of the deploy log.') => `---\n${head}\n---\n${body}\n`
const LINK = 'https://test.slack.com/archives/CTEST1/p1700000000123456'

describe('a kagelet file', () => {
  test('is never named memory, the old memory folder\'s name', () => {
    assert.match((parseKagelet('memory', file(`thread: ${LINK}\nschedule: 0 9 * * 1-5`)) as { error: string }).error, /name/)
  })
  test('gives its thread lane, schedule, grant and job', () => {
    assert.deepEqual(parseKagelet('deploys', file(`thread: ${LINK}\nschedule: 0 9 * * 1-5\ntools: WebSearch,  WebFetch`)), {
      name: 'deploys', key: 'CTEST1:1700000000.123456#side-kagelet-deploys', link: LINK, cron: '0 9 * * 1-5', tools: ['WebSearch', 'WebFetch'], job: 'Post a summary of the deploy log.', paused: false, by: 'owner', why: '', model: 'sonnet', modelWhy: '',
    })
  })
  test('a people line names who may ask it for work: Slack ids, kept on save; a bad id or a second line is refused', () => {
    const k = parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\npeople: U0AAA1, W0BBB2`)) as Kagelet
    assert.deepEqual(k.people, ['U0AAA1', 'W0BBB2'])
    const text = kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: [], job: 'Report.', by: 'kage', why: '', people: k.people }) as string
    assert.deepEqual((parseKagelet('x', text) as Kagelet).people, ['U0AAA1', 'W0BBB2'])
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *`)) as Kagelet).people, undefined)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\npeople: alice`)) as { error: string }).error, /people/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\npeople: U0AAA1\npeople: U0CCC3`)) as { error: string }).error, /people/)
  })
  test('only a running kagelet in that exact thread, with that person on its people line, takes their ask', () => {
    const k = (name: string, o: Partial<Kagelet> = {}) => ({ ...(parseKagelet(name, file(`thread: ${LINK}\nschedule: 0 9 * * *\npeople: U0AAA1`)) as Kagelet), ...o })
    const all = [k('fude'), k('quiet', { paused: true }), k('closed', { people: undefined }), k('elsewhere', { key: 'CTEST1:1700000000.999999#side-kagelet-elsewhere' })]
    assert.deepEqual(askable(all, 'CTEST1', '1700000000.123456').map(x => x.name), ['fude'])
    assert.deepEqual(askable(all, 'CTEST1', '1700000000.12345').map(x => x.name), [])
    assert.equal(askable(all, 'CTEST1', '1700000000.123456', 'fude', 'U0AAA1')[0]?.name, 'fude')
    assert.deepEqual(askable(all, 'CTEST1', '1700000000.123456', 'fude', 'U0OTHER'), [])
    assert.deepEqual(askable(all, 'CTEST1', '1700000000.123456', 'quiet', 'U0AAA1'), [])
  })
  test('an owners line names owners: Slack ids, kept on save; a bad id or a second line is refused (the count cap is a hub setting)', () => {
    const k = parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\nowners: U0AAA1, U0BBB2`)) as Kagelet
    assert.deepEqual(k.owners, ['U0AAA1', 'U0BBB2'])
    const text = kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: [], job: 'Report.', by: 'kage', why: '', owners: k.owners }) as string
    assert.deepEqual((parseKagelet('x', text) as Kagelet).owners, ['U0AAA1', 'U0BBB2'])
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *`)) as Kagelet).owners, undefined)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\nowners: alice`)) as { error: string }).error, /owners/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\nowners: U0AAA1\nowners: U0CCC3`)) as { error: string }).error, /owners/)
  })
  test('an owner may ask it for work in its thread with no people line, and nobody else may', () => {
    const k = parseKagelet('fude', file(`thread: ${LINK}\nschedule: 0 9 * * *\nowners: U0AAA1`)) as Kagelet
    assert.deepEqual(askable([k], 'CTEST1', '1700000000.123456').map(x => x.name), ['fude'])
    assert.equal(askable([k], 'CTEST1', '1700000000.123456', 'fude', 'U0AAA1')[0]?.name, 'fude')
    assert.deepEqual(askable([k], 'CTEST1', '1700000000.123456', 'fude', 'U0OTHER'), [])
  })
  test('allow lines are the owner\'s rules: one per line, kept on save, and a rule must start with a command word', () => {
    const head = `thread: ${LINK}\nschedule: 0 9 * * *\ntools: all\nallow: git push --force origin feat/*\nallow:   curl -X POST https://hooks.example.com/staging/*  `
    const k = parseKagelet('x', file(head)) as Kagelet
    assert.deepEqual(k.allow, ['git push --force origin feat/*', 'curl -X POST https://hooks.example.com/staging/*'])
    const text = kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: ['all'], job: 'Deploy.', by: 'owner', why: '', approved: true, allow: k.allow }) as string
    assert.deepEqual((parseKagelet('x', text) as Kagelet).allow, k.allow)
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *`)) as Kagelet).allow, undefined)
    assert.match((parseKagelet('x', file(`${head}\nallow: * --force`)) as { error: string }).error, /allow/)
    assert.match((kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: ['all'], job: 'Deploy.', by: 'owner', why: '', approved: true, allow: ['git push\ntools: all'] }) as { error: string }).error, /one line/)
  })
  test('a model line sets the model, sonnet when absent; a reason rides in model_why; a model that is not a name is broken', () => {
    const head = `thread: ${LINK}\nschedule: 0 9 * * *`
    assert.equal((parseKagelet('x', file(head)) as Kagelet).model, 'sonnet')
    const k = parseKagelet('x', file(`${head}\nmodel: opus\nmodel_why: a big monthly roll-up`)) as Kagelet
    assert.deepEqual([k.model, k.modelWhy], ['opus', 'a big monthly roll-up'])
    assert.equal((parseKagelet('x', file(`${head}\nmodel: claude-opus-4-1`)) as Kagelet).model, 'claude-opus-4-1')
    assert.match((parseKagelet('x', file(`${head}\nmodel: opuss`)) as { error: string }).error, /model/)
  })
  test('a saved file keeps its model and reason, and a default model writes no line', () => {
    const f = { thread: LINK, schedule: '0 9 * * *', tools: [], job: 'Check.', by: 'kage' as const, why: 'w' }
    const text = kageletFile({ ...f, model: 'opus', modelWhy: 'big job' }) as string
    assert.match(text, /^model: opus$/m)
    const k = parseKagelet('x', text) as Kagelet
    assert.deepEqual([k.model, k.modelWhy], ['opus', 'big job'])
    assert.doesNotMatch(kageletFile(f) as string, /model/)
    assert.match((kageletFile({ ...f, model: 'opus\nmodel: haiku' }) as { error: string }).error, /one line/)
  })
  test('no tools line grants no tools', () => {
    assert.deepEqual((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *`)) as { tools: string[] }).tools, [])
  })
  test('a wrong file says what is wrong, and runs nothing', () => {
    assert.match((parseKagelet('x', 'just text') as { error: string }).error, /front matter/)
    assert.match((parseKagelet('x', file('schedule: 0 9 * * *')) as { error: string }).error, /thread/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}`)) as { error: string }).error, /schedule/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\nschedule: every day`)) as { error: string }).error, /schedule/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *`, '  ')) as { error: string }).error, /job/)
    assert.match((parseKagelet('Bad Name', file(`thread: ${LINK}\nschedule: 0 9 * * *`)) as { error: string }).error, /name/)
  })
  test('a dream\'s proposal tool is a thread tool: the grant never has to name it, and the tool call stays inside the grant', () => {
    assert.equal(grantRefusal('mcp__kage__propose_memory', []), undefined)
    assert.match(grantRefusal('Write', []) ?? '', /never holds/)
  })
  test('a file that names an act tool is broken, with the reason, so it shows as broken, not running', () => {
    for (const t of ['Bash', 'mcp__stripe__create_refund']) {
      const k = parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch, ${t}`)) as { error: string }
      assert.match(k.error ?? '', new RegExp(`never holds ${t}`), t)
    }
    const [row] = kageletRows([{ name: 'x', text: file(`thread: ${LINK}\nschedule: 0 9 * * *\ntools: mcp__db__execute_sql`) }], { runs: '', costs: '', now: 0 })
    assert.deepEqual([row!.state, /never holds/.test(row!.error ?? '')], ['broken', true])
  })
})

describe('the db_read grant', () => {
  test('db_read runs only where the grant names it', () => {
    assert.equal(grantRefusal('mcp__kage__db_read', ['db_read']), undefined)
    assert.match(grantRefusal('mcp__kage__db_read', ['WebSearch']) ?? '', /grant/)
    assert.match(grantRefusal('mcp__kage__db_read', []) ?? '', /grant/)
  })
  test('db_read is a read tool: Kage writes it with no card, and a file from before with its granted line still holds it', () => {
    const f = { thread: LINK, schedule: '0 9 * * *', job: 'Count failed calls.', why: 'watch' }
    const text = kageletFile({ ...f, tools: ['WebSearch', 'db_read'], by: 'kage' }) as string
    assert.deepEqual((parseKagelet('x', text) as Kagelet).tools, ['WebSearch', 'db_read'])
    assert.doesNotMatch(text, /granted|standing/)
    for (const old of ['granted: db_read by the owner, 2026-01-02T00:00:00.000Z', 'granted: db_read by standing approval, 2026-01-02T00:00:00.000Z']) {
      const k = parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\ntools: db_read\nby: kage\n${old}`)) as Kagelet
      assert.deepEqual([k.tools, k.standing], [['db_read'], undefined], old)
    }
  })
})

describe('the grant', () => {
  test('tools: all gives every built-in tool behind the hub check: a one-way shell step is held, Kage\'s owner tools and act tools never pass, an MCP tool still needs its own grant', () => {
    const all = ['all']
    for (const t of ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Task', 'WebSearch', 'ToolSearch']) assert.equal(grantRefusal(t, all, { command: 'git status' }), undefined, t)
    assert.match(grantRefusal('Bash', all, { command: 'git push --force origin feat' }) ?? '', /^Held: a forced push.*needs/)
    assert.match(grantRefusal('WebFetch', all, { url: 'file:///etc/passwd' }) ?? '', /http/)
    for (const t of ['mcp__kage__message_people', 'mcp__kage__away', 'mcp__kage__schedule', 'mcp__kage__manage_kagelet', 'mcp__plugin_kage_kage__away']) assert.ok(grantRefusal(t, all), t)
    assert.equal(grantRefusal('mcp__kage__report', all), undefined)
    assert.match(grantRefusal('mcp__gmail__send_message', all) ?? '', /grant/)
    assert.equal(grantRefusal('mcp__gmail__send_message', [...all, 'mcp__gmail__send_message']), undefined)
    assert.match(grantRefusal('mcp__stripe__create_refund', [...all, 'mcp__stripe__create_refund']) ?? '', /never holds/)
    const rule = ['git push --force origin feat/*']
    assert.equal(grantRefusal('Bash', all, { command: 'git push --force origin feat/a' }, rule), undefined)
    assert.match(grantRefusal('Bash', all, { command: 'git push --force origin fix/a' }, rule) ?? '', /^Held/)
    assert.equal(builtinTools(all), undefined)
    assert.deepEqual(builtinTools(['WebFetch', 'mcp__x__y']), ['WebFetch', 'ToolSearch'])
  })
  test('a file may say tools: all; a step after an all kagelet may hold any built-in tool, never an MCP tool or db_read it lacks', () => {
    const k = parseKagelet('worker', file(`thread: ${LINK}\nschedule: 0 9 * * *\ntools: all`)) as Kagelet
    assert.deepEqual(k.tools, ['all'])
    assert.deepEqual([...chainErrors([{ name: 'a', tools: ['all'] }, { name: 'b', after: 'a', tools: ['WebSearch', 'Bash'] }])], [])
    assert.match(chainErrors([{ name: 'a', tools: ['all'] }, { name: 'b', after: 'a', tools: ['WebSearch', 'mcp__x__y'] }]).get('b') ?? '', /holds mcp__x__y/)
    assert.match(chainErrors([{ name: 'a', tools: ['all'] }, { name: 'b', after: 'a', tools: ['db_read'] }]).get('b') ?? '', /holds db_read/)
    assert.match(chainErrors([{ name: 'a', tools: ['WebSearch'] }, { name: 'b', after: 'a', tools: ['all'] }]).get('b') ?? '', /holds all/)
  })
  test('a tool outside the grant is refused; Kage\'s own tools for its thread are always there', () => {
    assert.equal(grantRefusal('WebSearch', ['WebSearch']), undefined)
    assert.match(grantRefusal('WebSearch', ['WebFetch']) ?? '', /grant/)
    assert.equal(grantRefusal('mcp__kage__reply', []), undefined)
    assert.match(grantRefusal('mcp__other__thing', []) ?? '', /grant/)
    for (const t of ['mcp__kage__message_people', 'mcp__kage__schedule', 'mcp__kage__away', 'mcp__kage__send_file', 'mcp__kage__set_model', 'mcp__kage__log_prod_write'])
      assert.match(grantRefusal(t, []) ?? '', /grant/, t)
    for (const t of ['mcp__kage__reply', 'mcp__kage__edit_message', 'mcp__kage__delete_message', 'mcp__kage__report', 'mcp__kage__message_kagelet', 'mcp__kage__make_canvas', 'mcp__kage__edit_canvas']) assert.equal(grantRefusal(t, []), undefined, t)
  })
  test('ToolSearch is always there, since a granted tool may load deferred; what it loads still passes the grant', () => {
    assert.equal(grantRefusal('ToolSearch', ['WebFetch'], { query: 'select:WebFetch' }), undefined)
    assert.equal(grantRefusal('WebFetch', ['WebFetch'], { url: 'https://example.com' }), undefined)
    assert.match(grantRefusal('Bash', ['WebFetch']) ?? '', /never holds/)
    assert.match(grantRefusal('Agent', ['WebFetch']) ?? '', /never holds/)
    assert.match(grantRefusal('WebSearch', ['WebFetch']) ?? '', /grant/)
  })
  test('only web and outside MCP tools can be granted, so no file, shell or agent tool ever runs; web fetches only over http(s)', () => {
    for (const t of ['Bash', 'Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Monitor', 'PowerShell', 'Skill', 'Agent', 'Task', 'mcp__plugin_kage_kage__reply'])
      assert.match(grantRefusal(t, [t], { file_path: '/tmp/x' }) ?? '', /never holds/, t)
    assert.equal(grantRefusal('mcp__claude_ai_Docs__read', ['mcp__claude_ai_Docs__read']), undefined)
    assert.match(grantRefusal('mcp__stripe__create_refund', ['mcp__stripe__create_refund']) ?? '', /never holds/)
    assert.equal(grantRefusal('WebFetch', ['WebFetch'], { url: 'https://example.com' }), undefined)
    assert.match(grantRefusal('WebFetch', ['WebFetch'], { url: 'file:///etc/hosts' }) ?? '', /http/)
    assert.match(grantRefusal('WebFetch', ['WebFetch'], { url: 'FILE:///etc/hosts' }) ?? '', /http/)
  })

})

describe('the owner\'s always allow', () => {
  const LINKED = `---\nthread: https://test.slack.com/archives/CTEST1/p1700000000123456\nschedule: 0 9 * * *\ntools: all\n---\nDeploy staging.\n`
  test('adds one exact allow line for the command, once, and keeps the rest of the file', () => {
    const once = addAllow(LINKED, 'kubectl apply -f staging/web.yaml')!
    assert.deepEqual((parseKagelet('x', once) as Kagelet).allow, ['kubectl apply -f staging/web.yaml'])
    assert.equal(addAllow(once, 'kubectl apply -f staging/web.yaml'), once)
    assert.match(once, /\n---\nDeploy staging\.\n$/)
  })
  test('writes nothing for a command no rule may hold: an owner-only kind, a * that would widen it, or more than one line', () => {
    for (const c of ['sudo reboot', 'git push --force origin main', 'kubectl apply -f staging/*.yaml', 'kubectl apply -f a.yaml\nrm -rf ~', 'kubectl apply -f "a b.yaml"', "kubectl apply -f 'a b.yaml'", 'kubectl apply -f a\\ b.yaml']) assert.equal(addAllow(LINKED, c), undefined, c)
  })
})

describe('pausing a kagelet', () => {
  const on = file(`thread: ${LINK}\nschedule: 0 9 * * *`)
  test('a paused line in the front matter pauses it; any other value or none runs it', () => {
    assert.equal((parseKagelet('x', on) as { paused: boolean }).paused, false)
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\npaused: yes`)) as { paused: boolean }).paused, true)
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\npaused: no`)) as { paused: boolean }).paused, false)
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\npaused: False`)) as { paused: boolean }).paused, false)
    for (const v of ['true', 'Yes', 'y', 'yes # till monday'])
      assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\npaused: ${v}`)) as { paused: boolean }).paused, true, v)
  })
  test('an indented paused line is taken out on resume too', () => {
    const indented = file(`thread: ${LINK}\nschedule: 0 9 * * *\n  paused: yes`)
    assert.equal((parseKagelet('x', setPaused(indented, false)) as { paused: boolean }).paused, false)
  })
  test('setPaused writes the line once and takes it out again, leaving the rest of the file as it was', () => {
    const paused = setPaused(on, true)
    assert.equal((parseKagelet('x', paused) as { paused: boolean }).paused, true)
    assert.equal(setPaused(paused, true), paused)
    assert.equal(setPaused(paused, false), on)
    assert.equal(setPaused(on, false), on)
  })
  test('a file with no front matter is left alone', () => {
    assert.equal(setPaused('just text', true), 'just text')
  })
})

describe('the starter file', () => {
  test('is paused and does not run until its owner fills it in', () => {
    const sp = parseKagelet('fresh', starterFile())
    assert.ok('error' in sp && /thread/.test(sp.error))
    assert.match(starterFile(), /^paused: yes$/m)
    const filled = starterFile().replace(/^thread: .*$/m, `thread: ${LINK}`)
    assert.equal((parseKagelet('fresh', filled) as { paused: boolean }).paused, true)
  })
})

describe('the rows kage list, kage top and the manager show', () => {
  const now = new Date(2026, 10, 14, 15, 0).getTime()
  const at = (h: number, m = 0) => new Date(2026, 10, 14, h, m).toISOString()
  const KEY = 'CTEST1:1700000000.123456#side-kagelet-deploys'
  const files = [
    { name: 'deploys', text: file(`thread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch`) },
    { name: 'held', text: file(`thread: ${LINK}\nschedule: 0 9 * * *\npaused: yes`) },
    { name: 'broken', text: 'no front matter' },
  ]
  const runs = `${at(8)}\tkagelet-deploys\t${KEY}\n${at(9)}\tkagelet-deploys\t${KEY}\n${at(10)}\tother\tC1:1.1\n`
  const yesterday = new Date(2026, 10, 13, 22).toISOString()
  const costs = `${yesterday}\t${KEY}\t5\t5\n${at(9, 1)}\t${KEY}\t0.25\t5.25\n${at(9, 2)}\t${KEY}\t0.5\t5.75\n${at(9, 3)}\tC1:1.1\t9\t9\n`
  const rows = kageletRows(files, { runs, costs, now })
  test('one row per file, by name, saying whether it runs', () => {
    assert.deepEqual(rows.map(r => [r.name, r.state]), [['broken', 'broken'], ['deploys', 'runs'], ['held', 'paused']])
    assert.match(rows[0]!.error!, /front matter/)
  })
  test('a running one has its last run, its next run and what its lane spent today', () => {
    const r = rows[1]!
    assert.equal(r.lastRun, Date.parse(at(9)))
    assert.equal(r.next, new Date(2026, 10, 15, 9).getTime())
    assert.equal(r.costToday, 0.75)
    assert.equal(r.cron, '0 9 * * *')
    assert.equal(r.link, LINK)
  })
  test('after a resume today, cost today counts only what it spent since the resume', () => {
    const resumed = { name: 'deploys', text: file(`thread: ${LINK}\nschedule: 0 9 * * *\nresumed: ${new Date(2026, 10, 14, 9, 1, 30).toISOString()}`) }
    assert.equal(kageletRows([resumed], { runs, costs, now })[0]!.costToday, 0.5)
  })
  test('resuming stamps the time, so the cost cap does not pause it again for spend before it', () => {
    const paused = setPaused(file(`thread: ${LINK}\nschedule: 0 9 * * *`), true)
    const back = setPaused(paused, false, now)
    assert.match(back, new RegExp(`^resumed: ${new Date(now).toISOString().replace(/\./g, '\\.')}$`, 'm'))
    assert.equal((parseKagelet('x', back) as { paused: boolean }).paused, false)
    assert.equal(setPaused(back, false, now + 1), back)
  })
  test('a paused one has no next run', () => {
    assert.equal(rows[2]!.next, undefined)
  })
  test('a row reads as one line', () => {
    assert.match(rowLine(rows[1]!, now), /^deploys\s+runs\s+0 9 \* \* \*\s+last 09:00\s+next Sun 09:00\s+\$0\.75 today, avg \$0\.71$/)
    assert.match(rowLine(rows[2]!, now), /^held\s+paused/)
    assert.match(rowLine(rows[0]!, now), /^broken\s+does not run: .*front matter/)
  })
})

describe('a file the manager writes', () => {
  test('reads back as the same kagelet', () => {
    const text = kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: ['WebSearch', 'mcp__docs__read'], job: 'Check the docs.', by: 'owner', why: 'the owner asked', approved: true })
    assert.ok(typeof text === 'string')
    const sp = parseKagelet('docs', text) as { cron: string; tools: string[]; job: string; paused: boolean }
    assert.deepEqual([sp.cron, sp.tools, sp.job, sp.paused, (sp as any).by, (sp as any).why], ['0 9 * * *', ['WebSearch', 'mcp__docs__read'], 'Check the docs.', false, 'owner', 'the owner asked'])
    assert.match(kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: [], job: 'x', paused: true, by: 'owner', why: '' }) as string, /^paused: yes$/m)
  })
  test('is refused with the reason when it would not run or asks for a tool v1 cannot grant', () => {
    assert.match((kageletFile({ thread: 'nope', schedule: '0 9 * * *', tools: [], job: 'x', by: 'owner', why: '' }) as { error: string }).error, /thread/)
    assert.match((kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: ['WebSearch', 'Bash'], job: 'x', by: 'owner', why: '' }) as { error: string }).error, /Bash/)
    assert.match((kageletFile({ thread: LINK, schedule: '0 9 * * *\ntools: Bash', tools: [], job: 'x', by: 'owner', why: '' }) as { error: string }).error, /schedule/)
    assert.match((kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: ['WebSearch\npaused: no'], job: 'x', by: 'owner', why: '' }) as { error: string }).error, /tool/)
    assert.match((kageletFile({ thread: `${LINK}\ntools: Bash`, schedule: '0 9 * * *', tools: [], job: 'x', by: 'owner', why: '' }) as { error: string }).error, /thread/)
    assert.match((kageletFile({ thread: LINK, schedule: '0 9 * * *', tools: [], job: 'x', by: 'kage', why: 'a\nby: owner' }) as { error: string }).error, /why/)
  })
})

describe('a write tool, and an act tool', () => {
  const make = (by: 'owner' | 'kage', tools: string[], approved?: true) => kageletFile({ thread: LINK, schedule: '0 9 * * *', tools, job: 'x', by, why: 'a daily check', ...approved && { approved } })
  test('read tools need no yes; a write tool needs the owner\'s, whoever the file says made it', () => {
    assert.equal(typeof make('kage', ['WebSearch', 'WebFetch', 'db_read']), 'string')
    assert.match((make('kage', ['mcp__docs__search']) as { error: string }).error, /owner/)
    for (const by of ['owner', 'kage'] as const) assert.match((make(by, ['mcp__gmail__send']) as { error: string }).error, /owner/)
    assert.equal(typeof make('kage', ['mcp__gmail__send'], true), 'string')
    for (const t of ['mcp__a__b,db_read', 'mcp__a__b db_read']) assert.match((make('owner', [t], true) as { error: string }).error, /tool name/)
  })
  test('an act tool is refused even with a yes: the kagelet says what it needs, and Kage asks the owner each time', () => {
    for (const t of ['mcp__stripe__create_refund', 'Bash', 'mcp__kage__message_people']) assert.match((make('kage', [t], true) as { error: string }).error, /never holds/, t)
  })
  test('a hand-written file with no by line is the owner\'s', () => {
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *`)) as { by: string }).by, 'owner')
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\nby: kage`)) as { by: string }).by, 'kage')
  })
})

describe('the last report', () => {
  const now = new Date(2026, 10, 14, 15, 0).getTime()
  const files = [{ name: 'deploys', text: file(`thread: ${LINK}\nschedule: 0 9 * * *`) }, { name: 'quiet', text: file(`thread: ${LINK}\nschedule: 0 9 * * *`) }]
  const reports = `${new Date(2026, 10, 14, 9).toISOString()}\tdeploys\t3 deploys, all green\t\n${new Date(2026, 10, 14, 10).toISOString()}\tdeploys\tcould not read the log\tread access to the deploy log\n`
  const rows = kageletRows(files, { runs: '', costs: '', reports, now })
  test('is the newest row of the reports ledger for that kagelet', () => {
    assert.deepEqual(rows[0]!.result, { at: new Date(2026, 10, 14, 10).getTime(), summary: 'could not read the log', needs: 'read access to the deploy log' })
    assert.equal(rows[1]!.result, undefined)
  })
  test('reads as one line, with what it needs first', () => {
    assert.equal(resultLine(rows[0]!, now), '10:00 needs: read access to the deploy log (could not read the log)')
    assert.equal(resultLine(rows[1]!, now), 'no report yet')
  })
})

describe('a standing approval, per write tool', () => {
  const f = { thread: LINK, schedule: '0 9 * * *', job: 'Mail the summary.', why: 'watch', by: 'kage' as const, approved: true }
  test('the file names the write tools it holds by standing approval, and only tools it holds', () => {
    const text = kageletFile({ ...f, tools: ['WebSearch', 'mcp__gmail__send', 'mcp__notion__update_page'], standing: ['mcp__gmail__send'] }) as string
    assert.match(text, /^standing: mcp__gmail__send$/m)
    assert.deepEqual((parseKagelet('x', text) as Kagelet).standing, ['mcp__gmail__send'])
    assert.equal((parseKagelet('x', kageletFile({ ...f, tools: ['mcp__gmail__send'] }) as string) as Kagelet).standing, undefined)
    assert.equal((parseKagelet('x', file(`thread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nstanding: mcp__gmail__send`)) as Kagelet).standing, undefined)
  })
  test('revoking one tool takes it from every kagelet that holds it, and leaves the rest', () => {
    const both = kageletFile({ ...f, tools: ['WebSearch', 'mcp__gmail__send', 'mcp__notion__update_page'], standing: ['mcp__gmail__send', 'mcp__notion__update_page'] }) as string
    const card = kageletFile({ ...f, tools: ['mcp__gmail__send'] }) as string
    const one = kageletFile({ ...f, tools: ['mcp__gmail__send'], standing: ['mcp__gmail__send'] }) as string
    const out = revokeTool([{ name: 'a', text: both }, { name: 'b', text: card }, { name: 'c', text: one }], 'mcp__gmail__send')
    assert.deepEqual(out.map(o => o.name), ['a', 'b', 'c'])
    const a = parseKagelet('a', out[0]!.text) as Kagelet, c = parseKagelet('c', out[2]!.text) as Kagelet
    assert.deepEqual([a.tools, a.standing, a.job], [['WebSearch', 'mcp__notion__update_page'], ['mcp__notion__update_page'], 'Mail the summary.'])
    assert.deepEqual([c.tools, c.standing], [[], undefined])
    assert.doesNotMatch(out[2]!.text, /standing/)
  })
})

describe('the cost caps (#96)', () => {
  const row = (name: string, costToday: number, state: KageletRow['state'] = 'runs'): KageletRow => ({ name, state, key: `C1:1.1#side-kagelet-${name}`, tools: [], costToday, avg7: 0 })
  const caps = { each: 2, total: 10 }
  test('no cap set: nothing pauses and no DM, whatever is spent; one cap set works alone', () => {
    const rows = [row('a', 50), row('b', 70)]
    assert.deepEqual(capCheck(rows, {}, [], 'Kage'), { pause: [], tell: [] })
    assert.deepEqual(capCheck(rows, { total: 130 }, [], 'Kage').pause, [])
    assert.deepEqual(capCheck(rows, { each: 60 }, [], 'Kage').pause.map(p => p.name), ['b'])
  })
  test('a kagelet at its own cap pauses, with a DM each time', () => {
    const r = capCheck([row('dear', 2), row('cheap', 0.4), row('held', 5, 'paused')], caps, [], 'Kage')
    assert.deepEqual(r.pause.map(p => p.name), ['dear'])
    assert.match(r.pause[0]!.why, /^paused: it spent \$2\.00 today, at or over its daily cap of \$2\.00 \(kagelets\.dailyUsd\)$/)
    assert.deepEqual(r.tell.map(t => t.id), [undefined])
    assert.match(r.tell[0]!.text, /dear.*Kage/)
  })
  test('all kagelets together at the total cap pause every running one, with one DM a day', () => {
    const rows = [row('a', 1.5), row('b', 1.9), row('c', 7, 'paused'), row('d', 0, 'broken')]
    const r = capCheck(rows, caps, [], 'Kage')
    assert.deepEqual(r.pause.map(p => p.name), ['a', 'b'])
    assert.match(r.pause[0]!.why, /^paused: it spent \$1\.50 today.*together spent \$10\.40.*total daily cap of \$10\.00 \(kagelets\.totalDailyUsd\)/)
    assert.deepEqual(r.tell.map(t => t.id), ['total'])
    assert.deepEqual(capCheck(rows, caps, ['total'], 'Kage').tell, [])
    assert.deepEqual(capCheck([row('a', 4), row('b', 6)], caps, [], 'Kage').pause.map(p => p.name), ['a', 'b'])
    assert.deepEqual(capCheck([row('a', 1), row('b', 1)], caps, [], 'Kage').pause, [])
  })
  test('at 80% of either cap, one warning a day, not more', () => {
    const r = capCheck([row('a', 1.6), row('b', 1.59)], { each: 2, total: 3.9 }, [], 'Kage')
    assert.deepEqual(r.pause, [])
    assert.deepEqual(r.tell.map(t => t.id), ['a', 'total-80'])
    assert.match(r.tell[0]!.text, /a.*\$1\.60.*80%.*\$2\.00/)
    assert.deepEqual(capCheck([row('a', 1.7), row('b', 1.59)], { each: 2, total: 3.9 }, ['a', 'total-80'], 'Kage').tell, [])
  })
  test('a run\'s budget is what is left under the lower of the two caps, never zero', () => {
    const rows = [row('a', 0.5), row('b', 7.7), row('c', 0, 'paused')]
    assert.equal(budgetLeft(rows, 'C1:1.1#side-kagelet-a', caps), 1.5)
    assert.equal(budgetLeft(rows, 'C1:1.1#side-kagelet-c', caps), 1.8)
    assert.equal(budgetLeft([row('a', 3)], 'C1:1.1#side-kagelet-a', caps), 0.01)
    assert.equal(budgetLeft(rows, 'C1:1.1#side-kagelet-a', {}), undefined)
    assert.equal(budgetLeft(rows, 'C1:1.1#side-kagelet-a', { total: 10 }), 1.8)
  })
})

describe('cost monitoring (#96)', () => {
  const now = new Date(2026, 10, 14, 15, 0).getTime()
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString()
  const lane = (n: string) => `CTEST1:1700000000.123456#side-kagelet-${n}`
  const files = ['spiky', 'steady', 'fresh', 'gaps', 'busy'].map(name => ({ name, text: file(`thread: ${LINK}\nschedule: 0 9 * * *`) }))
  const history = [7, 8, 9, 10, 11, 12, 13].flatMap(d => ['spiky', 'steady', 'busy'].map(n => `${at(d, 9)}\t${lane(n)}\t${n === 'busy' ? 0.3 : 0.1}\t0\n`)).join('') + `${at(6, 9)}\t${lane('spiky')}\t5\t0\n`
  const today = `${at(14, 9, 1)}\t${lane('spiky')}\t0.61\t0\n${at(14, 9, 1)}\t${lane('steady')}\t0.25\t0\n${at(14, 9, 1)}\t${lane('fresh')}\t0.45\t0\n${at(14, 10, 1)}\t${lane('gaps')}\t0.05\t0\n${at(14, 9, 1)}\t${lane('busy')}\t0.8\t0\n`
  const runs = [9, 10].map(h => `${at(14, h)}\tkagelet-gaps\t${lane('gaps')}\n`).join('') + `${at(14, 14, 30)}\tkagelet-gaps\t${lane('gaps')}\n`
  const costs = history + today
  const rows = kageletRows(files, { runs, costs, now })
  test('each row has its 7-day daily average', () => {
    assert.deepEqual(rows.map(r => [r.name, r.avg7]), [['busy', 0.3], ['fresh', 0], ['gaps', 0], ['spiky', 0.1], ['steady', 0.1]])
  })
  test('flags a kagelet over 3x its 7-day average and over the floor, and a finished run with no costs row', () => {
    const flags = costFlags(rows, { runs, costs, reports: '' }, now)
    assert.deepEqual(flags.map(f => f.name), ['gaps', 'spiky'])
    assert.match(flags[0]!.line, /gaps: its 09:00 run wrote no costs row/)
    assert.match(flags[1]!.line, /spiky: spent \$0\.61 today, over 3x its 7-day average of \$0\.10/)
  })
  test('at most one flag line per kagelet a day', () => {
    const said = `${at(14, 11)}\tcost:spiky\tx\t\n${at(13, 11)}\tcost:gaps\tx\t\n`
    assert.deepEqual(costFlags(rows, { runs, costs, reports: said }, now).map(f => f.name), ['gaps'])
  })
})

describe('chains (#93): after: <kagelet> runs a kagelet on another one\'s output', () => {
  const k = (name: string, after?: string) => ({ name, ...(after && { after }) })
  test('a file may name the kagelet it runs after, and then needs no schedule', () => {
    const sp = parseKagelet('edit', file(`thread: ${LINK}\nafter: make\ntools: WebFetch`))
    assert.ok(!('error' in sp))
    assert.equal(sp.after, 'make')
    assert.equal(sp.cron, '')
    assert.match((parseKagelet('edit', file(`thread: ${LINK}\nafter: Make Videos`)) as { error: string }).error, /after must name a kagelet/)
    assert.match((parseKagelet('edit', file(`thread: ${LINK}`)) as { error: string }).error, /schedule must be a cron line/)
  })
  test('refused: a missing kagelet, a cycle, a chain deeper than 5', () => {
    assert.deepEqual([...chainErrors([k('a'), k('b', 'a'), k('c', 'b')])], [])
    assert.match(chainErrors([k('b', 'gone')]).get('b')!, /no kagelet named "gone"/)
    const cycle = chainErrors([k('a', 'c'), k('b', 'a'), k('c', 'b'), k('d', 'c')])
    assert.deepEqual([...cycle.keys()].sort(), ['a', 'b', 'c', 'd'])
    assert.match(cycle.get('a')!, /cycle/)
    assert.match(chainErrors([k('a', 'a')]).get('a')!, /cycle/)
    const five = [k('a'), k('b', 'a'), k('c', 'b'), k('d', 'c'), k('e', 'd')]
    assert.deepEqual([...chainErrors(five)], [])
    assert.match(chainErrors([...five, k('f', 'e')]).get('f')!, /6 steps deep, more than 5/)
  })
  test('the manager\'s file keeps after, and a schedule only when it has one', () => {
    const text = kageletFile({ thread: LINK, schedule: '', after: 'make', tools: ['WebFetch'], job: 'Trim it.', by: 'kage', why: 'w' })
    assert.equal(typeof text, 'string')
    assert.match(text as string, /^after: make$/m)
    assert.doesNotMatch(text as string, /^schedule:/m)
  })
})

test('a kagelet whose after: line cannot run shows as broken with the reason', () => {
  const f = (name: string, after: string) => ({ name, text: file(`thread: ${LINK}\nafter: ${after}`) })
  const rows = kageletRows([f('a', 'b'), f('b', 'a'), f('c', 'gone')], { runs: '', costs: '', now: 0 })
  assert.deepEqual(rows.map(r => [r.name, r.state]), [['a', 'broken'], ['b', 'broken'], ['c', 'broken']])
  assert.match(rows[2]!.error!, /no kagelet named "gone"/)
})

describe('a kagelet that takes hand-overs', () => {
  const takes = `thread: ${LINK}\ntakes: customer replies to draft`

  test('needs no schedule or after, and one with none of the three is refused', () => {
    const k = parseKagelet('fude', file(takes)) as Kagelet
    assert.equal(k.takes, 'customer replies to draft')
    assert.equal(k.cron, '')
    assert.match((parseKagelet('x', file(`thread: ${LINK}\ntakes:`)) as { error: string }).error, /schedule.*after.*takes/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}`)) as { error: string }).error, /schedule.*after.*takes/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\ntakes: ${'a'.repeat(201)}`)) as { error: string }).error, /takes/)
    assert.match((parseKagelet('x', file(`thread: ${LINK}\nschedule: every day\ntakes: drafts`)) as { error: string }).error, /schedule/)
  })

  test('keeps the line through the saved text and pause, and the list says what to hand it', () => {
    const text = kageletFile({ thread: LINK, schedule: '', tools: [], job: 'Draft the reply.', by: 'kage', why: 'w', takes: 'customer replies to draft' }) as string
    assert.doesNotMatch(text, /^schedule:/m)
    assert.equal((parseKagelet('fude', setPaused(setPaused(text, true), false, 5)) as Kagelet).takes, 'customer replies to draft')
    assert.match((kageletFile({ thread: LINK, schedule: '', tools: [], job: 'x', by: 'kage', why: '', takes: 'a\ntools: all' }) as { error: string }).error, /one line/)
    const [row] = kageletRows([{ name: 'fude', text }], { runs: '', costs: '', now: 0 })
    assert.equal(row!.takes, 'customer replies to draft')
    assert.match(rowLine(row!, 0), /when handed/)
    assert.doesNotMatch(rowLine(row!, 0), /after/)
  })
})
