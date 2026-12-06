import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileFound, ghIssueLinks, ghWorkResults, issueReporter } from '../issue-report.ts'

test('the reporter reads the repo from the checkout origin, and files with gh, the body on stdin', async () => {
  const calls: [string, string[], string | undefined][] = []
  const r = issueReporter({ code: '/k', version: () => '0.4.6', perDay: 3, names: () => [] }, async (cmd, args, input) => {
    calls.push([cmd, args, input])
    return cmd === 'git' ? 'git@github.com:some-fork/kage.git\n' : 'https://github.com/some-fork/kage/issues/9\n'
  })
  assert.equal(await r.repo(), 'some-fork/kage')
  assert.equal(await r.file('some-fork/kage', 'T', 'B', ['bug', 'from-agent']), 'https://github.com/some-fork/kage/issues/9')
  assert.deepEqual(calls, [
    ['git', ['-C', '/k', 'remote', 'get-url', 'origin'], undefined],
    ['gh', ['issue', 'create', '--repo', 'some-fork/kage', '--title', 'T', '--body-file', '-', '--label', 'bug', '--label', 'from-agent'], 'B'],
  ])
})

test('the report.repo setting wins over the origin, and no origin with no setting gives no repo', async () => {
  const none = async () => { throw new Error('no origin') }
  assert.equal(await issueReporter({ code: '/k', repo: 'other/kage', version: () => '', perDay: 3, names: () => [] }, none).repo(), 'other/kage')
  assert.equal(await issueReporter({ code: '/k', version: () => '', perDay: 3, names: () => [] }, none).repo(), undefined)
})

test('the reporter finds an open issue by its fingerprint, and comments with the body on stdin', async () => {
  const calls: [string, string[], string | undefined][] = []
  const answers = ['[{"number":12,"url":"https://github.com/a/kage/issues/12"}]', '[]', 'https://github.com/a/kage/issues/12#issuecomment-1\n']
  const r = issueReporter({ code: '/k', version: () => '', perDay: 3, names: () => [] }, async (cmd, args, input) => { calls.push([cmd, args, input]); return answers.shift()! })
  assert.deepEqual(await r.find('a/kage', 'abc123def456'), { number: 12, url: 'https://github.com/a/kage/issues/12' })
  assert.equal(await r.find('a/kage', 'abc123def456'), undefined)
  await r.comment('a/kage', 12, 'seen again on 0.4.7 linux x64')
  const search = ['issue', 'list', '--repo', 'a/kage', '--state', 'open', '--search', '"abc123def456" in:body', '--json', 'number,url', '--limit', '1']
  assert.deepEqual(calls, [
    ['gh', search, undefined],
    ['gh', search, undefined],
    ['gh', ['issue', 'comment', '12', '--repo', 'a/kage', '--body-file', '-'], 'seen again on 0.4.7 linux x64'],
  ])
})

test('a bug the hub found itself is filed once, and a repeat with the same fingerprint gets a seen again comment (#153)', async () => {
  const filed: string[] = [], comments: number[] = []
  const rep = {
    repo: async () => 'a/kage', system: { version: '0.4.7', system: 'darwin arm64' }, perDay: 3,
    file: async (_r: string, _t: string, body: string) => { filed.push(body); return 'https://github.com/a/kage/issues/7' },
    find: async (_r: string, fp: string) => filed.some(b => b.includes(fp)) ? { number: 7, url: 'https://github.com/a/kage/issues/7' } : undefined,
    comment: async (_r: string, n: number) => { comments.push(n) },
  }
  const r = { kind: 'bug' as const, title: 'kage doctor: the slack check did not run', what: 'w', expected: 'e' }
  assert.deepEqual(await fileFound(rep, r), { outcome: 'filed', repo: 'a/kage', url: 'https://github.com/a/kage/issues/7' })
  assert.deepEqual(await fileFound(rep, r), { outcome: 'commented', repo: 'a/kage', url: 'https://github.com/a/kage/issues/7' })
  assert.deepEqual([filed.length, comments], [1, [7]])
  assert.deepEqual(await fileFound({ ...rep, repo: async () => undefined }, r), { outcome: 'no repo', repo: '', url: '' })
})

