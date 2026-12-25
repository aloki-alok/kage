import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { envFilePath, readSettings } from '../src/runtime/config-files.ts'
import { ownFolders } from '../src/core/conversations.ts'
import { memoryDirs, senderFile } from '../src/core/guards.ts'
import { toolRefusal } from '../src/runtime/path-guards.ts'
import { markTurn, pastOf } from '../src/runtime/pane-turn.ts'

const thread = process.env.KAGE_THREAD
if (thread) {
  const { tool_name, tool_input, cwd, session_id } = JSON.parse(readFileSync(0, 'utf8'))
  const envFile = envFilePath()
  const dir = dirname(envFile)
  try { markTurn(dir, thread, 'step') } catch {}
  let harness, sharedTools
  try { ({ harness, sharedTools } = readSettings(envFile).config) } catch {}
  let sender: string | undefined
  try { sender = readFileSync(senderFile(dir, thread), 'utf8').trim() } catch {}
  const reason = toolRefusal(tool_name, tool_input ?? {}, sender, { ownerMemory: memoryDirs(process.env.HOME!, envFile, harness).owner, envFile, sharedTools, side: thread.includes('#side-'), cwd, folders: ownFolders(thread), session: session_id, past: pastOf(dir, thread) })
  if (reason) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))
}
