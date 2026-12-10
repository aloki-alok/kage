import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { OAUTH_PROVIDERS, type OAuthProvider } from '../core/oauth.ts'
import { SLACK_API } from './config-files.ts'

const App = z.strictObject({ clientId: z.string().min(1), clientSecret: z.string().min(1).optional() })
const Apps = z.strictObject({ slack: App.optional(), github: App.optional(), google: App.optional() })
type OAuthApp = z.infer<typeof App>

const oauthAppsFile = (envFile: string) => join(dirname(envFile), 'oauth-apps.json')

export function oauthApp(envFile: string, provider: OAuthProvider): OAuthApp | undefined {
  const file = oauthAppsFile(envFile)
  if (!existsSync(file)) return undefined
  try { return Apps.parse(JSON.parse(readFileSync(file, 'utf8')))[provider] } catch { return undefined }
}

export const providerOf = (name: string): OAuthProvider | undefined => OAUTH_PROVIDERS.find(p => p === name)

export const TOKEN_URLS: Record<OAuthProvider, string> = {
  google: 'https://oauth2.googleapis.com/token',
  github: 'https://github.com/login/oauth/access_token',
  slack: `${SLACK_API}/oauth.v2.access`,
}
