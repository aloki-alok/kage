import type { Config } from '../core/config.ts'
import { agentLine } from '../core/config.ts'
import { claudeAllow } from '../runtime/owner-claude.ts'
import { permissionHub } from '../runtime/permissions.ts'

type Options = Omit<Parameters<typeof permissionHub>[0], 'config'> & { config: () => Config; cwd: string; env?: { HOME?: string; CLAUDE_CONFIG_DIR?: string } }

export function hubPermissions({ config, cwd, env, ...o }: Options) {
  return permissionHub({
    ...o,
    config: () => {
      const c = config(), teammates = c.people?.teammates ?? []
      return {
        shared: c.sharedTools ?? [], teammateDb: c.dbRead?.teammateRoutes ?? [],
        trusted: teammates.flatMap(t => t.trusted && t.user ? [t.user] : []), apps: (c.people?.agents ?? []).map(agentLine),
        claude: claudeAllow(cwd, env),
      }
    },
  })
}
