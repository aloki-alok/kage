import { createRequire } from 'node:module'

type Stream = { acceptWaveform: (wave: { sampleRate: number; samples: Float32Array }) => void; inputFinished: () => void }
type Extractor = { createStream: () => Stream; compute: (stream: Stream) => Float32Array }
type Ask = { id: number; samples: Float32Array }

const RATE = 16_000
const { SpeakerEmbeddingExtractor } = createRequire(import.meta.url)('sherpa-onnx-node') as { SpeakerEmbeddingExtractor: new (o: { model: string; numThreads: number; debug: boolean }) => Extractor }
const model = new SpeakerEmbeddingExtractor({ model: process.argv[2]!, numThreads: 1, debug: false })

function voiceOf(samples: Float32Array): number[] {
  const stream = model.createStream()
  stream.acceptWaveform({ sampleRate: RATE, samples })
  stream.inputFinished()
  const voice = model.compute(stream), size = Math.hypot(...voice)
  return Array.from(voice, v => v / size)
}

process.on('message', ({ id, samples }: Ask) => {
  try { process.send!({ id, voice: voiceOf(samples) }) } catch (e) { process.send!({ id, error: e instanceof Error ? e.message : String(e) }) }
})
process.on('disconnect', () => process.exit(0))
process.send!({ ready: true })
