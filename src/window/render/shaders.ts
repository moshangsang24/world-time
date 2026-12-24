// 坐标约定：帧缓冲里 y 向上；水珠、擦痕、光斑的输入是 y 向下，在顶点着色器里翻过来。
// 从图片上传的贴图是 y 向下的，取样时翻。

export const SCREEN = `
in vec2 corner;
out vec2 uv;
void main() {
  uv = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const NOISE = `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;

/** 窗外：两张街景之间过渡，叠上车和人，再下雨下雪、打闪 */
export const OUTSIDE = `
in vec2 uv;
out vec4 color;
uniform sampler2D streetFrom, streetTo, props;
uniform float blend, time, rain, snow, flash, aspect, daylight;
${NOISE}
float streaks(vec2 p, float size, float t) {
  p.x += p.y * 0.07;
  p *= vec2(70.0, 2.6) * size;
  float column = floor(p.x);
  p.y += t * (5.5 + 2.0 * hash(vec2(column, 3.1))) + hash(vec2(column, 7.7)) * 20.0;
  vec2 cell = vec2(column, floor(p.y));
  vec2 f = fract(p);
  float here = step(hash(cell), 0.55 * rain);
  float x = abs(f.x - 0.3 - 0.4 * hash(cell + 5.0));
  return here * smoothstep(0.09, 0.0, x) * smoothstep(0.0, 0.5, f.y) * smoothstep(1.0, 0.7, f.y);
}
float flakes(vec2 p, float size, float t, float layer) {
  p.x += 0.10 * sin(t * 0.5 + p.y * 3.0 + layer * 2.0) / size;
  p *= size;
  p.y += t * (0.45 + 0.1 * layer);
  p.x += layer * 7.3;
  vec2 cell = floor(p), f = fract(p) - 0.5;
  float r = hash(cell + layer * 13.0);
  if (r > 0.25 + 0.75 * snow) return 0.0;
  vec2 offset = (vec2(hash(cell + 1.7), hash(cell + 9.2)) - 0.5) * 0.66;
  offset.x += 0.08 * sin(t * (0.8 + r) + r * 40.0);
  float radius = 0.05 + 0.08 * hash(cell + 4.4);
  return smoothstep(radius, radius * 0.25, length(f - offset));
}
void main() {
  vec2 at = vec2(uv.x, 1.0 - uv.y);
  vec3 c = mix(texture(streetFrom, at).rgb, texture(streetTo, at).rgb, blend);
  vec4 moving = texture(props, at);
  c = c * (1.0 - moving.a) + moving.rgb;

  // 闪电：天上最亮，街面跟着泛白
  c += flash * vec3(0.62, 0.68, 0.95) * (0.18 + 0.7 * smoothstep(0.45, 1.0, uv.y)) * (0.35 + c);

  vec2 p = vec2(uv.x * aspect, uv.y);
  if (rain > 0.01) {
    float s = streaks(p, 0.6, time) * 0.9 + streaks(p + 3.1, 1.0, time) * 0.7
      + streaks(p + 8.7, 1.7, time) * 0.5;
    c += s * mix(vec3(0.16, 0.18, 0.24), vec3(0.11), daylight) * (0.6 + 1.4 * dot(c, vec3(0.33)));
  }
  if (snow > 0.01) {
    float s = 0.0;
    for (int i = 0; i < 5; i++) {
      float layer = float(i);
      s += flakes(p, 7.0 + layer * 7.0, time * 0.35 * (1.0 + 0.4 * layer), layer) * (0.72 - 0.08 * layer);
    }
    c = mix(c, mix(vec3(0.80, 0.85, 0.98), vec3(1.0), daylight), min(s, 0.9) * smoothstep(0.0, 0.12, snow));
  }
  color = vec4(c, 1.0);
}`;

/** 逐级缩小再放大的模糊（dual Kawase），比大半径高斯便宜得多 */
export const BLUR_DOWN = `
in vec2 uv;
out vec4 color;
uniform sampler2D source;
uniform vec2 texel;
void main() {
  color = (texture(source, uv) * 4.0
    + texture(source, uv + texel * vec2(-1, -1)) + texture(source, uv + texel * vec2(1, -1))
    + texture(source, uv + texel * vec2(-1, 1)) + texture(source, uv + texel * vec2(1, 1))) / 8.0;
}`;
export const BLUR_UP = `
in vec2 uv;
out vec4 color;
uniform sampler2D source;
uniform vec2 texel;
void main() {
  color = (texture(source, uv + texel * vec2(-2, 0)) + texture(source, uv + texel * vec2(2, 0))
    + texture(source, uv + texel * vec2(0, -2)) + texture(source, uv + texel * vec2(0, 2))
    + (texture(source, uv + texel * vec2(-1, -1)) + texture(source, uv + texel * vec2(1, -1))
    + texture(source, uv + texel * vec2(-1, 1)) + texture(source, uv + texel * vec2(1, 1))) * 2.0) / 12.0;
}`;

