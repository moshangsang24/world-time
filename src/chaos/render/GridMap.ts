import { createProgram } from './gl';

/** 地图看到的范围：中心和半边长，单位由实验决定；纵轴向上 */
export interface MapView {
  x: number;
  y: number;
  half: number;
}

export interface MapProgram {
  /** 每一步的时间；整个计算走 steps 步 */
  dt: number;
  steps: number;
  /** GLSL：vec4 startAt(vec2 place)，由地图位置得到初始状态 */
  start: string;
  /**
   * GLSL：vec4 derivative(vec4 s) 和 float outcome(vec4 s)。
   * outcome 返回 0 表示还没有结局，正数是结局编号；出结局的像素不再计算。
   */
  physics: string;
  /** GLSL：vec3 paint(float result, float time)，time 为 0–1 */
  paint: string;
}

const VERTEX = `
  void main() {
    vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 4.0 - 1.0;
    gl_Position = vec4(corner, 0.0, 1.0);
  }
`;

const MAX_BATCH = 48;
/** 一帧超过这么多毫秒就少算几步 */
const SLOW_FRAME = 24;

/**
 * 混沌地图：每个像素是一个不同的起点，在显卡里一起往前算。
 * 分摊到很多帧里，边算边显示，并按帧率自动调整每帧的计算量。
 */
export class GridMap {
  private readonly gl: WebGL2RenderingContext;
  private readonly startProgram: WebGLProgram;
  private readonly stepProgram: WebGLProgram;
  private readonly paintProgram: WebGLProgram;
  private readonly targets: Array<{
    framebuffer: WebGLFramebuffer;
    state: WebGLTexture;
    info: WebGLTexture;
  }>;
  private front = 0;
  private done = 0;
  private batch = 6;
  private lastTick = 0;
  private uniforms: Record<string, number[]> = {};

  /** 显卡不支持浮点渲染时抛错，由调用方隐藏地图 */
  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly program: MapProgram,
    private readonly size: number
  ) {
    canvas.width = size;
    canvas.height = size;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) {
      throw new Error('显卡不支持浮点渲染');
    }
    this.gl = gl;
    const { start, physics, paint, dt } = program;
    this.startProgram = createProgram(
      gl,
      VERTEX,
      `uniform vec3 view;
       layout(location = 0) out vec4 outState;
       layout(location = 1) out vec4 outInfo;
       ${start}
       void main() {
         vec2 place = view.xy + (gl_FragCoord.xy / ${size.toFixed(1)} * 2.0 - 1.0) * view.z;
         outState = startAt(place);
         outInfo = vec4(0.0);
       }`
    );
    this.stepProgram = createProgram(
      gl,
      VERTEX,
      `uniform highp sampler2D stateMap;
       uniform highp sampler2D infoMap;
       uniform int count;
       layout(location = 0) out vec4 outState;
       layout(location = 1) out vec4 outInfo; // 结局、时刻
       ${physics}
       void main() {
         ivec2 cell = ivec2(gl_FragCoord.xy);
         vec4 s = texelFetch(stateMap, cell, 0);
         vec4 info = texelFetch(infoMap, cell, 0);
         const float dt = ${dt.toFixed(5)};
         for (int i = 0; i < ${MAX_BATCH}; i++) {
           if (i >= count || info.x > 0.0) break;
           vec4 a = derivative(s);
           vec4 b = derivative(s + a * dt * 0.5);
           vec4 c = derivative(s + b * dt * 0.5);
           vec4 d = derivative(s + c * dt);
           s += (a + 2.0 * (b + c) + d) * dt / 6.0;
           info.x = outcome(s);
           info.y += 1.0;
         }
         outState = s;
         outInfo = info;
       }`
    );
    this.paintProgram = createProgram(
      gl,
      VERTEX,
      `uniform highp sampler2D infoMap;
       uniform float progress;
       out vec4 color;
       ${paint}
       void main() {
         vec4 info = texelFetch(infoMap, ivec2(gl_FragCoord.xy), 0);
         color = vec4(paint(info.x, info.y / ${program.steps.toFixed(1)}), 1.0);
       }`
    );
    gl.bindVertexArray(gl.createVertexArray());
    this.targets = [0, 1].map(() => this.createTarget());
  }

  /** 从头算起。uniforms 是实验自己的参数，例如磁铁位置 */
  restart(view: MapView, uniforms: Record<string, number[]> = {}) {
    const { gl } = this;
    this.uniforms = uniforms;
    this.done = 0;
    this.front = 0;
    gl.viewport(0, 0, this.size, this.size);
    gl.useProgram(this.startProgram);
    gl.uniform3f(
      gl.getUniformLocation(this.startProgram, 'view'),
      view.x,
      view.y,
      view.half
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[0].framebuffer);
    this.applyUniforms(this.startProgram);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  get finished(): boolean {
    return this.done >= this.program.steps;
  }

  /** 每帧调用一次；算完后什么也不做 */
  tick(now: number) {
    if (this.finished) return;
    const { gl } = this;
    const elapsed = now - this.lastTick;
    this.lastTick = now;
    if (elapsed < 1000) {
      this.batch =
        elapsed > SLOW_FRAME
          ? Math.max(1, this.batch * 0.75)
          : Math.min(MAX_BATCH, this.batch * 1.15);
    }
    const count = Math.min(
      Math.round(this.batch),
      this.program.steps - this.done
    );

    const source = this.targets[this.front];
    const target = this.targets[1 - this.front];
    gl.viewport(0, 0, this.size, this.size);
    gl.useProgram(this.stepProgram);
    this.bindTexture(this.stepProgram, 'stateMap', source.state, 0);
    this.bindTexture(this.stepProgram, 'infoMap', source.info, 1);
    gl.uniform1i(gl.getUniformLocation(this.stepProgram, 'count'), count);
    this.applyUniforms(this.stepProgram);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.front = 1 - this.front;
    this.done += count;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.paintProgram);
    this.bindTexture(this.paintProgram, 'infoMap', target.info, 0);
    this.applyUniforms(this.paintProgram);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private applyUniforms(program: WebGLProgram) {
    const { gl } = this;
    for (const [name, values] of Object.entries(this.uniforms)) {
      const location = gl.getUniformLocation(program, name);
      if (location) gl.uniform2fv(location, values);
    }
  }

  private bindTexture(
    program: WebGLProgram,
    name: string,
    texture: WebGLTexture,
    unit: number
  ) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  }

  private createTarget() {
    const { gl, size } = this;
    const texture = () => {
      const created = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, created);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return created;
    };
    const state = texture();
    const info = texture();
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      state,
      0
    );
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT1,
      gl.TEXTURE_2D,
      info,
      0
    );
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('显卡不支持浮点渲染');
    }
    return { framebuffer, state, info };
  }
}
