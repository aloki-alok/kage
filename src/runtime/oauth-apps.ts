import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { OAUTH_PROVIDERS, type OAuthProvider } from '../core/oauth.ts'
import type { SlackApp } from '../core/slack-create.ts'
import { SLACK_API, writePrivate } from './config-files.ts'

const App = z.strictObject({ clientId: z.string().min(1), clientSecret: z.string().min(1).optional() })
const Slack = App.extend({ appToken: z.string().min(1).optional(), team: z.string().min(1).optional() })
const Apps = z.strictObject({ slack: Slack.optional(), github: z.unknown().optional(), google: App.optional() })
type OAuthApp = z.infer<typeof Slack>

const oauthAppsFile = (envFile: string) => join(dirname(envFile), 'oauth-apps.json')
const savedApps = (file: string) => (existsSync(file) ? Apps.parse(JSON.parse(readFileSync(file, 'utf8'))) : {})

export function oauthApp(envFile: string, provider: OAuthProvider): OAuthApp | undefined {
  try { return savedApps(oauthAppsFile(envFile))[provider] } catch { return undefined }
}

export function appsReadable(envFile: string): boolean {
  try { return Boolean(savedApps(oauthAppsFile(envFile))) } catch { return false }
}

export function saveSlackApp(envFile: string, slack: SlackApp) {
  const file = oauthAppsFile(envFile)
  writePrivate(file, { ...savedApps(file), slack })
}

export const providerOf = (name: string): OAuthProvider | undefined => OAUTH_PROVIDERS.find(p => p === name)

export const TOKEN_URLS: Record<OAuthProvider, string> = {
  google: 'https://oauth2.googleapis.com/token',
  slack: `${SLACK_API}/oauth.v2.access`,
}