/** 虚化的灯：a = 位置、半径、亮度，b = 颜色。位置和半径按画面归一化 */
export const DISC_VERTEX = `
in vec2 corner;
in vec4 a, b;
uniform float aspect, spread;
out vec2 at;
out vec4 tint;
void main() {
  float radius = clamp(a.z * spread, 0.0045, 0.03);
  at = corner;
  tint = vec4(b.rgb, a.w);
  vec2 center = a.xy + corner * vec2(radius, radius * aspect);
  gl_Position = vec4(center.x * 2.0 - 1.0, 1.0 - center.y * 2.0, 0.0, 1.0);
}`;
export const DISC = `
in vec2 at;
in vec4 tint;
out vec4 color;
void main() {
  float r = length(at);
  float power = tint.a * 0.5 * mix(0.75, 1.0, smoothstep(0.0, 0.85, r)) * smoothstep(1.0, 0.86, r);
  color = vec4(tint.rgb * power, power);
}`;

/** 水珠：a = 中心和半径（像素），b = 形状起伏、相位。写入的是珠面上的位置 */
export const DROP_VERTEX = `
in vec2 corner;
in vec4 a, b;
uniform vec2 size;
out vec2 at;
out vec2 shape;
void main() {
  at = corner * 1.15;
  shape = b.xy;
  vec2 p = (a.xy + corner * a.zw * 1.15) / size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  at.y = -at.y;
}`;
export const DROP = `
in vec2 at;
in vec2 shape;
out vec4 color;
void main() {
  vec2 p = at;
  float w = shape.x, phase = shape.y, angle = atan(p.y, p.x);
  p *= 1.0 + w * (0.045 * sin(angle * 2.0 + phase) + 0.045 * sin(angle * 3.0 + phase * 2.7));
  // 重力：下面胖，上面尖
  p.x *= 1.0 + w * 0.30 * p.y;
  float edge = smoothstep(1.0, 0.90, length(p));
  color = vec4(p * 0.5 + 0.5, step(0.3, w), 1.0) * edge;
}`;

