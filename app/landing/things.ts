const CELL = 3;

type Letters = { el: HTMLElement; text: string; font: string; size: number };

const heightOf = (el: HTMLElement) => Number(el.dataset.lift ?? el.dataset.cast ?? 0);

export class Things {
  readonly canvas = document.createElement('canvas');
  private readonly pen = this.canvas.getContext('2d', { willReadFrequently: false })!;
  private boxes: HTMLElement[] = [];
  private letters: Letters[] = [];
  private last = '';

  find() {
    this.boxes = [...document.querySelectorAll<HTMLElement>('[data-cast]:not([data-letters])')];
    this.letters = [...document.querySelectorAll<HTMLElement>('[data-letters]')].map(el => {
      const css = getComputedStyle(el);
      return { el, text: el.textContent ?? '', font: css.fontFamily, size: parseFloat(css.fontSize) };
    });
    this.last = '';
  }

  fit(width: number, height: number) {
    this.canvas.width = Math.ceil(width / CELL);
    this.canvas.height = Math.ceil(height / CELL);
    this.last = '';
  }

  draw(): boolean {
    const near = (r: DOMRect) => r.bottom > -200 && r.top < innerHeight + 200 && r.width > 0;
    const boxes = this.boxes.map(el => ({ r: el.getBoundingClientRect(), h: heightOf(el), round: Number(el.dataset.round ?? 16) })).filter(b => near(b.r));
    const letters = this.letters.map(l => ({ ...l, r: l.el.getBoundingClientRect(), h: heightOf(l.el) })).filter(l => near(l.r));
    const seen = [...boxes, ...letters].map(t => `${t.r.x.toFixed(1)},${t.r.y.toFixed(1)},${t.r.width | 0},${t.r.height | 0},${t.h.toFixed(1)}`).join(';');
    if (seen === this.last) return false;
    this.last = seen;
    const { pen, canvas } = this;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.fillStyle = '#000';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(1 / CELL, 0, 0, 1 / CELL, 0, 0);
    pen.textBaseline = 'alphabetic';
    for (const l of letters) {
      pen.fillStyle = this.ink(l.h, 0);
      pen.font = `${l.size}px ${l.font}`;
      const box = pen.measureText(l.text);
      const middle = l.r.top + l.r.height / 2;
      const base = middle + (box.fontBoundingBoxAscent - box.fontBoundingBoxDescent) / 2;
      pen.fillText(l.text, l.r.left, base);
      pen.strokeStyle = pen.fillStyle;
      pen.lineWidth = l.size * 0.045;
      pen.strokeText(l.text, l.r.left, base);
    }
    for (const b of boxes) {
      pen.fillStyle = this.ink(b.h, Math.max(0, b.h - 26));
      pen.beginPath();
      pen.roundRect(b.r.left, b.r.top, b.r.width, b.r.height, b.round);
      pen.fill();
    }
    return true;
  }

  private ink(top: number, under: number) {
    return `rgb(${Math.min(255, top)} ${Math.min(255, under)} 0)`;
  }
}
