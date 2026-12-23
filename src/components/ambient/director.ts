import type { Coordinates, MoonPosition, SunPosition } from '@/types/geography';
import type { CityTimeData } from '@/types/time';
import type { GlobeScene } from '@components/visualization/globe/GlobeScene';
import {
  planShot,
  type ShotPlan,
} from '@components/visualization/globe/shots';
import {
  SHOT_SECONDS,
  isMoonShot,
  playlist,
  type AmbientConfig,
  type ShotKind,
} from './config';

/** 盖上黑、换镜头、再揭开 */
const COVER_MS = 900;
/** 用户动了鼠标，要快点让出来 */
const EXIT_MS = 220;
const EVENT_SECONDS = 24;
const SPIN_SECONDS = 18;
/** 只放月亮时，最多黑屏等月面图这么久，再久就先放地球 */
const MOON_PATIENCE_MS = 2500;

export interface AmbientContext {
  config: AmbientConfig;
  cities: CityTimeData[];
  baseCityId: string | null;
  home: Coordinates;
  isNight: boolean;
  /** 基准时间的小时和分钟 */
  hour: number;
  minute: number;
  sun: SunPosition;
  moon: MoonPosition;
}

export type AmbientEvent =
  | { type: 'sunrise' | 'sunset'; cityId: string }
  | { type: 'hour' };

export interface ActiveShot {
  id: number;
  plan: ShotPlan;
  cityId: string | null;
  event: AmbientEvent | null;
}

export interface AmbientView {
  shot: ActiveShot | null;
  covered: boolean;
}

interface Request {
  kind: ShotKind;
  cityId?: string;
  event?: AmbientEvent;
}

/** 按顺序找下一个镜头；current 不在列表里时从头开始 */
export const nextKind = (
  kinds: readonly ShotKind[],
  current: ShotKind | null
): ShotKind =>
  kinds[(current ? kinds.indexOf(current) + 1 : 0) % kinds.length];

/** 对比前后两次的昼夜，找出刚刚日出或日落的城市 */
export const findSunEvents = (
  before: ReadonlyMap<string, boolean>,
  cities: ReadonlyArray<Pick<CityTimeData, 'id' | 'isDaytime'>>
): AmbientEvent[] =>
  cities.flatMap(({ id, isDaytime }) => {
    const previous = before.get(id);
    if (previous === undefined || previous === isDaytime) return [];
    return [{ type: isDaytime ? 'sunrise' : 'sunset', cityId: id } as const];
  });

/**
 * 锁屏的排片：轮流放镜头，遇到日出日落和整点时插播。
 * 只管"放什么、什么时候换"，画面由 GlobeScene 出，文字由 AmbientStage 出。
 */
export class AmbientDirector {
  private context: AmbientContext;
  private view: AmbientView = { shot: null, covered: false };
  private running = false;
  private timer = 0;
  private shotId = 0;
  private cityIndex = 0;
  /** 上一个正常轮到的镜头，插播不算 */
  private lastKind: ShotKind | null = null;
  private queue: Request[] = [];
  private moon: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private moonWaitUntil = 0;
  /** 盖着黑，等月面图 */
  private waiting = false;
  private daylight = new Map<string, boolean>();
  private hour: number | null = null;

  constructor(
    private readonly scene: GlobeScene,
    context: AmbientContext,
    private readonly options: {
      onView: (view: AmbientView) => void;
      /** 完全退出、画面已经还给用户 */
      onStopped: () => void;
      label: () => HTMLElement | null;
      finest: boolean;
    }
  ) {
    this.context = context;
  }

  start(first?: ShotKind) {
    if (this.running) return;
    this.running = true;
    this.remember();
    this.applyOptions();
    this.cityIndex = Math.floor(Math.random() * 100);
    this.prepareMoon();
    this.advance(first ? { kind: first } : undefined);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.queue = [];
    clearTimeout(this.timer);
    this.emit({ covered: true });
    this.timer = window.setTimeout(() => {
      this.scene.setAmbient(null);
      this.emit({ shot: null, covered: false });
      this.options.onStopped();
    }, EXIT_MS);
  }

  dispose() {
    this.running = false;
    clearTimeout(this.timer);
  }

  /** 每秒一次：时间、城市或配置变了 */
  update(context: AmbientContext) {
    const { config } = this.context;
    this.context = context;
    if (!this.running) return;

    this.collectEvents();
    if (config !== context.config) {
      this.applyOptions();
      // 换镜头的快慢改了，正在放的这个也按新的来
      if (config.pace !== context.config.pace) this.advance();
    }
    this.prepareMoon();

    if (this.waiting && this.available().length > 0) {
      this.advance();
      return;
    }

    // 天黑、天亮或取消勾选后，正在放的镜头可能已经不在列表里
    const { shot } = this.view;
    if (
      shot &&
      !shot.event &&
      !this.view.covered &&
      !this.available().includes(shot.plan.kind)
    ) {
      this.advance();
    }
  }

