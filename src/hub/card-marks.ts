import { log } from '../runtime/log.ts'
import type { Saved } from '../runtime/store.ts'

const POSTS = 'card-posts', ANSWERS = 'card-answers'
const LISTED_WITHIN_MS = 60_000
const KEPT_MS = 7 * 86_400_000
const GONE = new Set(['message_not_found', 'channel_not_found', 'cant_update_message', 'edit_window_closed', 'is_archived'])

type Said = 'allow' | 'deny'
type Post = { id: string; tool: string; channel: string; ts: string; body?: string; at: number }
type Options = { saved: Saved; now: () => number; open: () => ReadonlySet<string>; edit: (channel: string, ts: string, text: string) => Promise<unknown> }

const WORDS: Record<Said | 'none', string> = { allow: 'Approved', deny: 'Denied', none: 'No longer waiting' }
const toolWords = (tool: string) => tool.replace(/^mcp__(.+__)?/, '').replaceAll('_', ' ')

export function cardMarks(o: Options) {
  const posts = () => (o.saved.load(POSTS) ?? []) as Post[]
  const answers = () => (o.saved.load(ANSWERS) ?? {}) as Record<string, { said: Said; at: number }>
  const put = (list: Post[]) => o.saved.save(POSTS, list.length ? list : undefined)
  let sweeping = false
  const failed = new Set<string>()

  async function markOne(post: Post) {
    try {
      await o.edit(post.channel, post.ts, `*${WORDS[answers()[post.id]?.said ?? 'none']}:* ${toolWords(post.tool)}${post.body ? `\n${post.body}` : ''}`)
    } catch (e) {
      const why = (e as { data?: { error?: string } }).data?.error
      if (!failed.has(post.ts)) log('could not mark a card as answered', why ?? (e as Error).message)
      failed.add(post.ts)
      if (!GONE.has(why ?? '') && o.now() - post.at < KEPT_MS) return
    }
    failed.delete(post.ts)
    put(posts().filter(p => p.channel !== post.channel || p.ts !== post.ts))
  }

  return {
    posted(p: Omit<Post, 'at'>) { put([...posts(), { ...p, at: o.now() }]) },
    answered(id: string, said: Said) {
      const fresh = Object.entries(answers()).filter(([, a]) => o.now() - a.at < KEPT_MS)
      o.saved.save(ANSWERS, { ...Object.fromEntries(fresh), [id]: { said, at: o.now() } })
    },
    lateWords(id: string): string | undefined {
      const said = answers()[id]?.said
      if (!said) return undefined
      return said === 'allow' ? 'You already approved this one. There is nothing more to do.' : 'You already said no to this one, so it did not run.'
    },
    async sweep() {
      if (sweeping) return
      sweeping = true
      try {
        const open = o.open(), said = answers()
        for (const post of posts()) {
          if (!open.has(post.id) && (said[post.id] || o.now() - post.at >= LISTED_WITHIN_MS)) await markOne(post)
        }
      } finally { sweeping = false }
    },
  }
}
