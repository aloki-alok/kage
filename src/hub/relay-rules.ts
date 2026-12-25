import { isAppChat } from '../core/ssm.ts'

type Cleared = { ok: true } | { ok: false; why: string }
type Turns = { computerTurn: (key: string) => string | undefined; ownerTurn: (key: string) => boolean; turnOf: (key: string) => string | undefined }

const TYPE_IT_HERE = 'a chat in the Kage app reaches servers only during a turn, and only while everything in it came from the app on the computer. One of these happened here: no turn is running, a message or a yes came from a phone, a call or another place, a job ran, or a restart or a usage limit cut the work. Do not retry in this chat. Ask the owner to start a new chat in the app on the computer, or to run the step from the Slack DM with Kage'

const READS_A_RESULT = 'this turn reads a kagelet\'s result, which is not the owner\'s words, so it reaches no server. Run the step in a later message from the owner'

export function relayRules(o: { answering: (key: string) => boolean; ownerOnly: (key: string) => boolean; turns: () => Turns | undefined; steps: { allow: (key: string) => Promise<Cleared>; passOf: (key: string) => string | undefined } }) {
  const inOwnerTurn = (key: string) => o.turns()?.ownerTurn(key) === true
  return {
    trusted: (key: string) => !o.answering(key) && (isAppChat(key) ? o.turns()?.computerTurn(key) !== undefined : o.ownerOnly(key) || inOwnerTurn(key)),
    clear: async (key: string): Promise<Cleared> => o.answering(key) ? { ok: false, why: READS_A_RESULT } : isAppChat(key) ? { ok: false, why: TYPE_IT_HERE } : o.steps.allow(key),
    turnOf(key: string) {
      if (o.answering(key)) return undefined
      if (isAppChat(key)) return o.turns()?.computerTurn(key)
      if (o.ownerOnly(key)) return undefined
      return inOwnerTurn(key) ? o.turns()?.turnOf(key) : o.steps.passOf(key)
    },
  }
}
