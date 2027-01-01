import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'

const args = process.argv.slice(2)
if (args[0] === 'auth') { console.log('{}'); process.exit(0) }
if (!args.includes('--input-format')) process.exit(0)

const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : args.find(a => a.startsWith(`${name}=`))?.slice(name.length + 1) }
const session = flag('--session-id') ?? flag('--resume') ?? randomUUID()
const project = `${process.env.HOME}/.claude/projects/${process.cwd().replace(/[^A-Za-z0-9]/g, '-')}`
mkdirSync(project, { recursive: true })
const write = (line: object) => process.stdout.write(`${JSON.stringify(line)}\n`)
const keep = (type: 'user' | 'assistant', content: unknown) => appendFileSync(`${project}/${session}.jsonl`, `${JSON.stringify({ type, uuid: randomUUID(), sessionId: session, timestamp: new Date().toISOString(), message: { role: type, content } })}\n`)

type Reply = Record<string, unknown>
const waiting = new Map<string, (response: Reply) => void>()
function ask(request: object): Promise<Reply> {
  const request_id = randomUUID()
  write({ type: 'control_request', request_id, request })
  return new Promise(done => waiting.set(request_id, done))
}

let calls = 0
const rpc = (method: string, params: object) => ask({ subtype: 'mcp_message', server_name: 'kage', message: { jsonrpc: '2.0', id: ++calls, method, params } })

async function tool(name: string, input: object) {
  const id = `toolu_${randomUUID().slice(0, 12)}`
  keep('assistant', [{ type: 'tool_use', id, name: `mcp__kage__${name}`, input }])
  const answer = await rpc('tools/call', { name, arguments: input })
  const result = (answer.mcp_response as { result?: { content?: { text?: string }[] } } | undefined)?.result
  keep('user', [{ type: 'tool_result', tool_use_id: id, content: result?.content?.[0]?.text ?? JSON.stringify(answer) }])
}

function usesATool() {
  write({ type: 'assistant', parent_tool_use_id: null, session_id: session, uuid: randomUUID(), message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${randomUUID().slice(0, 12)}`, name: 'Read', input: {} }] } })
}

function hitsTheLimit() {
  write({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: Math.ceil(Date.now() / 1000) + 3 }, session_id: session, uuid: randomUUID() })
  write({ type: 'assistant', parent_tool_use_id: null, session_id: session, uuid: randomUUID(), error: 'rate_limit', message: { role: 'assistant', content: [] } })
  return 'failed' as const
}

function cannotConnect() {
  write({ type: 'assistant', parent_tool_use_id: null, session_id: session, uuid: randomUUID(), error: 'server_error', message: { role: 'assistant', content: [] } })
  return 'failed' as const
}

async function turn(content: string) {
  const channel = /channel="([^"]*)"/.exec(content)?.[1] ?? '', thread_ts = /thread_ts="([^"]*)"/.exec(content)?.[1] ?? ''
  const reply = (text: string, more: object = {}) => tool('reply', { channel, thread_ts, text, ...more })
  if (content.includes('SCHEDULE-FIRED') && !content.includes('PLEASE-REMIND')) return reply('the reminder fired')
  if (content.includes('PLEASE-REMIND')) {
    await tool('schedule', { cron: '* * * * *', recurring: false, prompt: 'SCHEDULE-FIRED say the reminder fired' })
    return reply('reminder set')
  }
  if (content.includes('cut off by a restart')) return reply('resumed after the restart')
  if (content.includes('PLEASE-HANG')) {
    usesATool()
    await reply('working on it')
    return new Promise<void>(() => {})
  }
  if (content.includes('PLEASE-DIE')) {
    if (existsSync(`${process.env.HOME}/died`)) return reply('came back')
    writeFileSync(`${process.env.HOME}/died`, '')
    usesATool()
    await reply('about to stop')
    process.exit(1)
  }
  if (content.includes('PLEASE-LIMIT')) {
    usesATool()
    await reply(content.includes('- posted:') ? 'saw what was posted' : 'posted part one')
    return hitsTheLimit()
  }
  if (content.includes('PLEASE-DROP')) {
    const dropped = `${process.env.HOME}/dropped-${thread_ts}`
    if (existsSync(dropped) && content.includes('STAY-BUSY')) {
      usesATool()
      await reply('retrying now')
      return new Promise<void>(() => {})
    }
    if (existsSync(dropped)) return reply('came back online')
    writeFileSync(dropped, '')
    return cannotConnect()
  }
  if (content.includes('PLEASE-TWO-CARDS')) {
    for (const branch of ['one', 'two']) await ask({ subtype: 'can_use_tool', tool_name: 'Bash', input: { command: `git push --force origin ${branch}` }, tool_use_id: `toolu_${randomUUID().slice(0, 12)}` })
    await new Promise(done => setTimeout(done, 2000))
    return reply('asked twice')
  }
  if (content.includes('PLEASE-CARD')) {
    const answer = await ask({ subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push --force origin main' }, tool_use_id: `toolu_${randomUUID().slice(0, 12)}` })
    return reply(`card answered ${answer.behavior}`)
  }
  const answers = [...content.matchAll(/Approval answer: The owner said (yes|no) to the card/g)].map(m => m[1])
  if (answers.length) {
    await new Promise(done => setTimeout(done, 1500))
    return reply(`after the owner said ${answers.join(' and ')}`)
  }
  if (content.includes('PLEASE-HOLD')) await new Promise(done => setTimeout(done, 5000))
  if (content.includes('PLEASE-ASK')) return reply('Which colour, red or blue?', { waiting: 'Which colour?', waiting_on: 'owner', brief: { about: 'The colour of the test button.', now: 'Two colours fit.', pick: 'Red, because it is easier to see.' }, options: ['Red', 'Blue'] })
  return reply(`echo: ${/say [a-z ]+[a-z]/.exec(content)?.[0] ?? 'ok'}`)
}

let queue = Promise.resolve()
const waitingTogether: string[] = []
createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line) as { type: string; request_id?: string; request?: { subtype?: string }; response?: { request_id: string; response?: Reply }; message?: { content: unknown } }
  if (m.type === 'control_request') return void write({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: m.request?.subtype === 'initialize' ? { hook_on_failure_supported: true, commands: [], agents: [], models: [], account: {}, output_style: 'default', available_output_styles: [] } : {} } })
  if (m.type === 'control_response') return void waiting.get(m.response!.request_id)?.(m.response!.response ?? {})
  if (m.type !== 'user') return
  const said = typeof m.message!.content === 'string' ? m.message!.content : JSON.stringify(m.message!.content)
  keep('user', said)
  waitingTogether.push(said)
  queue = queue.then(async () => {
    if (!waitingTogether.length) return
    const content = waitingTogether.splice(0).join('\n\n')
    const failed = await turn(content) === 'failed'
    write({ type: 'result', subtype: 'success', is_error: failed, result: 'done', session_id: session, uuid: randomUUID(), total_cost_usd: Number(/BILL-(\d+)/.exec(content)?.[1] ?? 0), num_turns: 1, duration_ms: 1, duration_api_ms: 1, usage: { input_tokens: 1000, output_tokens: 1 }, modelUsage: {}, permission_denials: [] })
  }).catch(e => { process.stderr.write(`fake claude: ${(e as Error).stack}\n`) })
})
process.stdin.on('end', () => process.exit(0))
