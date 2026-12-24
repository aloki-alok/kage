import { WORDS } from '../phone-words.ts'
import { ELSEWHERE, fakeWorld, type Fails } from './phone-world-setup.ts'

export type World = ReturnType<typeof fakeWorld>
export type Step = 'on' | 'off' | 'check' | 'start' | 'stop' | 'rename' | 'forward' | 'unforward' | 'wipe' | 'release' | 'heal' | 'switch' | 'logout' | 'other' | 'unother' | 'rename tailnet' | 'free disk' | 'lose setup' | 'damage setup' | 'replace' | `fail ${keyof Fails}`

function lose({ truth }: World, left: World['truth']['stored']) {
  truth.stored = left
  for (const served of Object.values(truth.serve)) served.mine = false
}

function change(w: World, step: Step) {
  const { truth } = w, at = truth.account === 'out' ? undefined : truth.serve[truth.account]
  if (step === 'rename') truth.names.a = truth.names.a.replace(/^[^.]+/, host => host === 'box' ? 'desk' : 'box')
  else if (step === 'rename tailnet') truth.names.a = truth.names.a.replace(/(tail1|fancy)(?=\.ts)/, net => net === 'tail1' ? 'fancy' : 'tail1')
  else if (step === 'free disk') w.fails.save = false
  else if (step === 'lose setup') lose(w, { wanted: false })
  else if (step === 'damage setup') lose(w, { wanted: false, mayBeUp: [{ id: 0, login: '', name: '' }], note: WORDS.damaged })
  else if (step === 'forward') truth.forward = true
  else if (step === 'unforward') truth.forward = false
  else if ((step === 'switch' || step === 'logout') && truth.servedUnseen) return
  else if (step === 'switch') truth.account = truth.account === 'a' ? 'b' : 'a'
  else if (step === 'logout') truth.account = 'out'
  else if (step === 'wipe' && at) Object.assign(at, { to: undefined, mine: false })
  else if (step === 'other' && at) Object.assign(at, { to: ELSEWHERE, mine: false })
  else if (step === 'unother' && at?.to === ELSEWHERE) at.to = undefined
  else if (step === 'release') {
    w.fails.hang = false
    w.release()
  }
  else if (step === 'heal') w.heal()
  else if (step.startsWith('fail ')) w.fails[step.slice(5) as keyof Fails] = true
}

export async function begin(w: World, step: Step) {
  const life = w.life()
  const shown = life.words([]).heldPort
  if (step === 'on' || step === 'off') void life[step]()
  else if (step === 'replace') void (shown !== undefined && life.on(shown))
  else if (step === 'check') void w.fire()
  else if (step === 'start') await w.start()
  else if (step === 'stop') await w.stop()
  else change(w, step)
}

export async function play(w: World, step: Step) {
  await begin(w, step)
  await w.quiet()
}
