import { TASK_CUT_NOTE, cutNote, greeting, newsPrompt, onlyHum, spokenParts, type TalkEvent } from '../../core/talk.ts'
import type { Brain } from './brain.ts'
import type { Desk } from './desk.ts'
import { newsBox } from './newsbox.ts'
import type { Voice } from './voice.ts'

export type Parts = { hear: (pcm: Buffer) => Promise<string>; brain: Brain; speak: Voice['speak']; desk: Desk; cap: { full: (now: number) => boolean; add: (now: number) => void } }
type Tell = (e: TalkEvent) => void
type Ask = { prompt: string; tell: Tell; signal: AbortSignal; heard?: string }

const shownToCaller = () => undefined

function talker(o: Parts, over: AbortSignal) {
  let current: { stop: AbortController; done: Promise<void> } | undefined
  let said: string[] = []
  let failedTask = ''
  let taskOpen = false

  async function hand(task: string, heard: string, tell: Tell) {
    taskOpen = false
    await o.desk.hand(task, heard).then(() => tell({ task }), (e: Error) => {
      failedTask = `[The task "${task}" could not start: ${e.message}]\n`
      tell({ error: `Kage did not take that task: ${e.message}` })
    })
  }

  async function answer({ prompt, tell, signal, heard }: Ask) {
    const lines: string[] = []
    said = lines
    taskOpen = heard !== undefined
    for await (const part of spokenParts(o.brain.think(prompt, signal))) {
      if (signal.aborted) return
      if ('say' in part) {
        tell({ say: part.say, n: lines.push(part.say) - 1 })
        for await (const pcm of o.speak(part.say, signal)) tell({ pcm: pcm.toString('base64') })
      } else if (heard !== undefined) await hand(part.task, heard, tell)
    }
    taskOpen = false
  }

  return {
    busy: () => current?.done,
    promptFor(heard: string, cut: string) {
      const prompt = `${failedTask}${cutNote(cut, said)}${taskOpen ? TASK_CUT_NOTE : ''}${heard}`
      failedTask = ''
      return prompt
    },
    say(ask: Ask) {
      current?.stop.abort()
      const stop = new AbortController(), signal = AbortSignal.any([ask.signal, stop.signal, over])
      const done = answer({ ...ask, signal }).catch((e: Error) => { if (!signal.aborted) throw e })
      const mine = { stop, done: done.catch(shownToCaller) }
      current = mine
      return done.finally(() => { if (current === mine) current = undefined })
    },
  }
}

export function talkLine(o: Parts) {
  const over = new AbortController(), talk = talker(o, over.signal), box = newsBox(o.desk.news)
  let hearing: Promise<unknown> | undefined

  async function wordsIn(clip: Buffer) {
    const words = o.hear(clip), settled = words.then(() => {}, shownToCaller).then(() => { if (hearing === settled) hearing = undefined })
    hearing = settled
    const heard = await words
    return onlyHum(heard) ? '' : heard
  }

  return {
    start: (tell: Tell, signal: AbortSignal) => talk.say({ prompt: greeting(o.desk.recent), tell, signal }),
    async turn(clip: Buffer, cut: string, tell: Tell, signal: AbortSignal) {
      const heard = await wordsIn(clip)
      if (signal.aborted || over.signal.aborted) return
      tell({ heard })
      if (!heard) return
      box.ownerSpoke({ heardNone: cut === 'early' })
      if (o.cap.full(Date.now())) throw new Error('That is a lot of talking for one hour. Try again later, or raise talk.perHour.')
      o.cap.add(Date.now())
      await talk.say({ prompt: talk.promptFor(heard, cut), tell, signal, heard })
    },
    async news(tell: Tell, signal: AbortSignal, waitMs = 25_000) {
      if (!await box.arrived(AbortSignal.any([signal, over.signal]), waitMs)) return
      for (let wait = talk.busy() ?? hearing; wait && !signal.aborted; wait = talk.busy() ?? hearing) await wait
      if (signal.aborted || over.signal.aborted) return
      const got = box.take()
      if (!got) return
      tell({ news: true })
      await talk.say({ prompt: newsPrompt(got.texts, got.cards), tell, signal })
    },
    end() { over.abort(); o.brain.forget() },
  }
}
