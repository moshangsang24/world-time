import { BEAD_STRIDE, SWEEP_STRIDE, type Drop } from '../core/water';
import { LIGHT_STRIDE } from '../scene/street';
import {
  createProgram,
  createTarget,
  createTexture,
  deleteTarget,
  type Target,
} from './gl';
import * as shaders from './shaders';

/** 每个实例 8 个数：a、b 两个 vec4 */
const INSTANCE = 8;
/** 玻璃画布最多多少像素，超了就降分辨率 */
const MAX_PIXELS = 3_600_000;
const MAX_SCENE_WIDTH = 1280;
/** 擦痕隔这么久才淡一次：8 位贴图上每次至少减 1/255 */
const REFOG_INTERVAL = 0.3;
/** 手指印约 6 分钟才消完 */
const GREASE_EVERY = 5;

export interface FrameInput {
  time: number;
  dt: number;
  rain: number;
  snow: number;
  flash: number;
  daylight: number;
  fogEdge: number;
  fogCenter: number;
  frost: number;
  snowCover: number;
  /** 擦过的地方多少秒后重新被雾盖住 */
  refogSeconds: number;
  drops: readonly Drop[];
  changes: { newBeads: number[]; sweeps: number[]; tracks: number[] };
  /** 手指的笔画，格式同 sweeps */
  strokes: number[];
  /** 车灯 */
  movingLights: number[];
}

type ProgramName =
  | 'outside'
  | 'down'
  | 'up'
  | 'disc'
  | 'drop'
  | 'line'
  | 'refog'
  | 'glass';

interface Targets {
  outside: Target;
  /** 逐级减半 */
  down: Target[];
  up: Target[];
  soft: Target;
  misty: Target;
  beads: Target;
  drops: Target;
  wiped: [Target, Target];
}

export class Renderer {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Record<ProgramName, WebGLProgram>;
  private readonly uniforms = new Map<
    WebGLProgram,
    Map<string, WebGLUniformLocation | null>
  >();
  private readonly instances: WebGLBuffer;
  private readonly plain: WebGLVertexArrayObject;
  private readonly instanced: WebGLVertexArrayObject;
  private targets: Targets | null = null;

  private readonly streets: [WebGLTexture, WebGLTexture];
  private lights: Float32Array = new Float32Array(0);
  private previousLights: Float32Array = new Float32Array(0);
  private blend = 1;
  private blendSeconds = 1;
  private readonly props: WebGLTexture;
  private readonly ice: WebGLTexture;
  private iceSoft: Target | null = null;

  private width = 1;
  private height = 1;
  private scale = 1;
  private current: WebGLProgram | null = null;
  private refogTimer = 0;
  private refogCount = 0;
  private data = new Float32Array(4096 * INSTANCE);

