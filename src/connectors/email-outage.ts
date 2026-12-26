import { ownerLines } from '../core/messages.ts'
import type { Mail } from './email.ts'
import type { Saved } from '../runtime/store.ts'

const TOLD = 'mail-refused'
const REFUSALS = 20

type AwsError = { name?: string; $metadata?: { httpStatusCode?: number }; $retryable?: { throttling?: boolean } }

function refusalIn(e: unknown, { accessKeyId, secretAccessKey }: Mail) {
  if (!accessKeyId || !secretAccessKey) return 'no AWS keys'
  const { name = 'unknown', $metadata, $retryable } = e as AwsError, status = $metadata?.httpStatusCode ?? 0
  const busy = $retryable?.throttling || status === 429 || /throttl/i.test(name)
  return status >= 400 && status < 500 && !busy ? name : undefined
}

export function mailOutage(o: { mail: Mail; saved: Pick<Saved, 'load' | 'save'>; notify: (text: string) => void }) {
  let refusals = 0
  return {
    failed(e: unknown) {
      const why = refusalIn(e, o.mail)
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
