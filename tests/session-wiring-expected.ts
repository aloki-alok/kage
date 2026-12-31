export const ORDER = ['connectSlack', 'tmuxPanes', 'startBrowser', 'loadSdk', 'hubKagelets', 'sdkSessions', 'adoptable', 'limits.restore', 'scheduler', 'importCrons', 'startConnectors', 'hubClocks', 'openAppSocket', 'slack.start']
const SCREEN_TOOLS = process.platform === 'darwin' ? ['computer_act', 'computer_look', 'computer_record'] : []
export const OWNER_TOOLS = ['app_do', 'app_look', 'approve_script', 'away', 'back', ...SCREEN_TOOLS, 'db_read', 'delete_message', 'edit_canvas', 'edit_message', 'flag_knowledge', 'follow_thread', 'kagelets', 'last_roundup', 'link_issue', 'log_prod_write', 'make_canvas', 'manage_kagelet', 'mark_handled', 'meeting_join', 'message_people', 'move_job', 'owner_profile', 'phone', 'post_as_kage', 'post_as_owner', 'reply', 'restore_job', 'review_kagelet_memory', 'schedule', 'schedules', 'send_file', 'set_model', 'set_setting', 'shadow_verdict', 'slack_read', 'slack_search', 'tell_kagelet', 'thought', 'tune_job', 'unschedule', 'waiting', 'web_search']

const flags = {
  settingSources: ['user', 'project', 'local'],
  disallowed: ['CronCreate', 'CronDelete', 'CronList'],
  mcp: ['kage'],
  env: ['KAGE_SESSION', 'KAGE_READ_TOKEN', 'KAGE_SSM_TOKEN', 'KAGE_KEYS_TOKEN'],
}

const given = {
  calm: ['edited', 'keep', 'more', 'note', 'on', 'quiet', 'sent'],
  onAck: 'fn',
  onChange: 'fn',
  waSelf: 'fn',
  webSearch: ['fetch', 'rests'],
  profile: ['block', 'defer', 'flush', 'forget', 'get', 'park', 'prefill', 'set', 'spoke'],
  title: 'Kage',
  owner: 'fn',
  botDm: 'fn',
  dir: '<dir>',
  send: 'fn',
  memory: ['own', 'owner'],
  turn: 'fn',
  cardOut: 'fn',
  cardPosted: 'fn',
  markHandled: 'fn',
  slack: true,
  appHolds: 'fn',
  appLater: 'fn',
  schedules: ['add', 'hookUrl', 'list', 'measures', 'move', 'remove', 'removeAnywhere', 'restore', 'scripts', 'tune'],
  ownerChannel: 'fn',
  tellOwner: 'fn',
  afk: 'fn',
  follow: ['clear', 'heard', 'live', 'placed', 'set', 'spokenIn', 'stop'],
  settings: ['set'],
  app: ['act', 'chat', 'look', 'orders'],
  handedOnly: 'fn',
  kageletMemory: ['decide', 'notes', 'open', 'propose'],
  flagKnowledge: 'fn',
  issueLinks: ['comment', 'visible'],
  tagWaits: 'fn',
  foreignAgents: 'fn',
  meetbot: ['join'],
  ...process.platform === 'darwin' && { screen: ['act', 'look', 'shot', 'start', 'stop'] },
  shellRefusal: 'fn',
  phone: ['dial', 'ownerJob', 'people'],
  dbRead: ['command', 'maxRows'],
  dbRoutes: ['maxRows', 'routes', 'teammateRoutes'],
  kagelets: ['list', 'manage'],
  approve: 'fn',
  event: 'fn',
  trust: ['lines', 'mode'],
  onReport: 'fn',
  message: 'fn',
  toManager: 'fn',
  tellKagelet: 'fn',
}

const reads = {
  owner: 'U0TESTBOT1',
  botDm: 'D0TESTDM1',
  handedOnly: false,
  typedSecrets: true,
  typedEveryday: false,
  tagWaits: false,
  foreignAgents: [],
  appHolds: false,
  ownerChannel: 'whatsapp',
  dbCommand: 'true',
  routes: { demo: 'true' },
  teammateRoutes: [],
  trustMode: 'on',
}

const without = (from: object, keys: string[]) => Object.fromEntries(Object.entries(from).filter(([k]) => !keys.includes(k)))

export const expected: Record<string, { without: string[]; with: string[]; flags: Record<string, unknown>; ctx: Record<string, unknown> }> = {
  owner: {
    without: [], with: [],
    flags: flags,
    ctx: { ...reads, given: given },
  },
  teammate: {
    without: ['computer_act', 'computer_look', 'computer_record', 'slack_read', 'slack_search'], with: [],
    flags: { ...flags, settingSources: ['project', 'local'], connectorsOff: true, sandbox: true, env: ['KAGE_SESSION', 'KAGE_SSM_TOKEN'] },
    ctx: { ...reads, given: given },
  },
  agent: {
    without: ['computer_act', 'computer_look', 'computer_record', 'slack_read', 'slack_search'], with: [],
    flags: { ...flags, settingSources: ['project', 'local'], connectorsOff: true, sandbox: true, env: ['KAGE_SESSION', 'KAGE_SSM_TOKEN'] },
    ctx: { ...reads, given: given },
  },
  kagelet: {
    without: ['app_do', 'app_look', 'computer_act', 'computer_look', 'computer_record', 'flag_knowledge', 'follow_thread', 'kagelets', 'last_roundup', 'manage_kagelet', 'meeting_join', 'owner_profile', 'phone', 'post_as_kage', 'post_as_owner', 'review_kagelet_memory', 'set_setting', 'slack_read', 'slack_search', 'tell_kagelet', 'thought', 'web_search'], with: ['message_kagelet', 'report'],
    flags: { ...flags, model: 'sonnet', budget: 3, builtins: ['WebSearch', 'ToolSearch'], env: ['KAGE_SESSION'] },
    ctx: { ...reads, given: without({ ...given, kagelet: 'posts' }, ['flagKnowledge']) },
  },
  voice: {
    without: ['db_read', 'web_search'], with: [],
    flags: { ...flags, model: 'haiku', sandbox: true, env: ['KAGE_SESSION'] },
    ctx: { ...without(reads, ['routes', 'teammateRoutes']), given: without(given, ['dbRoutes', 'webSearch']) },
  },
  side: {
    without: ['flag_knowledge'], with: [],
    flags: { ...flags, model: 'fable' },
    ctx: { ...reads, given: without(given, ['flagKnowledge']) },
  },
  dream: {
    without: ['flag_knowledge', 'phone', 'thought', 'web_search'], with: ['dream_lessons'],
    flags: { ...flags, env: ['KAGE_SESSION', 'KAGE_READ_TOKEN'] },
    ctx: { ...reads, given: without({ ...given, dreamLessons: 'fn' }, ['flagKnowledge']) },
  },
}