  constructor(onLost: () => void) {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('不支持 WebGL2');
    this.gl = gl;
    this.canvas.className = 'absolute inset-0 h-full w-full block';
    this.canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      onLost();
    });

    const { SCREEN } = shaders;
    this.programs = {
      outside: createProgram(gl, SCREEN, shaders.OUTSIDE),
      down: createProgram(gl, SCREEN, shaders.BLUR_DOWN),
      up: createProgram(gl, SCREEN, shaders.BLUR_UP),
      disc: createProgram(gl, shaders.DISC_VERTEX, shaders.DISC),
      drop: createProgram(gl, shaders.DROP_VERTEX, shaders.DROP),
      line: createProgram(gl, shaders.LINE_VERTEX, shaders.LINE),
      refog: createProgram(gl, SCREEN, shaders.REFOG),
      glass: createProgram(gl, SCREEN, shaders.GLASS),
    };

    const corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    this.instances = gl.createBuffer()!;
    const createLayout = (withInstances: boolean) => {
      const layout = gl.createVertexArray()!;
      gl.bindVertexArray(layout);
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      if (withInstances) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
        for (const index of [1, 2]) {
          gl.enableVertexAttribArray(index);
          gl.vertexAttribPointer(
            index,
            4,
            gl.FLOAT,
            false,
            INSTANCE * 4,
            (index - 1) * 16
          );
          gl.vertexAttribDivisor(index, 1);
        }
      }
      return layout;
    };
    this.plain = createLayout(false);
    this.instanced = createLayout(true);

    this.streets = [createTexture(gl), createTexture(gl)];
    this.props = createTexture(gl);
    this.ice = createTexture(gl);
  }

  /** 街景和道具按这个尺寸画 */
  sceneSize(): { width: number; height: number } {
    const width = Math.min(MAX_SCENE_WIDTH, this.width * this.scale);
    return {
      width: Math.round(width),
      height: Math.round((width * this.height) / this.width),
    };
  }

  resize(width: number, height: number, pixelRatio: number) {
    const { gl } = this;
    // 只是换分辨率时，写过的字要留着
    const kept =
      width === this.width && height === this.height
        ? this.targets?.wiped
        : undefined;
    this.width = width;
    this.height = height;
    this.scale = Math.min(pixelRatio, Math.sqrt(MAX_PIXELS / (width * height)));
    const [w, h] = [width * this.scale, height * this.scale].map(Math.round);
    this.canvas.width = w;
    this.canvas.height = h;

    if (this.targets) {
      this.allTargets()
        .filter(target => !kept?.includes(target))
        .forEach(target => deleteTarget(gl, target));
    }
    const scene = this.sceneSize();
    const level = (power: number) =>
      createTarget(gl, scene.width / 2 ** power, scene.height / 2 ** power);
    const trace = Math.min(1, 900 / Math.max(width, height));
    this.targets = {
      outside: level(0),
      down: [1, 2, 3, 4, 5].map(level),
      up: [2, 3, 4].map(level),
      soft: level(1),
      misty: level(1),
      beads: createTarget(gl, w, h),
      drops: createTarget(gl, w, h),
      wiped: kept ?? [
        createTarget(gl, width * trace, height * trace),
        createTarget(gl, width * trace, height * trace),
      ],
    };
  }

  setStreet(image: HTMLCanvasElement | ImageBitmap, lights: Float32Array, seconds: number) {
    const { gl } = this;
    // 上一次还没过渡完就从新的一张接着来，差别不大时看不出跳变
    this.streets.reverse();
    gl.bindTexture(gl.TEXTURE_2D, this.streets[1]);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      image
    );
    this.previousLights = this.lights;
    this.lights = lights;
    this.blend = seconds > 0 ? 0 : 1;
    this.blendSeconds = Math.max(seconds, 0.01);
  }

  get blending(): boolean {
    return this.blend < 1;
  }

  setProps(canvas: HTMLCanvasElement) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.props);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      canvas
    );
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /** 冰花图：r 是厚度，g 是 1 减出生时刻 */
  setIce(canvas: HTMLCanvasElement) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.ice);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      canvas
    );
    if (this.iceSoft) deleteTarget(gl, this.iceSoft);
    const steps = [2, 4, 8, 16].map(factor =>
      createTarget(gl, canvas.width / factor, canvas.height / factor)
    );
    let source = this.ice;
    let size = { width: canvas.width, height: canvas.height };
    for (const step of steps) {
      this.blurPass('down', source, size, step);
      source = step.texture;
      size = step;
    }
    this.iceSoft = createTarget(gl, canvas.width / 8, canvas.height / 8);
    this.blurPass('up', source, size, this.iceSoft);
    steps.forEach(step => deleteTarget(gl, step));
  }

  /** 换了尺寸后把现有的小水珠重新画上 */
  resetBeads(beads: number[]) {
    if (!this.targets) return;
    this.begin(this.targets.beads, true);
    this.drawBeads(beads);
  }

  render(input: FrameInput) {
    if (!this.targets) return;
    this.blend = Math.min(1, this.blend + input.dt / this.blendSeconds);
    this.updateTraces(input);
    this.updateWater(input);
    this.drawOutside(input);
    this.blurOutside(input);
    this.drawGlass(input);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }

  // ---------- 各步 ----------

  private updateTraces({ dt, refogSeconds, changes, strokes }: FrameInput) {
    const { gl } = this;
    const targets = this.targets!;
    this.refogTimer += dt;
    if (this.refogTimer > REFOG_INTERVAL) {
      const [from, to] = targets.wiped;
      this.begin(to);
      this.use('refog', { source: from.texture });
      this.set('texel', 1 / from.width, 1 / from.height);
      // 油印消得慢，每次该减的不到 1/255 会被舍掉，所以隔几次才减一次
      this.set(
        'loss',
        Math.max(1 / 255, this.refogTimer / refogSeconds),
        ++this.refogCount % GREASE_EVERY === 0 ? 1 / 255 : 0
      );
      this.drawScreen();
      targets.wiped = [to, from];
      this.refogTimer = 0;
    }

    const count =
      this.packLines(changes.tracks, 1, 0, 0.35, 0) +
      this.packLines(strokes, 1, 1, 0.3, changes.tracks.length / SWEEP_STRIDE);
    if (count === 0) return;
    this.begin(targets.wiped[0]);
    this.use('line');
    this.set('size', this.width, this.height);
    // 取最大值：来回擦同一处不会越擦越怪
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.drawInstances(count);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }

  private updateWater({ changes, drops }: FrameInput) {
    const { gl } = this;
    const targets = this.targets!;
    const sweeps = this.packLines(changes.sweeps, 0, 0, 0.12, 0);
    if (sweeps > 0) {
      this.begin(targets.beads);
      this.use('line');
      this.set('size', this.width, this.height);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      this.drawInstances(sweeps);
      gl.disable(gl.BLEND);
    }
    if (changes.newBeads.length > 0) {
      this.begin(targets.beads);
      this.drawBeads(changes.newBeads);
    }

    this.begin(targets.drops, true);
    this.reserve(drops.length);
    drops.forEach((drop, index) => {
      const stretch = drop.stretch;
      this.data.set(
        [
          drop.x,
          drop.y,
          drop.r / Math.sqrt(stretch),
          drop.r * Math.sqrt(stretch),
          1,
          drop.phase,
          0,
          0,
        ],
        index * INSTANCE
      );
    });
    this.drawDrops(drops.length);
  }

  private drawOutside({ time, rain, snow, flash, daylight }: FrameInput) {
    const { outside } = this.targets!;
    this.begin(outside);
    this.use('outside', {
      streetFrom: this.streets[0],
      streetTo: this.streets[1],
      props: this.props,
    });
    this.set('blend', this.blend);
    // 时间太大时着色器里精度不够
    this.set('time', time % 1000);
    this.set('rain', rain);
    this.set('snow', snow);
    this.set('flash', flash);
    this.set('daylight', daylight);
    this.set('aspect', this.width / this.height);
    this.drawScreen();
  }

  private blurOutside({ movingLights }: FrameInput) {
    const { outside, down, up, soft, misty } = this.targets!;
    let source = outside;
    for (const target of down) {
      this.blurPass('down', source.texture, source, target);
      source = target;
    }
    this.blurPass('up', down[1].texture, down[1], soft);
    this.blurPass('up', down[4].texture, down[4], up[2]);
    this.blurPass('up', up[2].texture, up[2], up[1]);
    this.blurPass('up', up[1].texture, up[1], up[0]);
    this.blurPass('up', up[0].texture, up[0], misty);
    for (const [target, spread] of [
      [soft, 1.25],
      [misty, 2.6],
    ] as const) {
      this.drawDiscs(target, spread, movingLights);
    }
  }

  private drawDiscs(target: Target, spread: number, moving: number[]) {
    const { gl } = this;
    let count = 0;
    const add = (lights: ArrayLike<number>, power: number) => {
      const total = lights.length / LIGHT_STRIDE;
      this.reserve(count + total);
      for (let index = 0; index < total; index++, count++) {
        const at = index * LIGHT_STRIDE;
        const to = count * INSTANCE;
        this.data[to] = lights[at];
        this.data[to + 1] = lights[at + 1];
        this.data[to + 2] = lights[at + 2];
        this.data[to + 3] = lights[at + 6] * power;
        this.data[to + 4] = lights[at + 3];
        this.data[to + 5] = lights[at + 4];
        this.data[to + 6] = lights[at + 5];
      }
    };
    if (this.blend < 1) add(this.previousLights, 1 - this.blend);
    add(this.lights, this.blend);
    add(moving, 1);
    if (count === 0) return;
    this.begin(target);
    this.use('disc');
    this.set('aspect', this.width / this.height);
    this.set('spread', spread);
    // 滤色叠加：灯多的地方不会过曝
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    this.drawInstances(count);
    gl.disable(gl.BLEND);
  }

  private drawGlass(input: FrameInput) {
    const { gl } = this;
    const targets = this.targets!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.use('glass', {
      sharp: targets.outside.texture,
      soft: targets.soft.texture,
      misty: targets.misty.texture,
      beads: targets.beads.texture,
      drops: targets.drops.texture,
      wiped: targets.wiped[0].texture,
      ice: this.ice,
      iceSoft: this.iceSoft?.texture ?? this.ice,
    });
    this.set('size', this.canvas.width, this.canvas.height);
    this.set('scale', this.scale);
    this.set('aspect', this.width / this.height);
    this.set('fogEdge', input.fogEdge);
    this.set('fogCenter', input.fogCenter);
    this.set('frost', this.iceSoft ? input.frost : 0);
    this.set('daylight', input.daylight);
    this.set('sill', input.snowCover);
    this.drawScreen();
  }

  // ---------- 小工具 ----------

  private allTargets(): Target[] {
    const { outside, down, up, soft, misty, beads, drops, wiped } =
      this.targets!;
    return [outside, ...down, ...up, soft, misty, beads, drops, ...wiped];
  }

  private begin(target: Target, clear = false) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    if (clear) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  private use(name: ProgramName, textures: Record<string, WebGLTexture> = {}) {
    const { gl } = this;
    this.current = this.programs[name];
    gl.useProgram(this.current);
    Object.entries(textures).forEach(([uniform, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(this.location(uniform), unit);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  private location(name: string): WebGLUniformLocation | null {
    const program = this.current!;
    let known = this.uniforms.get(program);
    if (!known) this.uniforms.set(program, (known = new Map()));
    let location = known.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(program, name);
      known.set(name, location);
    }
    return location;
  }

  private set(name: string, x: number, y?: number) {
    const location = this.location(name);
    if (y === undefined) this.gl.uniform1f(location, x);
    else this.gl.uniform2f(location, x, y);
  }

  private drawScreen() {
    this.gl.bindVertexArray(this.plain);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
  }

  private drawInstances(count: number) {
    const { gl } = this;
    gl.bindVertexArray(this.instanced);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.data.subarray(0, count * INSTANCE),
      gl.DYNAMIC_DRAW
    );
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  private blurPass(
    direction: 'down' | 'up',
    source: WebGLTexture,
    size: { width: number; height: number },
    target: Target
  ) {
    this.begin(target);
    this.use(direction, { source });
    this.set('texel', 1 / size.width, 1 / size.height);
    this.drawScreen();
  }

  private drawBeads(beads: number[]) {
    const count = beads.length / BEAD_STRIDE;
    this.reserve(count);
    for (let index = 0; index < count; index++) {
      for (let slot = 0; slot < BEAD_STRIDE; slot++) {
        this.data[index * INSTANCE + slot] = beads[index * BEAD_STRIDE + slot];
      }
    }
    this.drawDrops(count);
  }

  private drawDrops(count: number) {
    if (count === 0) return;
    const { gl } = this;
    this.use('drop');
    this.set('size', this.width, this.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawInstances(count);
    gl.disable(gl.BLEND);
  }

  /** 把线段写进实例缓冲，从第 from 个开始；返回写了几条 */
  private packLines(
    lines: number[],
    first: number,
    second: number,
    softness: number,
    from: number
  ): number {
    const count = lines.length / SWEEP_STRIDE;
    this.reserve(from + count);
    for (let index = 0; index < count; index++) {
      const at = index * SWEEP_STRIDE;
      this.data.set(
        [
          lines[at],
          lines[at + 1],
          lines[at + 2],
          lines[at + 3],
          lines[at + 4],
          first,
          second,
          softness,
        ],
        (from + index) * INSTANCE
      );
    }
    return count;
  }

  private reserve(count: number) {
    if (count * INSTANCE <= this.data.length) return;
    const larger = new Float32Array(Math.ceil(count * 1.5) * INSTANCE);
    larger.set(this.data);
    this.data = larger;
  }
}
