const svg = (width: number, height: number, body: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`)}`;

const bars = [62, 58, 66, 61, 64, 22, 18, 25, 60, 63, 65, 59].map((v, i) => `<rect x="${120 + i * 92}" y="${700 - v * 8}" width="56" height="${v * 8}" rx="6" fill="${v < 30 ? '#dc4200' : '#586271'}"/>`).join('');
const chart = `<rect width="1280" height="800" fill="#f1f3f6"/><text x="120" y="110" font-family="sans-serif" font-size="40" fill="#1c222a">Calls answered per 10 minutes, Tuesday</text>${bars}<line x1="100" y1="700" x2="1240" y2="700" stroke="#a7b0bd" stroke-width="2"/>`;

const rows = Array.from({ length: 70 }, (_, i) => `<rect x="80" y="${260 + i * 80}" width="${720 + (i * 137) % 300}" height="28" rx="6" fill="${i % 9 === 4 ? '#dc4200' : '#cfd5dd'}"/>`).join('');
const page = `<rect width="1200" height="6000" fill="#ffffff"/><rect width="1200" height="160" fill="#1c222a"/><text x="80" y="100" font-family="sans-serif" font-size="48" fill="#ffffff">status.example.org</text>${rows}`;

const strip = `<rect width="4000" height="1000" fill="#202225"/>${Array.from({ length: 40 }, (_, i) => `<rect x="${60 + i * 98}" y="${200 + (i * 53) % 500}" width="70" height="${300 - (i * 53) % 200}" rx="8" fill="#a7b0bd"/>`).join('')}`;

export const chartShot = { name: 'tuesday-calls.png', src: svg(1280, 800, chart), width: 1280, height: 800, size: 212_000 };
export const tallShot = { name: 'status-page-full.png', src: svg(1200, 6000, page), width: 1200, height: 6000, size: 1_840_000 };
export const wideShot = { name: 'dialer-timeline-4000.png', src: svg(4000, 1000, strip), width: 4000, height: 1000, size: 960_000 };
export const reportPdf = { name: 'dialer-incident-report.pdf', href: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg==', size: 184_000, type: 'application/pdf' };

export function fakeFile(name: string, bytes: number, type: string): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
}
