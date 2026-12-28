export const SLOW_FIRST = [
  'tests/hub-rerun.test.ts',
  'src/cli/tests/app-ports.test.ts',
  'tests/hub-runs.test.ts',
  'src/cli/tests/app-control.test.ts',
  'tests/setup.test.ts',
  'src/cli/tests/quiet-cli.test.ts',
  'src/cli/tests/hub-ask-cli.test.ts',
  'tests/install-states.test.ts',
  'src/cli/tests/app-cli.test.ts',
  'tests/owner-channel.test.ts',
  'tests/service.test.ts',
  'tests/watch-wiring.test.ts',
  'src/cli/tests/thread-cli.test.ts',
  'src/connectors/tests/whatsapp-stand-in.test.ts',
  'src/runtime/tests/phone-switch.test.ts',
  'src/cli/tests/json-cli.test.ts',
  'src/runtime/tests/pane-turn.test.ts',
  'tests/core-install.test.ts',
  'src/runtime/tests/phone-owners.test.ts',
  'tests/desktop-install.test.ts',
]

export function pick(files: string[], shard: string | undefined): string[] {
  const ordered = [...SLOW_FIRST.filter(f => files.includes(f)), ...files.filter(f => !SLOW_FIRST.includes(f))]
  if (shard === undefined) return ordered
  const [, at, of] = /^(\d+)\/(\d+)$/.exec(shard)?.map(Number) ?? []
  if (!at || !of || at > of) throw new Error(`--shard=${shard} names no shard. Use --shard=1/4 to --shard=4/4.`)
  return ordered.filter((_, i) => i % of === at - 1)
}
