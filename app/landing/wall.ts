import { Things } from './things.ts';
import { SKIES, type Rgb, type Sky, type SkyName } from './skies.ts';
import { FRAGMENT, VERTEX } from './wall-shader.ts';

type Spring = { now: number; speed: number };
const RISE_MS = 2200, SKY_MS = 900, FOLLOW = 0.12, DOT = 0.32;

function pull(s: Spring, to: number, seconds: number, response: number) {
  const w = (2 * Math.PI) / response;
  const away = s.now - to, drift = s.speed + w * away, fade = Math.exp(-w * seconds);
  s.now = to + (away + drift * seconds) * fade;
  s.speed = (s.speed - w * drift * seconds) * fade;
}

function program(gl: WebGL2RenderingContext) {
  const made = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made) ?? 'The wall did not compile');
  return made;
}

const blend = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ease = (k: number) => 1 - (1 - k) ** 3;

const spotOf = (sky: Sky) => (innerHeight > innerWidth && sky.tall) || sky.at;

export class Wall {
  private readonly gl: WebGL2RenderingContext;
  private readonly made: WebGLProgram;
  private readonly things = new Things();
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private from: Pick<Sky, 'lit' | 'wall' | 'shade'> = SKIES.morning;
  private to: Sky = SKIES.morning;
  private changed = 0;
  private born = 0;
  private then = 0;
  private frame = 0;
  private pointer: { x: number; y: number } | undefined;
  private readonly x: Spring = { now: 1.05, speed: 0 };
  private readonly y: Spring = { now: 1.1, speed: 0 };
  private readonly z: Spring = { now: 60, speed: 0 };
  private readonly sun: Spring = { now: 1, speed: 0 };
  private dirty = true;

  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('No WebGL 2 here');
    this.gl = gl;
    this.made = program(gl);
    gl.useProgram(this.made);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(this.made, 'at');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
    if (this.still) this.land();
  }

  private land() {
    const { x, y, z } = spotOf(this.to);
    this.x.now = x; this.y.now = y; this.z.now = z;
  }

  sky(name: SkyName) {
    if (this.to === SKIES[name]) return;
    this.from = this.colors(performance.now());
    this.to = SKIES[name];
    this.changed = performance.now();
    this.dirty = true;
    if (this.still) this.land();
  }

  point(at: { x: number; y: number } | undefined) { if (!this.still) this.pointer = at; }
  look() { this.things.find(); this.dirty = true; }

  fit() {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    this.things.fit(width, height);
    this.canvas.width = this.things.canvas.width;
    this.canvas.height = this.things.canvas.height;
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.look();
  }

  private colors(now: number) {
    const k = this.still || !this.changed ? 1 : ease(Math.min(1, (now - this.changed) / SKY_MS));
    return { lit: blend(this.from.lit, this.to.lit, k), wall: blend(this.from.wall, this.to.wall, k), shade: blend(this.from.shade, this.to.shade, k) };
  }

  private move(now: number, seconds: number) {
    const rising = now - this.born < RISE_MS, at = spotOf(this.to);
    const wide = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    const sweep = wide ? Math.sin(scrollY / innerHeight * 1.6) * 0.1 : 0;
    const rest = { x: at.x + sweep, y: at.y }, pointer = rising ? undefined : this.pointer, aim = pointer ?? rest;
    const response = rising ? 1.9 : pointer ? FOLLOW : 1.6;
    pull(this.x, aim.x, seconds, response);
    pull(this.y, aim.y, seconds, response);
    pull(this.z, at.z, seconds, rising ? 2.2 : 1.1);
    pull(this.sun, pointer ? DOT : 1, seconds, pointer ? 0.3 : 1.1);
    return Math.abs(this.x.speed) + Math.abs(this.y.speed) + Math.abs(this.z.speed) / 200 + Math.abs(this.sun.speed) > 0.0008;
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    this.born ||= now;
    const seconds = Math.min(0.032, (now - (this.then || now)) / 1000);
    this.then = now;
    const moved = !this.still && this.move(now, seconds), fresh = this.things.draw();
    if (!moved && !fresh && !this.dirty && now - this.changed > SKY_MS + 50) return;
    this.dirty = false;
    this.paint(now, fresh);
  };

  private paint(now: number, fresh: boolean) {
    const { gl, made } = this, { lit, wall, shade } = this.colors(now), { width, height } = this.canvas;
    if (fresh) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.things.canvas);
    const at = (name: string) => gl.getUniformLocation(made, name);
    gl.uniform2f(at('size'), width, height);
    gl.uniform3f(at('light'), this.x.now * width, this.y.now * height, this.z.now);
    gl.uniform1f(at('sun'), this.sun.now);
    gl.uniform3f(at('lit'), ...lit);
    gl.uniform3f(at('wall'), ...wall);
    gl.uniform3f(at('shade'), ...shade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  start() { this.fit(); this.frame = requestAnimationFrame(this.tick); }
  stop() { cancelAnimationFrame(this.frame); }
}