test('a repo counts as public only when GitHub says private is false, and the thread link goes on stdin (#820)', async () => {
  const calls: string[][] = []
  const links = (out: string) => ghIssueLinks(async (cmd, args, input) => { calls.push([cmd, ...args, input ?? '']); return out })
  assert.equal(await links('false\n').visible('test-org/app'), true)
  assert.equal(await links('true\n').visible('test-org/app'), false)
  assert.equal(await links('').visible('test-org/app'), false)
  await links('').comment('test-org/app', 42, 'Slack thread for this issue: https://x/C1/5.5')
  assert.deepEqual(calls.at(-1), ['gh', 'issue', 'comment', '42', '--repo', 'test-org/app', '--body-file', '-', 'Slack thread for this issue: https://x/C1/5.5'])
})

test('the dream reads linked work from gh: a revert merged since, a pull request closed unmerged since, an issue reopened since, and nothing older (#821)', async () => {
  const since = '2026-12-01T00:00:00Z'
  const gh: Record<string, string> = {
    'api repos/test-org/app/issues/7': JSON.stringify({ state: 'closed', closed_at: '2026-11-20T00:00:00Z', html_url: 'https://github.com/test-org/app/pull/7', pull_request: { merged_at: '2026-11-20T00:00:00Z' } }),
    'pr list --repo test-org/app --state merged --search "Reverts test-org/app#7" in:body --json url,mergedAt': JSON.stringify([{ url: 'https://github.com/test-org/app/pull/9', mergedAt: '2026-12-02T00:00:00Z' }]),
    'api repos/test-org/app/issues/8': JSON.stringify({ state: 'closed', closed_at: '2026-12-03T00:00:00Z', html_url: 'https://github.com/test-org/app/pull/8', pull_request: { merged_at: null } }),
    'api repos/test-org/app/issues/42': JSON.stringify({ state: 'open', closed_at: null, html_url: 'https://github.com/test-org/app/issues/42' }),
    'api --paginate repos/test-org/app/issues/42/events --jq .[] | select(.event == "reopened") | .created_at': '2026-11-02T00:00:00Z\n2026-12-04T00:00:00Z\n',
    'api repos/test-org/app/issues/43': JSON.stringify({ state: 'open', closed_at: null, html_url: 'https://github.com/test-org/app/issues/43' }),
    'api --paginate repos/test-org/app/issues/43/events --jq .[] | select(.event == "reopened") | .created_at': '2026-11-04T00:00:00Z\n',
    'api repos/test-org/app/issues/44': JSON.stringify({ state: 'closed', closed_at: '2026-11-01T00:00:00Z', html_url: 'https://github.com/test-org/app/pull/44', pull_request: { merged_at: null } }),
  }
  const read = ghWorkResults(async (_cmd, args) => { const k = args.join(' '); if (!(k in gh)) throw new Error(`gh: no stub for ${k}`); return gh[k]! })
  const links = ['7', '8', '42', '43', '44', '99'].map(n => ({ key: 'C1:5.5', ref: `test-org/app#${n}` }))
  assert.deepEqual(await read(links, since), [
    { kind: 'reverted', key: 'C1:5.5', ref: 'test-org/app#7', url: 'https://github.com/test-org/app/pull/7', by: 'https://github.com/test-org/app/pull/9' },
    { kind: 'closed', key: 'C1:5.5', ref: 'test-org/app#8', url: 'https://github.com/test-org/app/pull/8' },
    { kind: 'reopened', key: 'C1:5.5', ref: 'test-org/app#42', url: 'https://github.com/test-org/app/issues/42' },
  ])
})

test('the gh reader stops at its time budget and returns what it found so far (#821)', async () => {
  let now = 0
  const pr = (n: number) => JSON.stringify({ state: 'closed', closed_at: '2026-12-03T00:00:00Z', html_url: `https://github.com/test-org/app/pull/${n}`, pull_request: { merged_at: null } })
  const read = ghWorkResults(async (_cmd, args) => { now += 40_000; return pr(Number(args[1]!.split('/').at(-1))) }, () => now)
  const links = [1, 2, 3, 4].map(n => ({ key: 'C1:5.5', ref: `test-org/app#${n}` }))
  assert.deepEqual((await read(links, '2026-12-01T00:00:00Z', 60_000)).map(r => r.ref), ['test-org/app#1', 'test-org/app#2'])
})
