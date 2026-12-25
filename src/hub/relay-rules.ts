import { isAppChat } from '../core/ssm.ts'

type Cleared = { ok: true } | { ok: false; why: string }
type Turns = { computerTurn: (key: string) => string | undefined; ownerTurn: (key: string) => boolean; turnOf: (key: string) => string | undefined }

const TYPE_IT_HERE = 'a chat in the Kage app reaches servers only during a turn, and only while everything in it came from the app on the computer. One of these happened here: no turn is running, a message or a yes came from a phone, a call or another place, a job ran, or a restart or a usage limit cut the work. Do not retry in this chat. Ask the owner to start a new chat in the app on the computer, or to run the step from the Slack DM with Kage'

export function relayRules(o: { ownerOnly: (key: string) => boolean; turns: () => Turns | undefined; steps: { allow: (key: string) => Promise<Cleared>; passOf: (key: string) => string | undefined } }) {
  const inOwnerTurn = (key: string) => o.turns()?.ownerTurn(key) === true
  return {
    trusted: (key: string) => isAppChat(key) ? o.turns()?.computerTurn(key) !== undefined : o.ownerOnly(key) || inOwnerTurn(key),
    clear: async (key: string): Promise<Cleared> => isAppChat(key) ? { ok: false, why: TYPE_IT_HERE } : o.steps.allow(key),
    turnOf(key: string) {
      if (isAppChat(key)) return o.turns()?.computerTurn(key)
      if (o.ownerOnly(key)) return undefined
      return inOwnerTurn(key) ? o.turns()?.turnOf(key) : o.steps.passOf(key)
    },
  }
}
