import { MathUtils } from '@utils/mathUtils';
import { applyBrush, type BrushTool } from './core/brush';
import { relax } from './core/erosion';
import { generateIsland } from './core/generate';
import {
  packHeights,
  record,
  toTerrain,
  type History,
  type Snapshot,
} from './core/history';
import { RAIN_BATCHES, dropsPerRain } from './core/rain';
import {
  createTerrain,
  measure,
  resample,
  type Terrain,
  type TerrainStats,
} from './core/terrain';
import type { WorkerRequest, WorkerResponse } from './erosion.worker';
import { IslandScene, type GridPoint } from './scene/IslandScene';
import { loadIsland, saveIsland } from './storage';

export type Tool = BrushTool | 'look';

export interface IslandState {
  ready: boolean;
  tool: Tool;
  /** 0–1 */
  brushSize: number;
  raining: boolean;
  /** 这场雨下了多少，0–1 */
  rainProgress: number;
  /** 时间线上的位置 */
  step: number;
  steps: number;
  drops: number;
  stats: TerrainStats;
  largestBasin: number;
  /** 还没动过手，显示提示 */
  untouched: boolean;
}

const INITIAL_STATE: IslandState = {
  ready: false,
  tool: 'look',
  brushSize: 0.55,
  raining: false,
  rainProgress: 0,
  step: 0,
  steps: 1,
  drops: 0,
  stats: { landRatio: 0, peak: 0 },
  largestBasin: 0,
  untouched: true,
};

/** 每批雨至少隔这么久，太快就看不清变化了 */
const STEP_INTERVAL = 110;
/** 每几批记一步 */
const RECORD_EVERY = 2;
const FRESH_BATCHES = 8;
const SAVE_DELAY = 800;

/** 把地形、后台计算和 3D 场景接在一起；React 只订阅 state */
export class IslandController {
  private state = INITIAL_STATE;
  private readonly listeners = new Set<() => void>();
  private readonly worker: Worker;
  private readonly scene: IslandScene;
  private readonly size: number;

  private terrain: Terrain;
  private rivers: Uint8Array;
  private fresh: Uint8Array;
  private drops = 0;
  private largestBasin = 0;
  private history: History = { snapshots: [], index: -1 };

  /** 每次请求换一个编号，过期的回复直接丢掉 */
  private requestId = 0;
  private rainStart: { drops: number; fresh: Uint8Array } | null = null;
  private batch = 0;
  private stepTimer = 0;
  private saveTimer = 0;
  private riversFor: Snapshot | null = null;

  private stroke: { at: GridPoint; time: number } | null = null;
  private strokeHandle = 0;
  private disposed = false;

