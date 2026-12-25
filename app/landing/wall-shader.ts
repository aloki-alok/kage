export const VERTEX = `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0.0, 1.0); }`;

export const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D things;
uniform vec2 size;
uniform vec3 light;
uniform float sun;
uniform vec3 lit;
uniform vec3 wall;
uniform vec3 shade;
out vec4 color;

const int REACH = 44;
const float LEVELS = 34.0;
const float TALLEST = 96.0;

float bayer(ivec2 p) {
  int x = p.x & 3, y = p.y & 3, m = x ^ y;
  return (float(((m & 1) << 3) | ((y & 1) << 2) | (m & 2) | ((y & 2) >> 1)) + 0.5) / 16.0;
}

float blocked(vec2 spot, vec3 from, float start) {
  float far = min(1.0, TALLEST / from.z);
  for (int i = 0; i < REACH; i++) {
    float t = far * pow((float(i) + start) / float(REACH), 1.35);
    vec2 thing = texture(things, mix(spot, from.xy, t) / size).rg * 255.0;
    float height = from.z * t;
    if (height < thing.r && height >= thing.g) return 1.0 - 0.6 * min(1.0, height / 70.0);
  }
  return 0.0;
}

void main() {
  vec2 spot = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  float grid = bayer(ivec2(gl_FragCoord.xy));
  float dark = 0.0;
  for (int i = 0; i < 8; i++) {
    float turn = float(i) * 0.7854 + 0.4;
    dark += blocked(spot, vec3(light.xy + vec2(cos(turn), sin(turn)) * (i % 2 == 0 ? 13.0 : 6.0), light.z), grid);
  }
  dark /= 8.0;
  float away = distance(spot, light.xy) / max(size.x, size.y);
  float glow = exp(-away * away * 7.0);
  float tone = floor(glow * LEVELS + grid) / LEVELS;
  float dim = floor(dark * 16.0 + grid) / 16.0;
  vec3 ground = mix(wall, lit, tone);
  vec3 under = mix(shade, wall, tone * 0.35);
  vec3 seen = mix(ground, under, dim * mix(0.6, 0.86, glow));
  float disc = step(distance(spot, light.xy), clamp(size.x * 0.026, 6.5, 12.5) * sun);
  color = vec4(mix(seen, mix(lit, vec3(1.0, 0.95, 0.86), 0.62), disc), 1.0);
}`;
