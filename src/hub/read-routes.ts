import { onlyOwnerSpeaks, parseSessionKey } from '../core/conversations.ts'
import type { Config } from '../core/config.ts'

const mayRoute = (connector = '') => connector === 'slack' || onlyOwnerSpeaks(connector)

export const readRoutesFor = (key: string, config: Config) =>
  mayRoute(parseSessionKey(key)?.conversation.connector) ? { dbRoutes: { routes: () => config.dbRead?.routes ?? {}, teammateRoutes: () => config.dbRead?.teammateRoutes ?? [], maxRows: config.dbRead?.maxRows || 200 } } : {}
