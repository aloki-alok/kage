import createRnnoise from '@jitsi/rnnoise-wasm/dist/rnnoise.js';
import wasmUrl from '@jitsi/rnnoise-wasm/dist/rnnoise.wasm?url';
import type { Denoiser } from './clean.ts';

const PIECE_BYTES = 480 * Float32Array.BYTES_PER_ELEMENT;

export async function openDenoiser(): Promise<{ clean: Denoiser; close: () => void }> {
  const rnn = await createRnnoise({ locateFile: () => wasmUrl });
  const state = rnn._rnnoise_create(), at = rnn._malloc(PIECE_BYTES), slot = at / Float32Array.BYTES_PER_ELEMENT;
  return {
    clean(piece) {
      rnn.HEAPF32.set(piece, slot);
      const voice = rnn._rnnoise_process_frame(state, at, at);
      piece.set(rnn.HEAPF32.subarray(slot, slot + piece.length));
      return voice;
    },
    close() { rnn._rnnoise_destroy(state); rnn._free(at); },
  };
}
