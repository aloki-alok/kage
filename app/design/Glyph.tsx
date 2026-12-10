import { HANDSET, glyphRects, glyphSize, type GlyphName } from './glyphs.ts';

type GlyphProps = { name: GlyphName; cell?: number; label?: string };

export function Glyph({ name, cell = 2, label }: GlyphProps) {
  const { width, height } = glyphSize(name, cell);
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  if (name === 'call') {
    return (
      <svg width={width} height={height} viewBox="2.5 2.5 19 19" fill="currentColor" {...a11y}>
        <path d={HANDSET} />
      </svg>
    );
  }
  return (
    <svg width={width} height={height} fill="currentColor" shapeRendering="crispEdges" {...a11y} data-glyph={name}>
      {glyphRects(name, cell).map(({ x, y }) => <rect key={`${x}.${y}`} x={x} y={y} width={cell} height={cell} />)}
    </svg>
  );
}