/** 一段粗线：a = 起点终点（像素），b = 半径、写入的两个值、边缘多软 */
export const LINE_VERTEX = `
in vec2 corner;
in vec4 a, b;
uniform vec2 size;
out vec2 at;
flat out vec4 ends;
flat out vec4 style;
void main() {
  vec2 low = min(a.xy, a.zw) - b.x - 1.0, high = max(a.xy, a.zw) + b.x + 1.0;
  at = mix(low, high, corner * 0.5 + 0.5);
  ends = a;
  style = b;
  vec2 p = at / size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;
export const LINE = `
in vec2 at;
flat in vec4 ends;
flat in vec4 style;
out vec4 color;
void main() {
  vec2 d = ends.zw - ends.xy;
  float t = clamp(dot(at - ends.xy, d) / max(dot(d, d), 1e-4), 0.0, 1.0);
  float near = 1.0 - length(at - ends.xy - d * t) / style.x;
  float cover = smoothstep(0.0, style.w, near);
  color = vec4(style.y * cover, style.z * cover, 0.0, cover);
}`;

/** 擦过的地方慢慢重新起雾。r 是擦痕，g 是手指留下的油印，消得慢得多 */
export const REFOG = `
in vec2 uv;
out vec4 color;
uniform sampler2D source;
uniform vec2 texel, loss;
void main() {
  vec4 c = texture(source, uv);
  float around = (texture(source, uv + vec2(texel.x, 0)).r + texture(source, uv - vec2(texel.x, 0)).r
    + texture(source, uv + vec2(0, texel.y)).r + texture(source, uv - vec2(0, texel.y)).r) * 0.25;
  // 雾从边缘往里长：旁边有雾的地方先糊
  float r = min(c.r, mix(c.r, around, 0.02)) - loss.x * (0.8 + 0.6 * (1.0 - around));
  color = vec4(max(r, 0.0), max(c.g - loss.y, 0.0), 0.0, 1.0);
}`;

/** 玻璃：雾、冰花、水珠，按先后叠在窗外的景上 */
export const GLASS = `
in vec2 uv;
out vec4 color;
uniform sampler2D sharp, soft, misty, beads, drops, wiped, ice, iceSoft;
uniform vec2 size;
uniform float aspect, scale, fogEdge, fogCenter, frost, daylight, sill;
${NOISE}
void main() {
  vec2 px = uv * size / scale;
  vec2 trace = texture(wiped, uv).rg;
  float grain = noise(px / 1.6) * 0.6 + noise(px / 3.6) * 0.4 - 0.5;

  // 边角的雾比中间重
  float outward = length((uv - vec2(0.52, 0.58)) * vec2(aspect, 1.0)) / (0.62 * max(aspect, 0.8));
  float fog = mix(fogCenter, fogEdge, smoothstep(0.1, 1.0, outward));
  fog *= (1.0 - trace.r) * (1.0 - 0.26 * trace.g) * (1.0 + 0.14 * grain);

  vec3 blurry = texture(soft, uv).rgb, haze = texture(misty, uv).rgb;
  vec3 clear = mix(texture(sharp, uv).rgb, blurry, 0.36 * (1.0 - 0.6 * trace.r));
  clear += haze * haze * 0.22 * (1.0 - daylight);
  vec3 lit = mix(vec3(0.105, 0.115, 0.145), vec3(0.17, 0.18, 0.19), daylight);
  vec3 mist = mix(haze * 0.82 + lit, blurry, 0.16) * (1.0 + 0.12 * grain);
  vec3 c = mix(clear, mist, smoothstep(0.0, 1.0, fog));

  // 窗台外面的积雪，贴着玻璃，所以是清楚的
  if (sill > 0.01) {
    float height = sill * (0.030 + 0.012 * sin(uv.x * aspect * 5.0 + 1.0) + 0.007 * sin(uv.x * aspect * 16.0));
    float inside = smoothstep(height + 0.0022, height, uv.y);
    vec3 bank = mix(vec3(0.36, 0.42, 0.62), vec3(0.72, 0.79, 0.93), clamp(uv.y / max(height, 0.001), 0.0, 1.0));
    c = mix(c, bank * mix(0.92, 1.12, daylight), inside);
  }

  if (frost > 0.003) {
    vec2 at = vec2(uv.x, 1.0 - uv.y), e = 1.1 / vec2(textureSize(ice, 0));
    vec2 here = texture(ice, at).rg;
    // g 存的是 1 减出生时刻：还没轮到的不显示
    float born = smoothstep(1.0 - frost - 0.03, 1.0 - frost + 0.05, here.g + 0.02);
    float a = here.r * born * (1.0 - trace.r);
    vec2 around = texture(iceSoft, at).rg;
    float veil = smoothstep(0.02, 0.42, around.r)
      * smoothstep(1.0 - frost, 1.25 - frost, around.g / (around.r + 0.03) * 0.8) * (1.0 - trace.r);
    vec2 slope = vec2(texture(ice, at + vec2(e.x, 0)).r - texture(ice, at - vec2(e.x, 0)).r,
                      texture(ice, at - vec2(0, e.y)).r - texture(ice, at + vec2(0, e.y)).r);
    c = mix(c, haze * 0.80 + vec3(0.10, 0.13, 0.20) * (1.0 + daylight), veil * 0.8);
    float shine = pow(max(dot(normalize(vec3(-slope * 2.6, 1.0)), normalize(vec3(-0.55, 0.6, 0.58))), 0.0), 22.0);
    vec3 crystal = texture(misty, uv - slope * 0.10).rgb * 0.85
      + vec3(0.30, 0.37, 0.50) * (0.35 + 0.65 * a) + vec3(1.0, 0.96, 0.92) * shine * 0.55;
    c = mix(c, crystal, smoothstep(0.06, 0.75, a) * 0.86);
  }

  vec4 big = texture(drops, uv);
  vec4 d = big + texture(beads, uv) * (1.0 - big.a);
  if (d.a > 0.01) {
    vec2 q = (d.rg / d.a - 0.5) * 2.0;
    float r = min(length(q), 1.0);
    // 水珠是凸透镜：里面的景上下左右都颠倒
    vec2 at = clamp(uv - q * vec2(0.20 / max(aspect, 0.8) * 1.6, 0.36) * (0.55 + 0.45 * r), 0.002, 0.998);
    vec3 k = texture(sharp, at).rgb * 1.12;
    // 太小的水珠画出暗边只会像黑点
    float large = d.b / d.a;
    k *= 1.0 - mix(0.22, 0.62, large) * pow(r, 4.0);
    k += vec3(0.75, 0.85, 1.0) * 0.10 * smoothstep(0.45, 1.0, -q.y) * smoothstep(1.0, 0.7, r);
    k += vec3(0.95, 0.97, 1.0) * 0.62 * smoothstep(0.30, 0.0, length(q - vec2(-0.38, 0.46)))
      * mix(0.3, 1.0, large);
    c = mix(c, k, smoothstep(0.25, 0.75, d.a) * mix(0.65, 1.0, large));
  }

  // 屋里暗，四角压一点；加一点颗粒，免得大片渐变出现色带
  c *= 1.0 - mix(0.42, 0.16, daylight) * smoothstep(0.55, 1.25, length((uv - 0.5) * vec2(1.6, 1.3)));
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  color = vec4(c, 1.0);
}`;
