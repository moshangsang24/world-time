import {
  PRESETS,
  advanceSurface,
  forcingOf,
  settledSurface,
  type PresetId,
  type Surface,
  type Weather,
} from './core/climate';
import { FrostGrowth } from './core/frost';
import { clamp, createRandom, lerp } from './core/math';
import { Traffic } from './core/traffic';
import { GlassWater } from './core/water';
import { Renderer } from './render/Renderer';
import { StreetSource } from './scene/StreetSource';
import { paletteFor, type Look } from './scene/palette';
import { paintProps } from './scene/props';
import { StreetView } from './scene/street';
import { Ambience } from './sound';

export interface WindowState {
  weather: Weather;
  preset: PresetId | null;
  sound: boolean;
  /** 时间自己往前走 */
  clockRunning: boolean;
}

/** 换场景时，天气用这么久滑过去，路上能看到雨变雪、玻璃起雾 */
const GLIDE_SECONDS = 4;
/** 现实 1 秒走几分钟 */
const MINUTES_PER_SECOND = 1 / 3;
const MAX_FRAME = 0.05;
/** 冰花每帧最多算这么久（毫秒） */
const FROST_BUDGET = 7;
const FROST_WIDTH = 1500;
const PUBLISH_INTERVAL = 250;
/** 平均一帧超过这么久（秒）就降一档分辨率 */
const SLOW_FRAME = 1 / 32;
const QUALITY_STEPS = [1, 0.75, 0.55];
const STORAGE_KEY = 'window-weather';

const loadWeather = (): Weather | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    const { temperature, precipitation, hour } = saved ?? {};
    if (![temperature, precipitation, hour].every(Number.isFinite)) return null;
    return {
      temperature: clamp(temperature, -15, 30),
      precipitation: clamp(precipitation),
      hour: clamp(hour, 0, 24),
    };
  } catch {
    return null;
  }
};

/** 管天气、时钟和每一帧；React 只订阅 state */
export class WindowScene {
  private readonly renderer: Renderer;
  private readonly streets: StreetSource;
  private readonly sound = new Ambience();
  private readonly traffic = new Traffic(createRandom(21));
  private readonly propsCanvas = document.createElement('canvas');
  private readonly reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches;
  private readonly coarsePointer = window.matchMedia('(pointer: coarse)')
    .matches;
  private readonly listeners = new Set<() => void>();
  private state: WindowState;

  private weather: Weather;
  private glide: { from: Weather; to: Weather; at: number } | null = null;
  private surface: Surface;
  private water: GlassWater | null = null;

  private frostCanvas: HTMLCanvasElement | null = null;
  private frostGrowth: FrostGrowth | null = null;
  private frostReady = false;

  private width = 0;
  private height = 0;
  private resizeTimer = 0;
  private painted: Look | null = null;
  private requested: Look | null = null;
  private streetShown = false;

  private strokes: number[] = [];
  private flash = 0;
  private flashes: number[] = [];
  private nextLightning = 4;
  private bolt: { points: Array<[number, number]>; life: number } | null = null;

  private quality = 0;
  private averageFrame = 1 / 60;
  private settledAt = 0;

  private frame = 0;
  private lastTime = 0;
  private time = 0;
  private lastPublish = 0;
  private lastSave = 0;

