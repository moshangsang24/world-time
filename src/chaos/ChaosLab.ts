import type { BodyPreset, Masses } from './core/bodies';
import type { DivergenceCurve } from './core/divergence';
import { BodyLab } from './experiments/BodyLab';
import { LorenzLab } from './experiments/LorenzLab';
import { MagnetLab } from './experiments/MagnetLab';
import { PendulumLab } from './experiments/PendulumLab';
import type { Experiment, Stage } from './experiments/types';
import { stageFor, type LabTab } from './layout';
import { GridMap, type MapView } from './render/GridMap';
import { Painter } from './render/Painter';

export interface LabState {
  tab: LabTab;
  running: boolean;
  /** 起点最多相差 10 的负 precision 次方 */
  precision: number;
  /** 播放了多少秒 */
  seconds: number;
  curves: DivergenceCurve[];
  /** 实验时间换算成播放秒数要除以它 */
  speed: number;
  tally: number[];
  preset: BodyPreset;
  masses: Masses;
  rho: number;
  /** 双摆的起始角度 */
  pendulumStart: [number, number];
  mapView: MapView;
  /** 显卡不支持混沌地图 */
  mapUnavailable: boolean;
}

const DEFAULT_PRECISION: Record<LabTab, number> = {
  pendulum: 1,
  bodies: 3,
  magnets: 3,
  lorenz: 3,
};

/** 界面上的数字每秒刷新几次就够了 */
const PUBLISH_INTERVAL = 90;
/** 拖滑块时别每动一下都重算曲线 */
const CURVE_DELAY = 140;
const MAX_FRAME = 0.05;

/** 管时钟、画布和当前实验；React 只订阅 state */
export class ChaosLab {
  private readonly painter: Painter;
  private experiment: Experiment;
  private map: GridMap | null = null;
  private mapHost: HTMLElement | null = null;
  private mapDirty = false;
  private stage: Stage = {
    cx: 0,
    cy: 0,
    radius: 100,
    halfWidth: 100,
    halfHeight: 100,
  };
  private width = 1;
  private height = 1;
  private readonly light = window.matchMedia('(pointer: coarse)').matches;

  private state: LabState;
  private readonly listeners = new Set<() => void>();
  private frame = 0;
  private lastFrame = 0;
  private lastPublish = 0;
  private curveTimer = 0;
  private dirty = true;
  private disposed = false;

