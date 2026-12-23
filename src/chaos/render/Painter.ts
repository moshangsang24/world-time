import { createProgram } from './gl';

export type Rgb = readonly [number, number, number];

/** 会自己变长的浮点缓冲 */
class Batch {
  data = new Float32Array(4096);
  length = 0;

  constructor(readonly stride: number) {}

  /** 预留一个实例的位置，返回起始下标 */
  next(): number {
    const start = this.length;
    this.length += this.stride;
    if (this.length > this.data.length) {
      const larger = new Float32Array(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
    }
    return start;
  }
}

const TO_CLIP = `
  uniform vec2 size;
  vec4 toClip(vec2 p) {
    return vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
  }
`;

const LINE_VERTEX = `
  ${TO_CLIP}
  layout(location = 0) in vec4 ends;
  layout(location = 1) in vec4 colorWidth;
  layout(location = 2) in vec2 alphas;
  uniform float pixel;
  out vec4 vColor;
  out float vSide;
  out float vHalf;
  void main() {
    float along = float(gl_VertexID & 1);
    float side = float(gl_VertexID >> 1) * 2.0 - 1.0;
    vec2 direction = ends.zw - ends.xy;
    float len = length(direction);
    direction = len > 0.0 ? direction / len : vec2(1.0, 0.0);
    // 比一个物理像素还细时保持一像素宽，改为变淡
    float halfWidth = max(colorWidth.w, pixel) * 0.5;
    float faint = min(1.0, colorWidth.w / pixel);
    vHalf = halfWidth;
    vSide = side * (halfWidth + pixel);
    vec2 p = mix(ends.xy, ends.zw, along) + vec2(-direction.y, direction.x) * vSide;
    vColor = vec4(colorWidth.rgb, mix(alphas.x, alphas.y, along) * faint);
    gl_Position = toClip(p);
  }
`;
const LINE_FRAGMENT = `
  in vec4 vColor;
  in float vSide;
  in float vHalf;
  uniform float pixel;
  out vec4 color;
  void main() {
    float alpha = vColor.a * clamp((vHalf - abs(vSide)) / pixel + 0.5, 0.0, 1.0);
    // 输出的 alpha 为 0，就是把光加上去
    color = vec4(vColor.rgb * alpha, 0.0);
  }
`;

const DISC_VERTEX = `
  ${TO_CLIP}
  layout(location = 0) in vec4 place; // x, y, 半径, 类型
  layout(location = 1) in vec4 tint;
  uniform float pixel;
  out vec2 vOffset;
  out vec4 vTint;
  flat out float vRadius;
  flat out float vKind;
  void main() {
    vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
    vRadius = place.z;
    vKind = place.w;
    vTint = tint;
    vOffset = corner * (place.z + pixel);
    gl_Position = toClip(place.xy + vOffset);
  }
`;
const DISC_FRAGMENT = `
  in vec2 vOffset;
  in vec4 vTint;
  flat in float vRadius;
  flat in float vKind;
  uniform float pixel;
  out vec4 color;
  void main() {
    float distance = length(vOffset);
    if (vKind == 1.0) { // 光晕
      float fade = max(0.0, 1.0 - distance / vRadius);
      float alpha = vTint.a * fade * fade * fade;
      color = vec4(vTint.rgb * alpha, 0.0);
      return;
    }
    float alpha = vTint.a * clamp((vRadius - distance) / pixel + 0.5, 0.0, 1.0);
    // 2 是盖住底下的实心圆，0 是发光的点
    color = vec4(vTint.rgb * alpha, vKind == 2.0 ? alpha : 0.0);
  }
`;

/** 把一帧里的线段和圆点攒起来，一次画完；坐标是 CSS 像素。光叠在光上会更亮 */
export class Painter {
  private readonly gl: WebGL2RenderingContext;
  private readonly lineProgram: WebGLProgram;
  private readonly discProgram: WebGLProgram;
  private readonly lineArray: WebGLVertexArrayObject;
  private readonly discArray: WebGLVertexArrayObject;
  private readonly lineBuffer: WebGLBuffer;
  private readonly discBuffer: WebGLBuffer;
  private readonly lines = new Batch(10);
  private readonly discs = new Batch(8);
  private width = 1;
  private height = 1;
  private ratio = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
    });
    if (!gl) throw new Error('不支持 WebGL2');
    this.gl = gl;
    this.lineProgram = createProgram(gl, LINE_VERTEX, LINE_FRAGMENT);
    this.discProgram = createProgram(gl, DISC_VERTEX, DISC_FRAGMENT);
    [this.lineArray, this.lineBuffer] = this.createArray([4, 4, 2]);
    [this.discArray, this.discBuffer] = this.createArray([4, 4]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize(width: number, height: number, ratio: number) {
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
  }

  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    [r, g, b]: Rgb,
    startAlpha: number,
    endAlpha = startAlpha
  ) {
    const at = this.lines.next();
    const { data } = this.lines;
    data[at] = x0;
    data[at + 1] = y0;
    data[at + 2] = x1;
    data[at + 3] = y1;
    data[at + 4] = r;
    data[at + 5] = g;
    data[at + 6] = b;
    data[at + 7] = width;
    data[at + 8] = startAlpha;
    data[at + 9] = endAlpha;
  }

  /** light：发光的点；glow：柔和光晕；solid：盖住底下的实心圆 */
  disc(
    x: number,
    y: number,
    radius: number,
    [r, g, b]: Rgb,
    alpha: number,
    kind: 'light' | 'glow' | 'solid' = 'light'
  ) {
    const at = this.discs.next();
    const { data } = this.discs;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = radius;
    data[at + 3] = kind === 'glow' ? 1 : kind === 'solid' ? 2 : 0;
    data[at + 4] = r;
    data[at + 5] = g;
    data[at + 6] = b;
    data[at + 7] = alpha;
  }

  /** 先画线，再画点 */
  flush() {
    const { gl } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawBatch(this.lineProgram, this.lineArray, this.lineBuffer, this.lines);
    this.drawBatch(this.discProgram, this.discArray, this.discBuffer, this.discs);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private drawBatch(
    program: WebGLProgram,
    array: WebGLVertexArrayObject,
    buffer: WebGLBuffer,
    batch: Batch
  ) {
    if (batch.length === 0) return;
    const { gl } = this;
    gl.useProgram(program);
    gl.uniform2f(
      gl.getUniformLocation(program, 'size'),
      this.width,
      this.height
    );
    gl.uniform1f(gl.getUniformLocation(program, 'pixel'), 1 / this.ratio);
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      batch.data.subarray(0, batch.length),
      gl.STREAM_DRAW
    );
    gl.drawArraysInstanced(
      gl.TRIANGLE_STRIP,
      0,
      4,
      batch.length / batch.stride
    );
    batch.length = 0;
  }

  private createArray(
    sizes: number[]
  ): [WebGLVertexArrayObject, WebGLBuffer] {
    const { gl } = this;
    const array = gl.createVertexArray()!;
    const buffer = gl.createBuffer()!;
    const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = 0;
    sizes.forEach((size, location) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(location, 1);
      offset += size * 4;
    });
    return [array, buffer];
  }
}
