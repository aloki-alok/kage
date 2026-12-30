import { madeApp, OWN_APP, pastedTokenProblem } from '../core/slack-create.ts'
import { slackManifest } from '../core/slack-manifest.ts'
import { slackTransport } from '../core/slack-transport.ts'
import { readSettings, SLACK_API } from '../runtime/config-files.ts'
import { appsReadable, saveSlackApp } from '../runtime/oauth-apps.ts'
import { authTest } from '../runtime/slack-scopes.ts'

type Refused = { refused: string }
const MAKE_MS = 20_000

export function slackAppMaker(envFile: string, call: typeof fetch) {
  let making = false

  async function askSlack(token: string, manifest: string): Promise<ReturnType<typeof madeApp>> {
    try {
      const r = await call(`${SLACK_API}/apps.manifest.create`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: new URLSearchParams({ manifest, generate_app_token: 'true' }), signal: AbortSignal.timeout(MAKE_MS) })
      return madeApp(await r.json())
    } catch { return { refused: 'Kage could not reach Slack. Check your internet, then try again.' } }
  }

  async function make(pasted: string): Promise<Refused | undefined> {
    const token = pasted.trim(), problem = pastedTokenProblem(token)
    if (problem) return { refused: problem }
    const settings = readSettings(envFile)
    if (slackTransport(settings) !== 'socket') return { refused: `This Kage hears Slack through a public address. ${OWN_APP}` }
    if (!appsReadable(envFile)) return { refused: 'Kage cannot read oauth-apps.json in its settings folder, so it changed nothing. Fix or remove that file, then try again.' }
    const manifest = JSON.stringify(slackManifest({ name: settings.config.name ?? 'kage', transport: 'socket' }))
    const [made, who] = await Promise.all([askSlack(token, manifest), authTest(token, call)])
    if ('refused' in made) return made
    saveSlackApp(envFile, { ...made.app, ...who?.teamId && { team: who.teamId } })
    return undefined
  }

  return async (pasted: string): Promise<Refused | undefined> => {
    if (making) return { refused: 'Kage is still making your Slack app. Wait a few seconds.' }
    making = true
    try { return await make(pasted) } catch { return { refused: 'Kage could not save the Slack app. Check that this computer has free space, then try again.' } } finally { making = false }
  }
}
