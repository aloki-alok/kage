import { createRequire } from 'node:module'
import { join } from 'node:path'
import { withoutSilence } from '../../core/talk.ts'
import { MAC_STYLES } from '../../core/talk-options.ts'

type Audio = { samples: Float32Array; sampleRate: number }
type Tts = { sampleRate: number; generate: (o: { text: string; enableExternalBuffer: boolean; generationConfig: { sid: number; numSteps: number; speed: number; extra: { lang: string } } }) => Audio }
type Sherpa = { OfflineTts: new (o: object) => Tts; LinearResampler: new (from: number, to: number) => { flush: (samples: Float32Array) => Float32Array } }
type Ask = { id: number; text: string; language: string; style?: number }

const STEPS = 5, SPEED = 1.05, THREADS = 2, RATE = 24_000
const { OfflineTts, LinearResampler } = createRequire(import.meta.url)('sherpa-onnx-node') as Sherpa
const file = (name: string) => join(process.argv[2]!, name)
const tts = new OfflineTts({
  model: { supertonic: { durationPredictor: file('duration_predictor.int8.onnx'), textEncoder: file('text_encoder.int8.onnx'), vectorEstimator: file('vector_estimator.int8.onnx'), vocoder: file('vocoder.int8.onnx'), ttsJson: file('tts.json'), unicodeIndexer: file('unicode_indexer.bin'), voiceStyle: file('voice.bin') }, numThreads: THREADS, provider: 'cpu', debug: false },
  maxNumSentences: 1,
})

function voiceOf(text: string, lang: string, sid: number): Uint8Array {
  const { samples } = tts.generate({ text, enableExternalBuffer: true, generationConfig: { sid, numSteps: STEPS, speed: SPEED, extra: { lang } } })
  const sound = withoutSilence(samples, tts.sampleRate)
  if (!sound.length) throw new Error('The voice made no sound.')
  const played = new LinearResampler(tts.sampleRate, RATE).flush(sound)
  return new Uint8Array(Int16Array.from(played, v => Math.max(-1, Math.min(1, v)) * 32_767).buffer)
}

process.on('message', ({ id, text, language, style = MAC_STYLES.mac }: Ask) => {
  try { process.send!({ id, voice: voiceOf(text, language, style) }) } catch (e) { process.send!({ id, error: e instanceof Error ? e.message : String(e) }) }
})
process.on('disconnect', () => process.exit(0))
process.send!({ ready: true })