  constructor(
    container: HTMLElement,
    onError: (reason: string) => void
  ) {
    const light = window.matchMedia('(pointer: coarse)').matches;
    this.size = light ? 384 : 512;
    this.terrain = createTerrain(this.size);
    this.rivers = new Uint8Array(this.size ** 2);
    this.fresh = new Uint8Array(this.size ** 2);
    // 浏览器不支持 WebGL 时这里会抛错，由调用方提示
    this.scene = new IslandScene(container, this.terrain, light, () =>
      onError('显卡上下文丢失，刷新页面可以恢复')
    );
    this.worker = new Worker(new URL('./erosion.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = this.handleMessage;
    this.worker.onerror = () => {
      this.stopRain();
      onError('雨水的计算没能启动，刷新页面再试');
    };
    document.addEventListener('visibilitychange', this.handleVisibility);
    void this.restore();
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
    clearTimeout(this.stepTimer);
    this.flushSave();
    cancelAnimationFrame(this.strokeHandle);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.worker.terminate();
    this.scene.dispose();
  }

  // ---------- 操作 ----------

  setTool(tool: Tool) {
    if (tool !== 'look') this.stopRain();
    this.scene.setBrush(null);
    this.update({ tool });
  }

  setBrushSize(brushSize: number) {
    this.update({ brushSize });
  }

  randomize() {
    this.replace(generateIsland(this.size, Math.floor(Math.random() * 1e9)));
  }

  /** 回到一片空海；之前的岛还能从时间线拖回来 */
  clear() {
    this.replace(createTerrain(this.size));
    this.update({ tool: 'raise' });
  }

  toggleRain() {
    if (this.state.raining) this.stopRain();
    else this.startRain();
  }

  goTo(step: number) {
    this.endStroke();
    this.stopRain();
    const snapshot = this.history.snapshots[step];
    if (!snapshot || step === this.history.index) return;
    this.history = { ...this.history, index: step };
    this.show(snapshot);
    this.scheduleSave();
  }

  undo() {
    if (this.state.raining) this.stopRain();
    else this.goTo(this.history.index - 1);
  }

  toImage() {
    return this.scene.toImage();
  }

  // ---------- 视角 ----------

  resize(width: number, height: number, bottomInset: number) {
    this.scene.resize(width, height, bottomInset);
  }
  rotateBy(dx: number, dy: number) {
    this.scene.rotateBy(dx, dy);
  }
  zoomBy(factor: number) {
    this.scene.zoomBy(factor);
  }
  resetView() {
    this.scene.resetView();
  }

  // ---------- 笔刷 ----------

  /** 鼠标移过时显示笔刷范围 */
  hover(position: { x: number; y: number } | null) {
    if (this.stroke) return;
    const point =
      position && this.state.tool !== 'look'
        ? this.scene.pick(position.x, position.y)
        : null;
    this.scene.setBrush(point, this.brushRadius());
  }

  /** 返回 false 表示没点在模型上 */
  beginStroke(x: number, y: number): boolean {
    if (this.state.tool === 'look' || !this.state.ready) return false;
    const at = this.scene.pick(x, y);
    if (!at) return false;
    this.stroke = { at, time: performance.now() };
    this.update({ untouched: false });
    this.strokeHandle = requestAnimationFrame(this.advanceStroke);
    return true;
  }

  moveStroke(x: number, y: number) {
    const { stroke } = this;
    if (!stroke) return;
    const at = this.scene.pick(x, y);
    if (!at) return;
    if (this.state.tool === 'push') {
      this.brush('push', stroke.at, 1, at.x - stroke.at.x, at.y - stroke.at.y);
      this.present();
    }
    stroke.at = at;
  }

  endStroke() {
    if (!this.stroke) return;
    this.stroke = null;
    cancelAnimationFrame(this.strokeHandle);
    this.scene.setBrush(null);
    this.commit();
    // 地形变了，河要重新找；没下过雨就没有河
    if (this.drops > 0) this.requestRivers();
  }

  // ---------- 内部 ----------

  private readonly advanceStroke = (now: number) => {
    const { stroke } = this;
    const { tool } = this.state;
    if (!stroke || tool === 'look') return;
    if (tool !== 'push') {
      const seconds = MathUtils.clamp((now - stroke.time) / 1000, 0, 0.12);
      this.brush(tool, stroke.at, seconds);
      // 捏得太陡就往下塌
      if (tool !== 'smooth') relax(this.terrain, 2);
      this.present();
    }
    stroke.time = now;
    this.scene.setBrush(stroke.at, this.brushRadius());
    this.strokeHandle = requestAnimationFrame(this.advanceStroke);
  };

  private brush(
    tool: BrushTool,
    at: GridPoint,
    amount: number,
    moveX = 0,
    moveY = 0
  ) {
    const radius = this.brushRadius();
    applyBrush(this.terrain, this.fresh, {
      tool,
      ...at,
      radius,
      amount,
      moveX,
      moveY,
    });
    // 捏过的地方原来的河不作数了
    const { size, rivers } = this;
    const top = Math.max(0, Math.floor(at.y - radius));
    const bottom = Math.min(size - 1, Math.ceil(at.y + radius));
    for (let row = top; row <= bottom; row++) {
      const half = Math.sqrt(Math.max(0, radius ** 2 - (row - at.y) ** 2)) * 0.9;
      rivers.fill(
        0,
        row * size + Math.max(0, Math.round(at.x - half)),
        row * size + Math.min(size, Math.round(at.x + half))
      );
    }
  }

  private brushRadius(): number {
    return this.size * (0.025 + 0.125 * this.state.brushSize);
  }

  private startRain() {
    if (!this.state.ready || this.state.raining || this.state.stats.landRatio === 0) {
      return;
    }
    this.endStroke();
    this.rainStart = { drops: this.drops, fresh: this.fresh.slice() };
    this.batch = 0;
    this.requestId++;
    this.send({
      type: 'rain',
      id: this.requestId,
      terrain: this.terrain,
      fresh: this.fresh.some(value => value > 0) ? this.fresh : null,
      seed: Math.floor(Math.random() * 1e9),
    });
    this.scene.setBrush(null);
    this.scene.setRaining(true);
    this.update({
      raining: true,
      rainProgress: 0,
      tool: 'look',
      untouched: false,
    });
  }

  private stopRain() {
    if (!this.state.raining) return;
    clearTimeout(this.stepTimer);
    this.requestId++;
    this.rainStart = null;
    this.scene.setRaining(false);
    if (this.batch % RECORD_EVERY !== 0) this.commit();
    this.update({ raining: false });
  }

  private readonly handleMessage = ({ data }: MessageEvent<WorkerResponse>) => {
    if (data.id !== this.requestId || this.disposed) return;
    if (data.type === 'rivers') {
      this.rivers = data.rivers;
      this.largestBasin = data.largestBasin;
      const snapshot = this.riversFor;
      this.riversFor = null;
      if (snapshot) {
        snapshot.rivers = data.rivers.slice();
        snapshot.largestBasin = data.largestBasin;
        this.scheduleSave();
      }
      this.present();
      return;
    }

    if (!this.rainStart) return;
    const { step } = data;
    const received = performance.now();
    this.batch = step.batch;
    this.terrain = { size: this.size, heights: step.heights };
    this.rivers = step.rivers;
    this.largestBasin = step.largestBasin;
    this.drops =
      this.rainStart.drops +
      Math.round((dropsPerRain(this.size) * step.batch) / RAIN_BATCHES);
    const left = Math.max(0, 1 - step.batch / FRESH_BATCHES);
    this.fresh = this.rainStart.fresh.map(value => value * left);
    this.present();
    this.update({ rainProgress: step.batch / RAIN_BATCHES });
    if (step.batch % RECORD_EVERY === 0) this.commit();

    if (step.batch === RAIN_BATCHES) {
      this.stopRain();
      return;
    }
    const { id } = data;
    this.stepTimer = window.setTimeout(
      () => this.send({ type: 'next', id }),
      Math.max(0, STEP_INTERVAL - (performance.now() - received))
    );
  };

  private requestRivers() {
    this.requestId++;
    this.riversFor = this.history.snapshots[this.history.index];
    this.send({ type: 'rivers', id: this.requestId, terrain: this.terrain });
  }

  private send(message: WorkerRequest) {
    this.worker.postMessage(message);
  }

  private async restore() {
    const saved = await loadIsland();
    if (this.disposed) return;
    if (saved) {
      const { size } = saved;
      const heights = resample(toTerrain(saved).heights, size, this.size);
      this.terrain = { size: this.size, heights };
      this.rivers = resample(saved.rivers, size, this.size).slice();
      this.fresh = saved.fresh
        ? resample(saved.fresh, size, this.size).slice()
        : new Uint8Array(this.size ** 2);
      this.drops = saved.drops;
      this.largestBasin = saved.largestBasin;
    } else {
      this.terrain = generateIsland(this.size, Math.floor(Math.random() * 1e9));
      this.fresh.fill(255);
    }
    this.commit(false);
    this.present();
    this.update({ ready: true, untouched: !saved });
  }

  private replace(terrain: Terrain) {
    if (!this.state.ready) return;
    this.endStroke();
    this.stopRain();
    this.requestId++;
    this.terrain = terrain;
    this.rivers = new Uint8Array(this.size ** 2);
    this.fresh = new Uint8Array(this.size ** 2).fill(255);
    this.drops = 0;
    this.largestBasin = 0;
    this.commit();
    this.present();
  }

  private show(snapshot: Snapshot) {
    this.requestId++;
    this.terrain = toTerrain(snapshot);
    this.rivers = snapshot.rivers.slice();
    this.fresh = snapshot.fresh?.slice() ?? new Uint8Array(this.size ** 2);
    this.drops = snapshot.drops;
    this.largestBasin = snapshot.largestBasin;
    this.present();
  }

  /** 把现在的样子记进时间线 */
  private commit(save = true) {
    this.history = record(this.history, {
      size: this.size,
      heights: packHeights(this.terrain.heights),
      rivers: this.rivers.slice(),
      fresh: this.fresh.some(value => value > 0) ? this.fresh.slice() : null,
      drops: this.drops,
      largestBasin: this.largestBasin,
    });
    if (save) this.scheduleSave();
    this.syncTimeline();
  }

  /** 让画面和数字跟上当前地形 */
  private present() {
    // 树跟着雨长出来，半场雨长满
    const growth = Math.min(1, this.drops / (dropsPerRain(this.size) * 0.5));
    this.scene.setTerrain(this.terrain, this.rivers, growth);
    this.syncTimeline();
  }

  private syncTimeline() {
    this.update({
      stats: measure(this.terrain),
      drops: this.drops,
      largestBasin: this.largestBasin,
      step: this.history.index,
      steps: this.history.snapshots.length,
    });
  }

  private scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flushSave(), SAVE_DELAY);
  }

  private flushSave() {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    const snapshot = this.history.snapshots[this.history.index];
    if (snapshot) void saveIsland(snapshot);
  }

  private readonly handleVisibility = () => {
    if (document.visibilityState === 'hidden') this.flushSave();
  };

  private update(patch: Partial<IslandState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }
}