  /** 马上换到某个镜头，设置面板预览用 */
  play(request: Request) {
    if (this.running) this.advance(request);
  }

  playEvent(event: AmbientEvent) {
    this.play(this.requestFor(event));
  }

  // ---------- 内部 ----------

  private emit(change: Partial<AmbientView>) {
    this.view = { ...this.view, ...change };
    this.options.onView(this.view);
  }

  private applyOptions() {
    const { quality, events } = this.context.config;
    this.scene.setAmbientOptions({
      saver: quality === 'saver',
      meteors: events.includes('meteor'),
      finest: this.options.finest,
    });
  }

  private remember() {
    this.daylight = new Map(
      this.context.cities.map(city => [city.id, city.isDaytime])
    );
    this.hour = this.context.hour;
  }

  private collectEvents() {
    const { config, cities, hour, minute } = this.context;
    const events: AmbientEvent[] = [];
    if (config.events.includes('sun')) {
      events.push(...findSunEvents(this.daylight, cities));
    }
    // 电脑睡醒或切换基准后可能跳过好几个小时，只认真正的整点
    if (config.events.includes('hour') && hour !== this.hour && minute === 0) {
      events.push({ type: 'hour' });
    }
    this.remember();
    if (events.length === 0) return;

    this.queue.push(...events.map(event => this.requestFor(event)));
    // 正在插播时排队，否则马上放
    if (!this.view.shot?.event && !this.view.covered) this.advance();
  }

  private requestFor(event: AmbientEvent): Request {
    return event.type === 'hour'
      ? { kind: 'far', event }
      : { kind: 'city', cityId: event.cityId, event };
  }

  private prepareMoon() {
    if (this.moon !== 'idle') return;
    const { config } = this.context;
    if (!config.shots.some(isMoonShot)) return;
    // 白天用不上就先不下载
    if (!playlist(config, this.context.isNight).some(isMoonShot)) return;
    this.moon = 'loading';
    this.moonWaitUntil = performance.now() + MOON_PATIENCE_MS;
    void this.scene.prepareMoon().then(ready => {
      this.moon = ready ? 'ready' : 'failed';
      if (this.running && this.waiting) this.advance();
    });
  }

  /** 现在就能放的镜头；空数组表示要等月面图 */
  private available(): ShotKind[] {
    const { config, isNight, cities } = this.context;
    const kinds = playlist(config, isNight).filter(
      kind => kind !== 'city' || cities.length > 0
    );
    if (this.moon === 'ready') return kinds.length > 0 ? kinds : ['far'];
    const earth = kinds.filter(kind => !isMoonShot(kind));
    if (earth.length > 0) return earth;
    const waiting =
      this.moon === 'loading' && performance.now() < this.moonWaitUntil;
    return waiting ? [] : ['far'];
  }

  private advance(request?: Request) {
    clearTimeout(this.timer);
    this.waiting = false;
    this.emit({ covered: true });
    this.timer = window.setTimeout(() => {
      const next = request ?? this.queue.shift() ?? this.pick();
      if (next) this.show(next);
      else this.waiting = true;
    }, COVER_MS);
  }

  private pick(): Request | null {
    const kinds = this.available();
    if (kinds.length === 0) return null;
    const { lastKind } = this;
    // 不换镜头时，插播完回到原来那个
    const stay =
      this.context.config.pace === 'still' &&
      lastKind !== null &&
      kinds.includes(lastKind);
    return { kind: stay ? lastKind : nextKind(kinds, lastKind) };
  }

  private show(request: Request) {
    const { cityId, event } = request;
    let { kind } = request;
    const { cities, home, sun, moon, config } = this.context;
    if (isMoonShot(kind) && this.moon !== 'ready') {
      // 预览时点了月亮镜头，图还没到
      this.prepareMoon();
      if (this.moon === 'loading') {
        this.queue.unshift(request);
        this.waiting = true;
        return;
      }
      kind = 'far';
    }

    const city =
      kind === 'city'
        ? cities.find(item => item.id === cityId) ??
          cities[this.cityIndex++ % cities.length]
        : undefined;
    const plan = planShot(kind, {
      sun,
      moon,
      home,
      city,
      seed: Math.random(),
    });
    if (!event) this.lastKind = kind;
    const spin = event?.type === 'hour';
    const seconds = spin
      ? SPIN_SECONDS
      : event
        ? EVENT_SECONDS
        : SHOT_SECONDS[config.pace];
    const loop = config.pace === 'still' && !event;

    const shot: ActiveShot = {
      id: ++this.shotId,
      plan,
      cityId: city?.id ?? null,
      event: event ?? null,
    };
    // 先让标签元素出现在页面上，再交给场景定位
    this.emit({ shot, covered: false });
    this.scene.setAmbient({
      plan,
      seconds,
      loop,
      spin,
      label: this.options.label(),
    });
    if (!loop) {
      this.timer = window.setTimeout(
        () => this.advance(),
        seconds * 1000 - COVER_MS
      );
    }
  }
}
