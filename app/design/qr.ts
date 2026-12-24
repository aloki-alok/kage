const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];
const FORMAT_M = 0;

export type Modules = boolean[][];
type Grid = { size: number; dark: Modules; fixed: Modules };

const num = (list: readonly number[], i: number) => list[i] ?? 0;
const lit = (rows: Modules, x: number, y: number) => rows[y]?.[x] ?? false;
const set = (rows: Modules, x: number, y: number, on: boolean) => { const row = rows[y]; if (row) row[x] = on; };

function rawBits(version: number) {
  const marks = Math.floor(version / 7) + 2;
  const aligned = version > 1 ? (25 * marks - 10) * marks - 55 : 0;
  return (16 * version + 128) * version + 64 - aligned - (version > 6 ? 36 : 0);
}

const dataWords = (version: number) => Math.floor(rawBits(version) / 8) - num(ECC_PER_BLOCK, version - 1) * num(BLOCKS, version - 1);

function times(x: number, y: number) {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((y >>> bit) & 1) * x;
  }
  return product;
}

function checkWords(data: readonly number[], count: number) {
  const divisor = Array<number>(count).fill(0);
  divisor[count - 1] = 1;
  for (let i = 0, root = 1; i < count; i++, root = times(root, 2))
    for (let j = 0; j < count; j++) divisor[j] = times(num(divisor, j), root) ^ num(divisor, j + 1);
  const rest = Array<number>(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ (rest.shift() ?? 0);
    rest.push(0);
    divisor.forEach((d, i) => { rest[i] = num(rest, i) ^ times(d, factor); });
  }
  return rest;
}

