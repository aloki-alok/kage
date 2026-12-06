import type { KageTool, Result, ToolContext } from '../kage-tools.ts'
import { log } from '../log.ts'

export type IssueLinks = {
  visible(repo: string): Promise<boolean>
  comment(repo: string, number: number, body: string): Promise<void>
}

type Args = { url: string; channel: string; thread_ts: string }
type Linked = { key: string; repo: string; n: string; ref: string; url: string }

const GITHUB_ISSUE = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(issues|pull)\/(\d+)(?:[/?#].*)?$/

export function issueLinkTools(c: ToolContext): KageTool[] {
  const links = c.o.issueLinks
  if (!links) return []
  const { s } = c
  const busy = new Set<string>()
  return [{
    name: 'link_issue',
    description: 'When this thread starts work on a GitHub issue or pull request, or opens one, link them once: Kage comments this thread\'s link on the issue as the owner, and posts the issue link here. Calling it again for the same issue does nothing. Only the owner\'s own task links with no card.',
    shape: { url: s.describe('the issue or pull request URL, https://github.com/<owner>/<repo>/issues/<n> or /pull/<n>'), channel: s.describe('channel attribute from the task tag'), thread_ts: s.describe('thread_ts attribute from the task tag') },
    async run(args) {
      const a = args as Args
      const l = parsed(a)
      if (typeof l === 'string') return { isError: true, text: l }
      const claim = `${l.key} ${l.ref}`
      if (busy.has(claim)) return { text: `already linking ${l.ref} from this thread. Nothing more to do.` }
      busy.add(claim)
      try { return await linkIssue(c, links, a, l) } finally { busy.delete(claim) }
    },
  }]
}

function parsed(a: Args): Linked | string {
  const m = GITHUB_ISSUE.exec(a.url.trim())
  if (!m) return 'refused: give a GitHub issue or pull request URL, https://github.com/<owner>/<repo>/issues/<n> or /pull/<n>'
  const [, repo, kind, n] = m as unknown as [string, string, string, string]
  const lower = repo.toLowerCase()
  return { key: `${a.channel}:${a.thread_ts}`, repo: lower, n, ref: `${lower}#${n}`, url: `https://github.com/${repo}/${kind}/${n}` }
}

const done = (c: ToolContext, l: Linked) => new Set(c.ledger('issue-links').split('\n').flatMap(line => { const [, key, ref, effect] = line.split('\t'); return key === l.key && ref === l.ref ? [effect] : [] }))

async function linkIssue(c: ToolContext, links: IssueLinks, a: Args, l: Linked): Promise<Result> {
  if (!c.ownerTask.has(l.key)) return { isError: true, text: 'refused: link an issue from your own thread only' }
  if (c.jobRun()) return { isError: true, text: 'refused: a job\'s own run does not link issues. Name the issue in your report.' }
  const thread = c.links.get(l.key)
  if (!thread?.startsWith('https://')) return { isError: true, text: 'this thread has no Slack link yet, so nothing was linked. Try again from a message in the thread.' }
  const did = done(c, l)
  if (did.has('comment') && did.has('post')) return { text: `already linked: ${l.ref} and this thread link to each other. Nothing posted.` }
  if (!did.has('comment')) {
    const no = await mayComment(c, links, a, l)
    if (no) return { isError: true, text: no }
    try { await links.comment(l.repo, Number(l.n), `Slack thread for this issue: ${thread}`) } catch (e) { log('link_issue comment failed', l.ref, e); return { isError: true, text: `gh could not comment on ${l.ref}, so nothing was linked. Try again later.` } }
    c.append('issue-links', [l.key, l.ref, 'comment'])
  }
  await c.post(l.key, a.channel, a.thread_ts, `Tracked in ${l.url}`)
  c.append('issue-links', [l.key, l.ref, 'post'])
  return { text: `linked: ${l.ref} has this thread's link, and the issue link is posted here.` }
}

async function mayComment(c: ToolContext, links: IssueLinks, a: Args, l: Linked): Promise<string | undefined> {
  if (c.ownerActs(a)) return undefined
  if (!c.ownerOnly(a) && !await publicRepo(links, l.repo)) return `refused: ${l.repo} is not a public repo, or GitHub did not say, so a teammate's thread does not link it. Nothing posted.`
  if (!c.o.approve) return 'refused: commenting on an issue from this task needs the owner\'s yes on a card, and this session cannot show one'
  return await c.o.approve('link_issue', `Comment this thread's link on ${l.ref} as you, and post ${l.url} in the thread.`, { issue: l.ref }) ? undefined : 'The owner said no. Nothing was linked.'
}

async function publicRepo(links: IssueLinks, repo: string): Promise<boolean> {
  try { return await links.visible(repo) } catch (e) { log('link_issue could not read repo visibility', repo, e); return false }
}
