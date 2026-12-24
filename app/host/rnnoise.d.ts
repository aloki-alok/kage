declare module '@jitsi/rnnoise-wasm/dist/rnnoise.js' {
  type Rnnoise = {
    HEAPF32: Float32Array;
    _malloc(bytes: number): number;
    _free(at: number): void;
    _rnnoise_create(): number;
    _rnnoise_destroy(state: number): void;
    _rnnoise_process_frame(state: number, out: number, input: number): number;
  };
  export default function createRnnoise(options: { locateFile: () => string }): Promise<Rnnoise>;
}