  constructor(
    root: HTMLElement,
    tab: LabTab,
    onError: (reason: string) => void
  ) {
    const canvas = document.createElement('canvas');
    canvas.className = 'pointer-events-none absolute inset-0 z-[1] h-full w-full';
    // 浏览器不支持 WebGL2 时这里会抛错，由调用方提示
    this.painter = new Painter(canvas);
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      if (!this.disposed) onError('显卡上下文丢失，刷新页面可以恢复');
    });
    root.append(canvas);

    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.state = {
      tab,
      running: !calm,
      precision: DEFAULT_PRECISION[tab],
      seconds: 0,
      curves: [],
      speed: 1,
      tally: [],
      preset: 'eight',
      masses: [1, 1, 1],
      rho: 28,
      pendulumStart: [0, 0],
      mapView: { x: 0, y: 0, half: 1 },
      mapUnavailable: false,
    };
    this.experiment = this.create(tab);
    this.enter();
    this.frame = requestAnimationFrame(this.tick);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getState = () => this.state;

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.curveTimer);
    this.detachMap();
    this.painter.dispose();
    this.painter.canvas.remove();
  }

  resize(width: number, height: number) {
    if (width === 0 || height === 0) return;
    this.width = width;
    this.height = height;
    this.painter.resize(
      width,
      height,
      Math.min(window.devicePixelRatio || 1, 2)
    );
    this.placeStage();
  }

  // ---------- 操作 ----------

  setTab(tab: LabTab) {
    if (tab === this.state.tab) return;
    this.detachMap();
    this.experiment = this.create(tab);
    this.state = {
      ...this.state,
      tab,
      running: true,
      precision: DEFAULT_PRECISION[tab],
      mapUnavailable: false,
    };
    this.enter();
    this.placeStage();
  }

  setPrecision(precision: number) {
    this.update({ precision });
    this.relaunch();
  }

  toggleRunning() {
    this.update({ running: !this.state.running });
  }

  /** 从同样的起点再来一次 */
  restart() {
    this.relaunch();
    this.update({ running: true });
  }

  loadBodies(preset: BodyPreset) {
    if (!(this.experiment instanceof BodyLab)) return;
    this.experiment.load(preset);
    this.restart();
  }

  setMass(body: number, mass: number) {
    if (!(this.experiment instanceof BodyLab)) return;
    this.experiment.setMass(body, mass);
    this.afterLaunch();
  }

  nudge() {
    if (!(this.experiment instanceof BodyLab)) return;
    this.experiment.nudge();
    this.afterLaunch();
    this.update({ running: true });
  }

  setRho(rho: number) {
    if (!(this.experiment instanceof LorenzLab)) return;
    this.experiment.rho = rho;
    this.restart();
  }

  resetMagnets() {
    if (!(this.experiment instanceof MagnetLab)) return;
    this.experiment.resetMagnets();
    this.mapDirty = true;
    this.restart();
  }

  // ---------- 混沌地图 ----------

  /** 地图画布放进 host；离开时传 null */
  attachMap(host: HTMLElement | null) {
    this.detachMap();
    this.mapHost = host;
    const { map } = this.experiment;
    if (!host || !map) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full';
    host.prepend(canvas);
    try {
      this.map = new GridMap(canvas, map.program, this.light ? 400 : 560);
      this.mapDirty = true;
    } catch {
      canvas.remove();
      this.update({ mapUnavailable: true });
    }
    this.placeStage();
  }

  /** 在地图上选起点；u、v 是 0–1，从左上角量起 */
  pickOnMap(u: number, v: number) {
    if (!(this.experiment instanceof PendulumLab)) return;
    const { x, y, half } = this.state.mapView;
    this.experiment.setStart(
      x + (u * 2 - 1) * half,
      y + (1 - v * 2) * half
    );
    this.restart();
  }

  /** 以地图上的一点为中心缩放 */
  zoomMap(u: number, v: number, factor: number) {
    const { map } = this.experiment;
    if (!map) return;
    const { mapView } = this.state;
    // 再小就到了单精度浮点数的极限，画面会变成方块
    const half = Math.max(2e-3, Math.min(map.home.half, mapView.half * factor));
    const shift = mapView.half - half;
    const limit = map.home.half - half;
    const clamp = (value: number) => Math.max(-limit, Math.min(limit, value));
    this.update({
      mapView: {
        x: clamp(mapView.x + (u * 2 - 1) * shift),
        y: clamp(mapView.y + (1 - v * 2) * shift),
        half,
      },
    });
    this.mapDirty = true;
  }

  resetMapView() {
    const { map } = this.experiment;
    if (!map) return;
    this.update({ mapView: map.home });
    this.mapDirty = true;
  }

  // ---------- 直接拖动 ----------

  press(x: number, y: number): boolean {
    const grabbed = this.experiment.press(x, y, this.stage);
    if (grabbed) this.afterDrag();
    return grabbed;
  }
  drag(x: number, y: number) {
    this.experiment.drag(x, y, this.stage);
    this.afterDrag();
  }
  release() {
    const { held } = this.experiment;
    this.experiment.release();
    // 洛伦兹只是转视角，不算重新开始
    if (!held) return;
    this.afterLaunch();
    this.update({ running: true });
  }
  isGrabbable(x: number, y: number): boolean {
    return this.experiment.isGrabbable(x, y, this.stage);
  }

  // ---------- 内部 ----------

  private create(tab: LabTab): Experiment {
    switch (tab) {
      case 'pendulum':
        return new PendulumLab(this.light ? 260 : 420);
      case 'bodies':
        return new BodyLab();
      case 'magnets':
        return new MagnetLab();
      case 'lorenz':
        return new LorenzLab(this.light ? 8000 : 20_000);
    }
  }

  private enter() {
    this.update({
      curves: [],
      speed: this.experiment.speed,
      mapView: this.experiment.map?.home ?? { x: 0, y: 0, half: 1 },
      preset: 'eight',
      rho: 28,
    });
    this.relaunch();
  }

  private relaunch() {
    this.experiment.launch(10 ** -this.state.precision);
    this.afterLaunch();
  }

  private afterLaunch() {
    this.dirty = true;
    this.publish();
    clearTimeout(this.curveTimer);
    this.curveTimer = window.setTimeout(() => {
      this.update({
        curves: this.experiment.curves(10 ** -this.state.precision),
      });
    }, CURVE_DELAY);
  }

  private afterDrag() {
    this.dirty = true;
    if (this.experiment instanceof MagnetLab) this.mapDirty = true;
    this.publish();
  }

  private placeStage() {
    this.stage = stageFor(this.state.tab, this.width, this.height);
    if (this.state.tab === 'magnets' && this.mapHost) {
      const { cx, cy, radius } = this.stage;
      Object.assign(this.mapHost.style, {
        left: `${cx - radius}px`,
        top: `${cy - radius}px`,
        width: `${radius * 2}px`,
        height: `${radius * 2}px`,
      });
    }
    this.dirty = true;
  }

  private detachMap() {
    if (!this.map) return;
    this.map.dispose();
    this.map.canvas.remove();
    this.map = null;
  }

  private readonly tick = (now: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.tick);
    const elapsed = Math.min(MAX_FRAME, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    const { experiment } = this;
    if (this.state.running && !experiment.held) {
      experiment.advance(elapsed * experiment.speed);
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false;
      experiment.draw(this.painter, this.stage);
      this.painter.flush();
      if (now - this.lastPublish > PUBLISH_INTERVAL) {
        this.lastPublish = now;
        this.publish();
      }
    }

    if (this.map) {
      if (this.mapDirty) {
        this.mapDirty = false;
        this.map.restart(
          this.state.mapView,
          experiment.map?.uniforms?.() ?? {}
        );
      }
      this.map.tick(now);
    }
  };

  /** 把实验里的数字抄进 state */
  private publish() {
    const { experiment } = this;
    this.update({
      seconds: experiment.time / experiment.speed,
      tally: experiment.tally ?? [],
      ...(experiment instanceof BodyLab && {
        preset: experiment.preset,
        masses: [...experiment.masses],
      }),
      ...(experiment instanceof LorenzLab && { rho: experiment.rho }),
      ...(experiment instanceof PendulumLab && {
        pendulumStart: experiment.start,
      }),
    });
  }

  private update(patch: Partial<LabState>) {
    this.state = { ...this.state, ...patch };
    this.dirty = true;
    this.listeners.forEach(listener => listener());
  }
}