  constructor(
    host: HTMLElement,
    private readonly callbacks: {
      onReady: () => void;
      onError: (reason: string) => void;
      onDaylight: (daylight: number) => void;
    }
  ) {
    const saved = loadWeather();
    const preset = PRESETS[1];
    this.weather = saved ?? { ...preset.weather };
    this.surface = settledSurface(this.weather);
    this.state = {
      weather: this.weather,
      preset: saved ? null : preset.id,
      sound: false,
      clockRunning: true,
    };
    this.renderer = new Renderer(() =>
      callbacks.onError('显卡出了点问题，刷新页面试试')
    );
    host.append(this.renderer.canvas);
    this.streets = new StreetSource(({ image, lights }) => {
      const first = !this.streetShown;
      this.renderer.setStreet(image, lights, first ? 0 : 0.7);
      this.painted = this.requested;
      this.streetShown = true;
      if (first) callbacks.onReady();
    });
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  // ---------- React ----------

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getState = () => this.state;

  // ---------- 操作 ----------

  setPreset(id: PresetId) {
    const preset = PRESETS.find(item => item.id === id)!;
    this.glide = { from: this.weather, to: { ...preset.weather }, at: 0 };
    this.publish({ preset: id });
  }

  setWeather(change: Partial<Weather>) {
    this.glide = null;
    this.weather = { ...this.weather, ...change };
    this.publish({ preset: null, weather: this.weather });
  }

  setClockRunning(clockRunning: boolean) {
    this.publish({ clockRunning });
  }

  setSound(sound: boolean) {
    this.sound.setEnabled(sound);
    this.publish({ sound });
  }

  /** 手指从 a 擦到 b（玻璃上的像素） */
  wipe(ax: number, ay: number, bx: number, by: number, radius: number) {
    this.water?.wipe(ax, ay, bx, by, radius, this.fogAt(bx, by));
    this.strokes.push(ax, ay, bx, by, radius);
  }

  endWipe(x: number, y: number, radius: number) {
    this.water?.release(x, y, radius);
  }

  resize(width: number, height: number) {
    if (width < 2 || height < 2) return;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.applyQuality();
    this.createWater();
    this.requestStreet();
    // 拖窗口大小时别反复重画冰花
    clearTimeout(this.resizeTimer);
    this.frostReady = false;
    this.frostGrowth = null;
    this.resizeTimer = window.setTimeout(() => this.plantFrost(), 250);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.resizeTimer);
    this.save();
    this.streets.dispose();
    this.sound.dispose();
    this.renderer.dispose();
    this.listeners.clear();
  }

  // ---------- 每帧 ----------

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(MAX_FRAME, Math.max(0, (now - this.lastTime) / 1000));
    this.watchSpeed((now - this.lastTime) / 1000, now);
    this.lastTime = now;
    this.time += dt;
    if (!this.water) return;

    this.advanceWeather(dt);
    this.surface = advanceSurface(this.surface, this.weather, dt);
    this.growFrost();
    this.requestStreet();

    const forcing = forcingOf(this.weather);
    const { rain, snow } = forcing;
    const fog = (this.surface.fogEdge + this.surface.fogCenter) / 2;
    const frozen = this.surface.frost > 0.12 && this.weather.temperature < 0;
    this.water.update(dt, { rain, snow, fog, frozen });
    this.dripFromFrost(dt);
    if (forcing.thunder) this.advanceStorm(dt);
    this.advanceFlash(dt);
    this.traffic.update(this.reducedMotion ? 0 : dt, this.weather.hour);
    this.sound.update(rain, snow, this.surface.snowCover);

    const palette = paletteFor(this.look());
    const movingLights = this.paintMoving();
    this.renderer.render({
      time: this.time,
      dt,
      rain,
      snow,
      flash: this.flash,
      daylight: palette.daylight,
      fogEdge: this.surface.fogEdge,
      fogCenter: this.surface.fogCenter,
      frost: this.frostReady ? this.surface.frost : 0,
      snowCover: this.surface.snowCover,
      refogSeconds: 85 / (0.35 + fog),
      drops: this.water.drops,
      changes: this.water.takeChanges(),
      strokes: this.strokes,
      movingLights,
    });
    this.strokes = [];

