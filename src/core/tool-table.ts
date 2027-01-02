import type { Sender } from './gate.ts'

type ToolRule = {
  card: boolean | { notFor: readonly string[] }
  needsSlack?: true
  ownerOnly?: true
  posts?: true
  loadFirst?: 'where it may post' | 'on a call'
  sideBySide?: true
  kagelet?: 'posts' | 'works'
  openTo?: readonly Extract<Sender, 'voice' | 'agent' | 'guest'>[]
  whereCarriedOn?: 'closed' | 'owner only'
}

const TOOLS = {
  reply: { card: false, posts: true, loadFirst: 'where it may post', kagelet: 'posts', openTo: ['voice', 'agent', 'guest'] },
  edit_message: { card: false, needsSlack: true, posts: true, kagelet: 'posts', openTo: ['agent'] },
  delete_message: { card: false, needsSlack: true, kagelet: 'works' },
  send_file: { card: false, needsSlack: true, posts: true, whereCarriedOn: 'closed' },
  make_canvas: { card: false, needsSlack: true, posts: true, kagelet: 'posts', whereCarriedOn: 'closed' },
  edit_canvas: { card: false, needsSlack: true, posts: true, kagelet: 'posts' },
  message_people: { card: false, needsSlack: true, posts: true, whereCarriedOn: 'owner only' },
  post_as_owner: { card: false, needsSlack: true, posts: true },
  post_as_kage: { card: true, needsSlack: true, posts: true },
  follow_thread: { card: false, needsSlack: true },
  take_over_chat: { card: false, posts: true },
  slack_search: { card: false, needsSlack: true, ownerOnly: true, loadFirst: 'on a call', sideBySide: true },
  slack_read: { card: false, needsSlack: true, ownerOnly: true, loadFirst: 'on a call', sideBySide: true },
  waiting: { card: true },
  mark_handled: { card: false },
  log_prod_write: { card: true },
  link_issue: { card: true, whereCarriedOn: 'closed' },
  report_issue: { card: false },

  schedule: { card: false, whereCarriedOn: 'closed' },
  unschedule: { card: false },
  schedules: { card: false },
  move_job: { card: true },
  restore_job: { card: true },
  tune_job: { card: true },
  approve_script: { card: false },
  shadow_verdict: { card: true },
  away: { card: true },
  back: { card: true },

  report: { card: true, kagelet: 'works' },
  message_kagelet: { card: true, kagelet: 'posts' },
  propose_memory: { card: true, kagelet: 'works' },
  kagelets: { card: false },
  manage_kagelet: { card: { notFor: ['save', 'revoke'] } },
  tell_kagelet: { card: true },
  review_kagelet_memory: { card: false },

  browser_tabs: { card: false, ownerOnly: true },
  browser_read: { card: false, ownerOnly: true },
  browser_take_screenshot: { card: false, ownerOnly: true },
  browser_snapshot: { card: false, ownerOnly: true },
  browser_click: { card: false, ownerOnly: true },
  browser_type: { card: false, ownerOnly: true },
  browser_press_key: { card: false, ownerOnly: true },
  browser_navigate: { card: false, ownerOnly: true },
  browser_steps: { card: false, ownerOnly: true },
  computer_look: { card: false, ownerOnly: true },
  computer_act: { card: false, ownerOnly: true },
  computer_record: { card: false, ownerOnly: true },
  gmail_search: { card: true, ownerOnly: true },
  gmail_read: { card: true, ownerOnly: true },
  calendar_upcoming: { card: true, ownerOnly: true },

  app_look: { card: true },
  app_do: { card: true },
  db_read: { card: false, sideBySide: true },
  web_search: { card: false, sideBySide: true },
  phone: { card: false },
  sms_campaign: { card: true },
  meeting_join: { card: false },
  set_model: { card: false },
  set_setting: { card: false },
  owner_profile: { card: true },
  flag_knowledge: { card: false },
  last_roundup: { card: false },
  thought: { card: false },
  dream_lessons: { card: false },
} as const satisfies Record<string, ToolRule>

export type ToolName = keyof typeof TOOLS
const rules: Record<string, ToolRule> = TOOLS
export const TOOL_NAMES = Object.keys(TOOLS)
export const OWN_PREFIX = 'mcp__kage__'

export const toolsThat = (are: (rule: ToolRule) => boolean) => TOOL_NAMES.filter(name => are(rules[name]!))
export const ruleOf = (name: string): ToolRule | undefined => Object.hasOwn(rules, name) ? rules[name] : undefined

export function runsWithoutCard(tool: string, input: Record<string, unknown>): boolean {
  const card = tool.startsWith(OWN_PREFIX) ? ruleOf(tool.slice(OWN_PREFIX.length))?.card ?? true : true
  return typeof card === 'boolean' ? !card : card.notFor.some(action => action === input.action)
}

export const offered = (slack: boolean) => (tool: { name: string }) => slack || !ruleOf(tool.name)?.needsSlack
