import { execFile } from 'node:child_process'
import { z } from 'zod'
import { issueBody, reportFingerprint, repoFromRemote, type IssueReport } from '../core/issue-report.ts'
import type { SessionReport } from './tools/report-tools.ts'
import type { IssueLinks } from './tools/issue-link-tools.ts'
import type { WorkResult } from '../core/dream.ts'
import { log } from './log.ts'

type Run = (cmd: string, args: string[], input?: string) => Promise<string>

const run: Run = (cmd, args, input) => new Promise((ok, no) => {
  const p = execFile(cmd, args, { timeout: 30_000 }, (e, out) => e ? no(e) : ok(out))
  if (input !== undefined) p.stdin?.end(input)
})

export function issueReporter(o: { code: string; repo?: string; version: () => string; perDay: number; names: () => string[]; redact?: string[] }, sh: Run = run): SessionReport {
  return {
    repo: async () => repoFromRemote(await sh('git', ['-C', o.code, 'remote', 'get-url', 'origin']).catch(() => ''), o.repo),
    file: async (repo, title, body, labels) => (await sh('gh', ['issue', 'create', '--repo', repo, '--title', title, '--body-file', '-', ...labels.flatMap(l => ['--label', l])], body)).trim(),
    find: async (repo, fingerprint) => {
      const [hit] = JSON.parse(await sh('gh', ['issue', 'list', '--repo', repo, '--state', 'open', '--search', `"${fingerprint}" in:body`, '--json', 'number,url', '--limit', '1'])) as { number: number; url: string }[]
      return hit && { number: hit.number, url: hit.url }
    },
    comment: async (repo, number, body) => { await sh('gh', ['issue', 'comment', String(number), '--repo', repo, '--body-file', '-'], body) },
    get system() { return { version: o.version(), system: `${process.platform} ${process.arch}` } },
    perDay: o.perDay,
    names: o.names,
    redact: () => o.redact ?? [],
  }
}

export async function fileFound(r: Omit<SessionReport, 'names'>, report: IssueReport): Promise<{ outcome: string; repo: string; url: string }> {
  const repo = await r.repo()
  if (!repo) return { outcome: 'no repo', repo: '', url: '' }
  const fingerprint = reportFingerprint(report), hit = await r.find(repo, fingerprint)
  if (hit) {
    await r.comment(repo, hit.number, `seen again on ${r.system.version} ${r.system.system}`)
    return { outcome: 'commented', repo, url: hit.url }
  }
  const { labels, body } = issueBody(report, r.system, fingerprint)
  return { outcome: 'filed', repo, url: await r.file(repo, report.title, body, labels) }
}

export const ghIssueLinks = (sh: Run = run): IssueLinks => ({
  visible: async repo => (await sh('gh', ['api', `repos/${repo}`, '--jq', '.private'])).trim() === 'false',
  comment: async (repo, number, body) => { await sh('gh', ['issue', 'comment', String(number), '--repo', repo, '--body-file', '-'], body) },
})

const Issue = z.object({ state: z.string(), closed_at: z.string().nullable(), html_url: z.string(), pull_request: z.object({ merged_at: z.string().nullable() }).optional() })
const Reverts = z.array(z.object({ url: z.string(), mergedAt: z.string() }))
type Found = Omit<WorkResult, 'place'> & { key: string }

async function linkedWork(sh: Run, key: string, ref: string, since: string): Promise<Found | undefined> {
  const after = (at: string | null | undefined) => !!at && Date.parse(at) >= Date.parse(since)
  const [repo, n] = ref.split('#') as [string, string]
  const it = Issue.parse(JSON.parse(await sh('gh', ['api', `repos/${repo}/issues/${n}`])))
  const base = { key, ref, url: it.html_url }
  if (it.pull_request?.merged_at) {
    const revert = Reverts.parse(JSON.parse(await sh('gh', ['pr', 'list', '--repo', repo, '--state', 'merged', '--search', `"Reverts ${ref}" in:body`, '--json', 'url,mergedAt']))).find(r => after(r.mergedAt))
    return revert && { kind: 'reverted', ...base, by: revert.url }
  }
  if (it.pull_request) return it.state === 'closed' && after(it.closed_at) ? { kind: 'closed', ...base } : undefined
  if (it.state !== 'open') return undefined
  const reopened = (await sh('gh', ['api', '--paginate', `repos/${repo}/issues/${n}/events`, '--jq', '.[] | select(.event == "reopened") | .created_at'])).split('\n').some(at => after(at.trim()))
  return reopened ? { kind: 'reopened', ...base } : undefined
}

export const ghWorkResults = (sh: Run = run, clock = Date.now) => async (links: { key: string; ref: string }[], since: string, budgetMs = 60_000): Promise<Found[]> => {
  const found: Found[] = [], stop = clock() + budgetMs
  for (const [i, { key, ref }] of links.entries()) {
    if (clock() >= stop) { log('dream stopped reading linked work at its time budget', `${links.length - i} left`); break }
    try {
      const work = await linkedWork(sh, key, ref, since)
      if (work) found.push(work)
    } catch (e) { log('dream could not read linked work', ref, e) }
  }
  return found
}