    if (now - this.lastPublish > PUBLISH_INTERVAL) {
      this.lastPublish = now;
      this.callbacks.onDaylight(palette.daylight);
      if (this.weather !== this.state.weather) {
        this.publish({ weather: this.weather });
      }
      if (now - this.lastSave > 5000) {
        this.lastSave = now;
        this.save();
      }
    }
  };

  private applyQuality() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.renderer.resize(
      this.width,
      this.height,
      ratio * QUALITY_STEPS[this.quality]
    );
    this.averageFrame = 1 / 60;
    this.settledAt = performance.now() + 3000;
  }

  /** 显卡跟不上时降分辨率，只降不升，免得来回跳 */
  private watchSpeed(seconds: number, now: number) {
    // 切到后台再回来的那一帧不算
    if (seconds > 0.5 || now < this.settledAt || !this.water) return;
    this.averageFrame += (seconds - this.averageFrame) * 0.03;
    if (
      this.averageFrame < SLOW_FRAME ||
      this.quality === QUALITY_STEPS.length - 1
    ) {
      return;
    }
    this.quality++;
    this.applyQuality();
    this.renderer.resetBeads(this.water.allBeads());
  }

  private advanceWeather(dt: number) {
    if (this.glide) {
      const { from, to } = this.glide;
      this.glide.at += dt / GLIDE_SECONDS;
      const t = Math.min(1, this.glide.at);
      const eased = t * t * (3 - 2 * t);
      // 时间走近的那一边：23 点到 1 点不要倒着过一整天
      const gap = ((((to.hour - from.hour + 12) % 24) + 24) % 24) - 12;
      this.weather = {
        temperature: lerp(from.temperature, to.temperature, eased),
        precipitation: lerp(from.precipitation, to.precipitation, eased),
        hour: (from.hour + gap * eased + 24) % 24,
      };
      if (t === 1) this.glide = null;
    } else if (this.state.clockRunning) {
      this.weather = {
        ...this.weather,
        hour: (this.weather.hour + (dt * MINUTES_PER_SECOND) / 60) % 24,
      };
    }
  }

  private look(): Look {
    return {
      hour: this.weather.hour,
      overcast: clamp(this.weather.precipitation * 2.6),
      snowCover: this.surface.snowCover,
      wet: this.surface.wet,
    };
  }

  /** 街景变得够多了就重画一张，慢慢过渡过去 */
  private requestStreet() {
    if (this.width === 0 || this.streets.busy) return;
    const look = this.look();
    const last = this.requested;
    if (last && this.painted === last) {
      if (this.renderer.blending) return;
      const change =
        Math.abs(look.hour - last.hour) * 9 +
        Math.abs(look.overcast - last.overcast) * 8 +
        Math.abs(look.snowCover - last.snowCover) * 9 +
        Math.abs(look.wet - last.wet) * 6;
      if (change < 1 && this.sceneWidth === this.renderer.sceneSize().width) {
        return;
      }
    } else if (last) return;
    const { width, height } = this.renderer.sceneSize();
    this.sceneWidth = width;
    this.requested = look;
    this.streets.request(width, height, look);
  }
  private sceneWidth = 0;

  private paintMoving(): number[] {
    const { width, height } = this.renderer.sceneSize();
    const scale = this.coarsePointer ? 0.6 : 0.8;
    const canvas = this.propsCanvas;
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const g = canvas.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    const look = this.look();
    const view = new StreetView(w, h);
    if (this.bolt) this.paintBolt(g, w, view.horizon);
    const lights = paintProps(g, view, {
      look,
      palette: paletteFor(look),
      cars: this.traffic.all,
      walkers: this.traffic.walkers,
      umbrellas: this.weather.precipitation > 0.08,
    });
    this.renderer.setProps(canvas);
    return lights;
  }

  // ---------- 玻璃 ----------

  private createWater() {
    this.water = new GlassWater(
      this.width,
      this.height,
      this.coarsePointer ? 320 : 620
    );
    // 先把雨下到平衡，一打开就是下了一阵的样子
    const { rain, snow } = forcingOf(this.weather);
    const fog = (this.surface.fogEdge + this.surface.fogCenter) / 2;
    const frozen = this.weather.temperature < -1;
    if (rain > 0.02 || fog > 0.4) {
      for (let step = 0; step < 320; step++) {
        this.water.update(0.08, { rain, snow, fog, frozen });
        // 太早的雨痕早就重新起雾了
        if (step < 240) this.water.takeChanges();
      }
    }
    const { tracks } = this.water.takeChanges();
    this.water.tracks = tracks;
    this.renderer.resetBeads(this.water.allBeads());
  }

  private fogAt(x: number, y: number): number {
    const outward = Math.hypot(x / this.width - 0.52, y / this.height - 0.42);
    return lerp(
      this.surface.fogCenter,
      this.surface.fogEdge,
      clamp(outward * 1.8)
    );
  }

  private plantFrost() {
    const width = Math.round(
      Math.min(FROST_WIDTH, this.width * (this.width < 700 ? 2.2 : 1.4))
    );
    const height = Math.round((width * this.height) / this.width);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, width, height);
    g.globalCompositeOperation = 'lighten';
    g.lineCap = 'round';
    this.frostCanvas = canvas;
    this.frostGrowth = new FrostGrowth(
      width,
      height,
      createRandom(Math.floor(Math.random() * 1e9))
    );
  }

  /** 冷下来才开始算冰花，分散在很多帧里 */
  private growFrost() {
    const growth = this.frostGrowth;
    const near = this.weather.temperature < 3 || this.surface.frost > 0;
    if (!growth || !near) {
      if (!this.frostReady) this.surface.frost = Math.min(this.surface.frost, 0.02);
      return;
    }
    const g = this.frostCanvas!.getContext('2d')!;
    const deadline = performance.now() + FROST_BUDGET;
    while (!growth.done && performance.now() < deadline) {
      growth.grow(({ x0, y0, x1, y1, width, thickness, birth }) => {
        g.strokeStyle = `rgb(${Math.round(thickness * 255)},${Math.round(
          255 * (1 - birth)
        )},0)`;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
      });
    }
    if (!growth.done) return;
    this.renderer.setIce(this.frostCanvas!);
    this.frostGrowth = null;
    this.frostCanvas = null;
    this.frostReady = true;
  }

  /** 冰花化成水往下流 */
  private dripFromFrost(dt: number) {
    const { frost } = this.surface;
    if (frost < 0.04 || this.weather.temperature < 0.5) return;
    if (Math.random() > dt * 5) return;
    const nearSide = Math.random() ** 2 * 0.28;
    const x = Math.random() < 0.5 ? nearSide : 1 - nearSide;
    this.water!.addDrip(
      x * this.width,
      Math.random() * this.height * 0.85,
      6 + 3 * Math.random()
    );
  }

  // ---------- 雷 ----------

  private advanceStorm(dt: number) {
    this.nextLightning -= dt;
    if (this.nextLightning > 0) return;
    this.nextLightning = 7 + Math.random() * 16;
    const distance = Math.random();
    this.sound.thunder(distance);
    // 对闪光敏感的人：不闪，只留雷声
    if (this.reducedMotion) return;
    // 一次最多亮两下，间隔够长，不构成频闪
    this.flashes = [0.75 - 0.4 * distance];
    if (Math.random() < 0.5) this.flashes.push(0.45 - 0.2 * distance);
    this.flash = Math.max(this.flash, 0.02);
    if (distance < 0.6) {
      let x = 0.47 + Math.random() * 0.16;
      const points: Array<[number, number]> = [];
      for (let y = 0; y <= 1; y += 0.07) {
        points.push([x, y]);
        x += (Math.random() - 0.5) * 0.03;
      }
      this.bolt = { points, life: 0.28 };
    }
  }

  private flashGoal = 0;
  private advanceFlash(dt: number) {
    if (this.flashGoal === 0 && this.flashes.length > 0 && this.flash < 0.06) {
      this.flashGoal = this.flashes.shift()!;
    }
    if (this.flashGoal > 0) {
      this.flash += dt * 9;
      if (this.flash >= this.flashGoal) this.flashGoal = 0;
    } else {
      this.flash = Math.max(0, this.flash - this.flash * dt * 5 - dt * 0.01);
    }
    if (this.bolt && (this.bolt.life -= dt) <= 0) this.bolt = null;
  }

  private paintBolt(
    g: CanvasRenderingContext2D,
    width: number,
    horizon: number
  ) {
    const { points, life } = this.bolt!;
    g.save();
    g.lineJoin = 'round';
    for (const [size, alpha] of [
      [0.012, 0.12],
      [0.005, 0.3],
      [0.0016, 0.95],
    ]) {
      g.strokeStyle = `rgba(226,232,255,${alpha * clamp(life / 0.2)})`;
      g.lineWidth = Math.max(1, width * size);
      g.beginPath();
      points.forEach(([x, y]) => g.lineTo(x * width, y * horizon * 0.8));
      g.stroke();
    }
    g.restore();
  }

  // ---------- 状态 ----------

  private publish(change: Partial<WindowState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(listener => listener());
  }

  private save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.weather));
    } catch {
      // 隐私模式下存不了，不影响使用
    }
  }
}
