import type { KageTool, Result, ToolContext } from '../kage-tools.ts'
import { log } from '../log.ts'

export type IssueLinks = {
  visible(repo: string): Promise<boolean>
  comment(repo: string, number: number, body: string): Promise<void>
}

const GITHUB_ISSUE = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(issues|pull)\/(\d+)\/?$/

export function issueLinkTools(c: ToolContext): KageTool[] {
  const links = c.o.issueLinks
  if (!links) return []
  const { s } = c
  return [{
    name: 'link_issue',
    description: 'When this thread starts work on a GitHub issue or pull request, or opens one, link them once: Kage posts the link here and comments this thread\'s link on the issue. Calling it again for the same issue does nothing.',
    shape: { url: s.describe('the issue or pull request URL, https://github.com/<owner>/<repo>/issues/<n> or /pull/<n>'), channel: s.describe('channel attribute from the task tag'), thread_ts: s.describe('thread_ts attribute from the task tag') },
    run: args => linkIssue(c, links, args as { url: string; channel: string; thread_ts: string }),
  }]
}

async function linkIssue(c: ToolContext, links: IssueLinks, a: { url: string; channel: string; thread_ts: string }): Promise<Result> {
  const key = `${a.channel}:${a.thread_ts}`
  if (!c.ownerTask.has(key)) return { isError: true, text: 'refused: link an issue from your own thread only' }
  const m = GITHUB_ISSUE.exec(a.url.trim())
  if (!m) return { isError: true, text: 'refused: give a GitHub issue or pull request URL, https://github.com/<owner>/<repo>/issues/<n> or /pull/<n>' }
  const [, repo, , n] = m as unknown as [string, string, string, string]
  const ref = `${repo}#${n}`
  if (c.ledger('issue-links').split('\n').some(l => { const cells = l.split('\t'); return cells[1] === key && cells[2] === ref })) return { text: `already linked: ${ref} and this thread link to each other. Nothing posted.` }
  if (!c.ownerOnly(a) && !await publicRepo(links, repo)) return { isError: true, text: `refused: ${repo} is not a public repo, or GitHub did not say, so a teammate's thread does not link it. Nothing posted.` }
  const thread = await threadLink(c, a)
  if (!thread) return { isError: true, text: 'Slack gave no link for this thread, so nothing was linked. Try again later.' }
  try { await links.comment(repo, Number(n), `Slack thread for this issue: ${thread}`) } catch (e) { log('link_issue comment failed', ref, e); return { isError: true, text: `gh could not comment on ${ref}, so nothing was linked. Try again later.` } }
  c.append('issue-links', [key, ref])
  await c.post(key, a.channel, a.thread_ts, `Tracked in ${a.url.trim()}`)
  return { text: `linked: ${ref} has this thread's link, and the issue link is posted here.` }
}

async function publicRepo(links: IssueLinks, repo: string): Promise<boolean> {
  try { return await links.visible(repo) } catch (e) { log('link_issue could not read repo visibility', repo, e); return false }
}

async function threadLink(c: ToolContext, a: { channel: string; thread_ts: string }): Promise<string | undefined> {
  try { return (await c.user.chat.getPermalink({ channel: a.channel, message_ts: a.thread_ts })).permalink } catch (e) { log('link_issue got no thread link', e); return undefined }
}
