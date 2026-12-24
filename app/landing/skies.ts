export type Rgb = readonly [number, number, number];
export type Sky = { lit: Rgb; wall: Rgb; shade: Rgb; ink: string; theme: 'light' | 'dark'; at: { x: number; y: number; z: number }; tall?: { x: number; y: number; z: number } };

const rgb = (hex: string): Rgb => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;

export const SKIES = {
  morning: { lit: rgb('8a6433'), wall: rgb('24373a'), shade: rgb('111d20'), ink: '#f6f1e6', theme: 'dark', at: { x: 0.86, y: 0.3, z: 135 }, tall: { x: 0.95, y: 0.54, z: 135 } },
  noon: { lit: rgb('c3cbb4'), wall: rgb('9fb0a6'), shade: rgb('76897f'), ink: '#0f1a16', theme: 'light', at: { x: 0.5, y: 0.02, z: 230 } },
  gold: { lit: rgb('d3a777'), wall: rgb('b98a63'), shade: rgb('a67a56'), ink: '#1c0e05', theme: 'light', at: { x: 0.12, y: 0.3, z: 120 } },
  dusk: { lit: rgb('8c5152'), wall: rgb('5d2f3d'), shade: rgb('351925'), ink: '#fbeeee', theme: 'dark', at: { x: 0.5, y: 1, z: 95 } },
  night: { lit: rgb('3f5aa8'), wall: rgb('1a2759'), shade: rgb('0a102e'), ink: '#eef2ff', theme: 'dark', at: { x: 0.8, y: 0.16, z: 150 } },
  dawn: { lit: rgb('cbbfa4'), wall: rgb('98afc0'), shade: rgb('7189a0'), ink: '#0c1826', theme: 'light', at: { x: 0.8, y: 0.3, z: 110 } },
} as const satisfies Record<string, Sky>;

export type SkyName = keyof typeof SKIES;
export const isSky = (name: string | undefined): name is SkyName => name !== undefined && name in SKIES;
