import { ownerLines } from '../core/messages.ts'
import type { Saved } from '../runtime/store.ts'

const TOLD = 'mail-refused'
const REFUSALS = 20

const answered = (e: unknown) => {
  const { name, $metadata } = e as { name?: string; $metadata?: { httpStatusCode?: number } }
  return $metadata?.httpStatusCode !== undefined || name === 'CredentialsProviderError' ? name : undefined
}

export function mailOutage(o: { saved: Pick<Saved, 'load' | 'save'>; notify: (text: string) => void }) {
  let refusals = 0
  return {
    failed(e: unknown) {
      const why = answered(e)
      if (!why || ++refusals < REFUSALS || o.saved.load(TOLD)) return
      o.saved.save(TOLD, true)
      o.notify(ownerLines.emailRefused(why))
    },
    works() {
      refusals = 0
      if (!o.saved.load(TOLD)) return
      o.saved.save(TOLD, null)
      o.notify(ownerLines.emailWorks())
    },
  }
}