function codewords(bytes: Uint8Array, version: number) {
  const bits: number[] = [];
  const push = (value: number, width: number) => { for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(4, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  const room = dataWords(version) * 8;
  push(0, Math.min(4, room - bits.length));
  push(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) push(pad, 8);
  return Array.from({ length: room / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((byte, bit) => byte * 2 + bit, 0));
}

function interleaved(data: readonly number[], version: number) {
  const count = num(BLOCKS, version - 1), ecc = num(ECC_PER_BLOCK, version - 1);
  const total = Math.floor(rawBits(version) / 8), long = total % count, shortData = Math.floor(total / count) - ecc;
  let at = 0;
  const blocks = Array.from({ length: count }, (_, i) => {
    const part = data.slice(at, at += shortData + (i < count - long ? 0 : 1));
    return { part, check: checkWords(part, ecc) };
  });
  const column = (rows: (readonly number[])[], length: number) => Array.from({ length }, (_, i) => rows.flatMap(row => row[i] ?? [])).flat();
  return [...column(blocks.map(b => b.part), shortData + 1), ...column(blocks.map(b => b.check), ecc)];
}

function put(grid: Grid, x: number, y: number, dark: boolean) {
  if (x < 0 || y < 0 || x >= grid.size || y >= grid.size) return;
  set(grid.dark, x, y, dark);
  set(grid.fixed, x, y, true);
}

function square(grid: Grid, cx: number, cy: number, reach: number, light: readonly number[]) {
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) put(grid, cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
}

function alignments(version: number, size: number) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2, step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  return [6, ...Array.from({ length: count - 1 }, (_, i) => size - 7 - (count - 2 - i) * step)];
}

const withCheck = (value: number, poly: number, bits: number) => {
  let rest = value;
  for (let i = 0; i < bits; i++) rest = (rest << 1) ^ ((rest >>> (bits - 1)) * poly);
  return (value << bits) | rest;
};

function format(grid: Grid, mask: number) {
  const word = withCheck(FORMAT_M * 8 + mask, 0x537, 10) ^ 0x5412, bit = (i: number) => ((word >>> i) & 1) === 1;
  const { size } = grid;
  for (let i = 0; i < 15; i++) {
    const x = i < 8 ? 8 : i === 8 ? 7 : 14 - i, y = i < 6 ? i : i < 8 ? i + 1 : 8;
    put(grid, x, y, bit(i));
    if (i < 8) put(grid, size - 1 - i, 8, bit(i));
    else put(grid, 8, size - 15 + i, bit(i));
  }
  put(grid, 8, size - 8, true);
}

function versionMark(grid: Grid, version: number) {
  if (version < 7) return;
  const word = withCheck(version, 0x1f25, 12);
  for (let i = 0; i < 18; i++) {
    const dark = ((word >>> i) & 1) === 1, far = grid.size - 11 + i % 3, near = Math.floor(i / 3);
    put(grid, far, near, dark);
    put(grid, near, far, dark);
  }
}

function frame(version: number): Grid {
  const size = version * 4 + 17, blank = () => Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const grid = { size, dark: blank(), fixed: blank() };
  for (let i = 0; i < size; i++) {
    put(grid, 6, i, i % 2 === 0);
    put(grid, i, 6, i % 2 === 0);
  }
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) square(grid, x, y, 4, [2, 4]);
  const marks = alignments(version, size), last = marks.length - 1;
  marks.forEach((x, i) => marks.forEach((y, j) => {
    if (!((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0))) square(grid, x, y, 2, [1]);
  }));
  format(grid, 0);
  versionMark(grid, version);
  return grid;
}

function zigzag(size: number) {
  const columns = Array.from({ length: (size - 1) / 2 }, (_, i) => size - 1 - i * 2).map(right => (right <= 6 ? right - 1 : right));
  return columns.flatMap(right => Array.from({ length: size }, (_, step) => (((right + 1) & 2) === 0 ? size - 1 - step : step))
    .flatMap(y => [[right, y], [right - 1, y]] as const));
}

function fill({ size, dark, fixed }: Grid, words: readonly number[]) {
  zigzag(size).filter(([x, y]) => !lit(fixed, x, y)).slice(0, words.length * 8).forEach(([x, y], at) => {
    set(dark, x, y, ((num(words, at >>> 3) >>> (7 - (at & 7))) & 1) === 1);
  });
}

type Mask = (x: number, y: number) => boolean;

const MASKS: Mask[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0,
];

function masked(grid: Grid, mask: number, flips: Mask): Modules {
  format(grid, mask);
  return grid.dark.map((row, y) => row.map((dark, x) => (!lit(grid.fixed, x, y) && flips(x, y) ? !dark : dark)));
}

function penalty(modules: Modules) {
  const size = modules.length;
  const lines = [...modules, ...modules.map((_, x) => modules.map(row => row[x] ?? false))].map(line => line.map(Number).join(''));
  const runs = lines.flatMap(line => line.match(/0{5,}|1{5,}/g) ?? []).reduce((sum, run) => sum + run.length - 2, 0);
  const finders = lines.reduce((sum, line) => sum + (`0000${line}0000`.match(/(?=00001011101|10111010000)/g)?.length ?? 0), 0);
  let blocks = 0, dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const here = lit(modules, x, y);
    dark += Number(here);
    if (x + 1 < size && y + 1 < size && here === lit(modules, x + 1, y) && here === lit(modules, x, y + 1) && here === lit(modules, x + 1, y + 1)) blocks++;
  }
  const balance = Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1;
  return runs + blocks * 3 + finders * 40 + balance * 10;
}

export function qrModules(text: string, forced?: number): Modules | undefined {
  const bytes = new TextEncoder().encode(text);
  const version = ECC_PER_BLOCK.map((_, i) => i + 1).find(v => 4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= dataWords(v) * 8);
  if (!version) return undefined;
  const grid = frame(version);
  fill(grid, interleaved(codewords(bytes, version), version));
  const all = MASKS.map((flips, mask) => () => masked(grid, mask, flips));
  if (forced !== undefined) return all[forced]?.();
  return all.map(draw => draw()).map(modules => ({ modules, cost: penalty(modules) })).reduce((best, next) => (next.cost < best.cost ? next : best)).modules;
}
