import { onlyOwnerSpeaks, parseSessionKey } from '../core/conversations.ts'
import type { Config } from '../core/config.ts'
import { openWebSearch } from '../runtime/tools/web-search-tools.ts'

const webSearch = openWebSearch(fetch)

const mayRoute = (connector = '') => connector === 'slack' || onlyOwnerSpeaks(connector)

export const readRoutesFor = (key: string, config: Config) =>
  mayRoute(parseSessionKey(key)?.conversation.connector) ? { dbRoutes: { routes: () => config.dbRead?.routes ?? {}, teammateRoutes: () => config.dbRead?.teammateRoutes ?? [], maxRows: config.dbRead?.maxRows || 200 } } : {}

export const webSearchFor = (key: string, config: Config) =>
  config.fastSearch && parseSessionKey(key)?.conversation.connector !== 'voice' ? { webSearch } : {}
