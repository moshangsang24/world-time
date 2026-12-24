import {
  CanvasTexture,
  Group,
  ImageBitmapLoader,
  LinearFilter,
  LinearMipmapLinearFilter,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NoColorSpace,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  Texture,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from 'three';
import dayUrl from '@/assets/textures/earth-day.webp';
import dayFinestUrl from '@/assets/textures/earth-day-8k.webp';
import daySmallUrl from '@/assets/textures/earth-day-small.webp';
import cloudsUrl from '@/assets/textures/earth-clouds.webp';
import cloudsSmallUrl from '@/assets/textures/earth-clouds-small.webp';
import lightsUrl from '@/assets/textures/earth-lights.webp';
import lightsSmallUrl from '@/assets/textures/earth-lights-small.webp';
import reliefUrl from '@/assets/textures/earth-relief.webp';
import waterUrl from '@/assets/textures/earth-water.webp';
import moonUrl from '@/assets/textures/moon-small.webp';
import moonDetailUrl from '@/assets/textures/moon.webp';
import moonSlopesUrl from '@/assets/textures/moon-slopes.webp';
import type { MoonPosition, SunPosition } from '@/types/geography';
import type { GlobeMode } from '@store/visualizationStore';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { BACKGROUND, FIELD_OF_VIEW, earthFitDistance } from './framing';
import { MathUtils } from '@utils/mathUtils';
import {
  EARTH_FRAME,
  blendViews,
  anglesToDirection,
  directionToAngles,
  eclipticFrame,
  interpolateMoon,
  interpolateSun,
  isOccluded,
  lunarFrame,
  moonDirection,
  moonVisibility,
  sunDirection,
  vernalEquinoxLongitude,
  viewQuaternion,
  type Frame,
  type ViewAngles,
} from './astronomy';
import {
  ATMOSPHERE_RADIUS,
  createAtmosphereMaterial,
  createEarthMaterial,
} from './earthMaterial';
import { fitViewport } from '../map2d/projection';
import {
  MOON_DISTANCE,
  MOON_FOCUS_DISTANCE,
  MOON_RADIUS,
  MOON_SLOPE_SCALE,
  createMoonMaterial,
} from './moonMaterial';
import { flatHeight, morphPose, morphStage, rollBetween } from './morph';
import { describeCamera, poseShot, type ShotPlan, type Sky } from './shots';
import { isMoonShot } from '@components/ambient/config';
import { labelOffset, layoutLabels, type LabelItem, type LabelSide } from './labelLayout';
import {
  createAxis,
  createBasePointer,
  createEarthGrid,
  createHourRing,
  createMeteor,
  createStars,
  createSun,
  setOpacity,
} from './sceneObjects';

/** 画在地球上方的 HTML 标记；element 的左上角对准锚点，chip 是可避让的标签 */
export interface GlobeMarker {
  id: string;
  anchor:
    | { latitude: number; longitude: number; radius?: number }
    | 'sun'
    | 'moon';
  element: HTMLElement;
  chip: HTMLElement | null;
  priority: number;
  required?: boolean;
}

/** 锁屏时正在放的镜头 */
export interface AmbientShot {
  plan: ShotPlan;
  seconds: number;
  /** 放完后来回移动，不停在终点 */
  loop: boolean;
  /** 途中让太阳绕一整圈，看完一天 */
  spin: boolean;
  /** 跟着 plan.target 走的标签 */
  label: HTMLElement | null;
}

export interface AmbientOptions {
  /** 降低帧率和分辨率 */
  saver: boolean;
  meteors: boolean;
  /** 低空镜头离得近，电脑上换 8K 图 */
  finest: boolean;
}

interface GlobeSceneOptions {
  onReady: () => void;
  onError: (reason: string) => void;
  /** 变形结束：停在平面地图或地球 */
  onMorphEnd: (shape: 'map' | 'globe') => void;
}

const MIN_ZOOM = 0.42;
const MAX_ZOOM = 1.7;
const MAX_ELEVATION = 86;
/** 太空视角的默认机位：太阳在画面左侧，略从上方俯视 */
const SPACE_HOME: ViewAngles = { azimuth: 80, elevation: 16 };
/** 两个月球视角的默认机位都正对着轴线 */
const MOON_HOME: ViewAngles = { azimuth: 0, elevation: 0 };
/** "找月亮"时月球与镜头的夹角：在地球侧后方，刚好露在边上 */
const FIND_MOON_ANGLE = 122;
const FLY_DURATION = 900;
const MODE_DURATION = 1300;
/** 平面地图卷成地球的时长 */
const MORPH_DURATION = 1700;
/** 太阳位置追上目标的时间常数（毫秒） */
const SUN_SMOOTHING = 110;
const RADIANS = Math.PI / 180;
/** 云淡入淡出的时长 */
const CLOUD_FADE = 900;
/** 放大到这个程度就换更清晰的地球图 */
const DETAIL_ZOOM = 0.85;
/** 平时最近看到 0.05；锁屏的低空镜头离地面更近 */
const NEAR = 0.05;
const AMBIENT_NEAR = 0.01;
/** 省电时两帧至少隔多久（毫秒），约 20 帧 */
const SAVER_INTERVAL = 47;
const METEOR_SECONDS = 1.1;
const METEOR_DEPTH = 40;
/** 两颗流星隔多久（秒） */
const METEOR_GAP: [number, number] = [90, 260];
const SUN_SIZE = 16;

const easeInOut = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

const clampElevation = (elevation: number) =>
  MathUtils.clamp(elevation, -MAX_ELEVATION, MAX_ELEVATION);

/**
 * 用户主动开了省流量。不看 effectiveType：它按延迟估算，
 * 走 VPN 或网络一时慢就会报 3g，结果高清图一直不下。
 */
const prefersLessData = (): boolean => {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean };
  };
  return Boolean(connection?.saveData);
};

const loadInBackground = async (url: string): Promise<Texture> => {
  const bitmap = await new ImageBitmapLoader()
    .setOptions({
      // 位图上传时不能再翻转，解码时就翻好
      imageOrientation: 'flipY',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    })
    .loadAsync(url);
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
};

// Safari 没有 requestIdleCallback
const whenIdle = (callback: () => void) => {
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(callback, { timeout: 2000 });
  } else {
    setTimeout(callback, 600);
  }
};

/**
 * 3D 地球场景。只在时间、视角或标记变化时重绘，静止时不占用显卡。
 * React 只负责把状态推进来，见 Globe3D.tsx。
 */
export class GlobeScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, NEAR, 250);
  private readonly loader = new TextureLoader();
  private readonly reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches;

  private readonly sunVector = new Vector3(1, 0, 0);
  private readonly stars: Points;
  private readonly sun: Sprite;
  private readonly hourRing: Group;
  private readonly axis: Group;
  private moon: Mesh<SphereGeometry, ShaderMaterial> | null = null;
  private moonEnabled: boolean;
  private moonLoad: Promise<void> | null = null;
  private moonOpacity = 0;
  /** 0 月球在地球旁，1 月球被推远、成为主角 */
  private moonFocus = 0;
  private moonDetailLoad: Promise<void> | null = null;
  private moonDetailed = false;
  /** 镜头围着转的点 */
  private readonly target = new Vector3();
  private pendingMorph: (() => void) | null = null;
  private earthReady = false;
  private detailOnZoom = false;
  /** 4K 图换好之后 8K 图才能上，免得后到的 4K 把它盖掉 */
  private detail: Promise<unknown> = Promise.resolve();
  private finestRequested = false;
  private readonly coarsePointer = window.matchMedia('(pointer: coarse)')
    .matches;
  private cloudsEnabled: boolean;
  private cloudsRequested = false;
  private cloudAmount = 0;
  private displayedDrift: number;
  private targetDrift: number;
  private earthMaterial: ShaderMaterial | null = null;
  private atmosphereMaterial: ShaderMaterial | null = null;
  private basePointer: Group | null = null;

  private ambient: (AmbientShot & { startedAt: number }) | null = null;
  private ambientOptions: AmbientOptions = {
    saver: false,
    meteors: false,
    finest: false,
  };
  /** 锁屏"快转一天"时太阳额外转过的角度 */
  private sunSpin = 0;
  private meteor: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  private meteorPath: {
    from: Vector3;
    to: Vector3;
    startedAt: number;
  } | null = null;
  private nextMeteorAt = 0;

  private width = 1;
  private height = 1;
  private frameHandle: number | null = null;
  private lastFrameTime = 0;
  private disposed = false;

  private displayedSun: SunPosition;
  private targetSun: SunPosition;
  private displayedMoon: MoonPosition;
  private targetMoon: MoonPosition;

  private mode: GlobeMode;
  private zoom = 1;
  private home: ViewAngles = { azimuth: 0, elevation: 20 };
  private readonly views: Record<GlobeMode, ViewAngles>;
  private flight: {
    from: ViewAngles;
    to: ViewAngles;
    fromZoom: number;
    toZoom: number;
    startedAt: number;
  } | null = null;
  private modeChange: {
    from: Quaternion;
    fromMode: GlobeMode;
    fromTarget: Vector3;
    fromDistance: number;
    startedAt: number;
  } | null = null;
  /** 0 平面地图，1 地球 */
  private morph = 1;
  private morphTarget: 0 | 1 = 1;
  /** 变形途中收到的转向请求，变完再执行 */
  private pendingFlight: (() => void) | null = null;
  private pendingUpgrades: Array<() => void> = [];
  private inertia: { azimuth: number; elevation: number } | null = null;

  private markers: GlobeMarker[] = [];
  private chipSizes = new Map<string, { width: number; height: number }>();
  private labelSides = new Map<string, LabelSide>();

  constructor(
    container: HTMLElement,
    initial: {
      sun: SunPosition;
      moon: MoonPosition;
      mode: GlobeMode;
      home: ViewAngles;
      showMoon: boolean;
      showClouds: boolean;
      cloudDrift: number;
    },
    private readonly options: GlobeSceneOptions
  ) {
    // 浏览器不支持 WebGL 时这里会抛错，由调用方退回 2D
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: true, // 变形时要透出 2D 地图的底色
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setClearColor(BACKGROUND);
    this.renderer.domElement.className = 'absolute inset-0 block';
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.handleContextLost
    );
    container.prepend(this.renderer.domElement);

    this.displayedSun = initial.sun;
    this.targetSun = initial.sun;
    this.displayedMoon = initial.moon;
    this.targetMoon = initial.moon;
    this.mode = initial.mode;
    this.moonEnabled = initial.showMoon;
    this.cloudsEnabled = initial.showClouds;
    this.displayedDrift = initial.cloudDrift;
    this.targetDrift = initial.cloudDrift;
    this.views = {
      earth: { ...initial.home },
      space: { ...SPACE_HOME },
      moon: { ...MOON_HOME },
      'from-moon': { ...MOON_HOME },
    };
    this.home = initial.home;

    this.stars = createStars(this.renderer.getPixelRatio());
    this.sun = createSun();
    this.hourRing = createHourRing();
    this.axis = createAxis();
    this.scene.add(this.stars, this.sun, this.hourRing, this.axis);

    this.applySun();
    void this.loadEarth();
  }

  // ---------- 状态输入 ----------

  resize(width: number, height: number) {
    if (width === 0 || height === 0) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  setSky(sun: SunPosition, moon: MoonPosition, cloudDrift: number) {
    this.targetDrift = cloudDrift;
    this.targetSun = sun;
    this.targetMoon = moon;
    if (this.reducedMotion) {
      this.displayedSun = sun;
      this.displayedMoon = moon;
      this.displayedDrift = cloudDrift;
    }
    this.invalidate();
  }

  /** 打开时才下载月面贴图；关闭后留在显存里，再打开不用重新加载 */
  setMoonEnabled(enabled: boolean) {
    if (enabled === this.moonEnabled) return;
    this.moonEnabled = enabled;
    // 地球还没好时，由 loadEarth 接着加载
    if (enabled && this.earthMaterial) void this.loadMoon();
    this.invalidate();
  }

  setCloudsEnabled(enabled: boolean) {
    if (enabled === this.cloudsEnabled) return;
    this.cloudsEnabled = enabled;
    if (enabled && this.earthReady) void this.loadClouds();
    this.invalidate();
  }

  setMode(mode: GlobeMode) {
    if (mode === this.mode) return;
    this.settle();
    if (this.morph < 1) {
      this.mode = mode;
      this.invalidate();
      return;
    }
    this.modeChange = {
      from: this.camera.quaternion.clone(),
      fromMode: this.mode,
      fromTarget: this.target.clone(),
      fromDistance: this.camera.position.distanceTo(this.target),
      startedAt: performance.now(),
    };
    // 两个主角大小不同，缩放不能沿用
    if ((mode === 'moon') !== (this.mode === 'moon')) this.zoom = 1;
    this.mode = mode;
    // 每次进来都从正面看起，不停在上次转到的背面
    if (this.isLunarMode()) this.views[mode] = { ...MOON_HOME };
    if (mode === 'moon') void this.loadMoonDetail();
    this.invalidate();
  }

  setMarkers(markers: GlobeMarker[]) {
    this.markers = markers;
    this.chipSizes = new Map(
      markers.flatMap(({ id, chip }) =>
        chip
          ? [[id, { width: chip.offsetWidth, height: chip.offsetHeight }]]
          : []
      )
    );
    this.invalidate();
  }

  /** 基准城市：决定指针位置和"回到初始视角"的朝向 */
  setHome(
    home: ViewAngles,
    pointer: { latitude: number; longitude: number } | null
  ) {
    this.home = home;
    if (this.basePointer) {
      this.scene.remove(this.basePointer);
      disposeObject(this.basePointer);
      this.basePointer = null;
    }
    if (pointer) {
      this.basePointer = createBasePointer(pointer.latitude, pointer.longitude);
      this.scene.add(this.basePointer);
    }
    this.invalidate();
  }

  // ---------- 锁屏 ----------

  /**
   * 换到锁屏镜头；null 回到用户自己的视角（原样保留，没有动过）。
   * 期间连续重绘，忽略拖动和缩放。换镜头是硬切，由外面盖一层黑来过渡。
   */
  setAmbient(shot: AmbientShot | null) {
    if (shot) {
      this.settle();
      this.ambient = { ...shot, startedAt: performance.now() };
      this.camera.near = AMBIENT_NEAR;
      if (this.ambientOptions.finest) void this.loadFinestEarth();
    } else {
      if (!this.ambient) return;
      this.ambient = null;
      this.sunSpin = 0;
      this.setHaze(0, 0, SUN_SIZE);
      this.camera.near = NEAR;
      this.camera.fov = FIELD_OF_VIEW;
      this.camera.clearViewOffset();
      this.camera.updateProjectionMatrix();
      if (this.meteor) this.meteor.visible = false;
      this.meteorPath = null;
      this.applySun();
    }
    this.applyPixelRatio();
    this.invalidate();
  }

  setAmbientOptions(options: AmbientOptions) {
    if (options.meteors && !this.ambientOptions.meteors) this.scheduleMeteor();
    this.ambientOptions = options;
    this.applyPixelRatio();
  }

  /** 下载月亮镜头要用的贴图，不影响"月亮"开关。失败返回 false */
  async prepareMoon(): Promise<boolean> {
    // 首屏的地球优先
    if (!this.earthReady) return false;
    await this.loadMoon();
    await this.loadMoonDetail();
    return this.moonDetailed && !this.disposed;
  }

  launchMeteor() {
    this.meteor ??= createMeteor();
    if (!this.meteor.parent) this.scene.add(this.meteor);
    // 从画面上方斜着往下划；低处被地球挡住
    const direction = Math.random() < 0.5 ? 1 : -1;
    const x = MathUtils.randomRange(0.05, 0.6) * -direction;
    const y = MathUtils.randomRange(0.55, 0.95);
    this.meteorPath = {
      from: new Vector3(x, y, 0),
      to: new Vector3(x + direction * 0.75, y - 0.42, 0),
      startedAt: performance.now(),
    };
    this.scheduleMeteor();
  }

  /** 给锁屏"仪表"用；不在锁屏时返回 null */
  describeAmbient() {
    return this.ambient
      ? describeCamera(
          this.ambient.plan.kind,
          this.camera.position,
          this.sky()
        )
      : null;
  }

  /** 场景自己的画布，锁屏时在上面加色调 */
  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private sky(): Sky {
    return { sun: this.displayedSun, moon: this.displayedMoon };
  }

  private pixelRatio(): number {
    const ratio = window.devicePixelRatio || 1;
    if (this.ambient && this.ambientOptions.saver) return Math.min(ratio, 1);
    return Math.min(ratio, this.coarsePointer ? 1.75 : 2);
  }

  private applyPixelRatio() {
    if (this.renderer.getPixelRatio() !== this.pixelRatio()) {
      this.renderer.setPixelRatio(this.pixelRatio());
    }
  }

  private setHaze(haze: number, warmth: number, sunSize: number) {
    if (this.atmosphereMaterial) {
      this.atmosphereMaterial.uniforms.haze.value = haze;
      this.atmosphereMaterial.uniforms.warmth.value = warmth;
    }
    this.sun.scale.setScalar(sunSize);
  }

  private scheduleMeteor() {
    this.nextMeteorAt =
      performance.now() + MathUtils.randomRange(...METEOR_GAP) * 1000;
  }

  private updateAmbientCamera(shot: NonNullable<typeof this.ambient>, now: number) {
    const elapsed = (now - shot.startedAt) / 1000 / shot.seconds;
    let t = MathUtils.clamp(elapsed, 0, 1);
    if (this.reducedMotion) t = 0.5;
    else if (shot.loop) t = 0.5 - 0.5 * Math.cos(elapsed * Math.PI);
    this.sunSpin =
      shot.spin && !this.reducedMotion
        ? -360 * MathUtils.smoothstep(0.1, 0.9, t)
        : 0;

    const pose = poseShot(shot.plan, t, this.camera.aspect, this.sky());
    this.camera.fov = pose.fieldOfView;
    this.camera.position.copy(pose.position);
    this.camera.quaternion.copy(pose.orientation);
    this.camera.setViewOffset(
      this.width,
      this.height,
      -pose.shiftX * this.width,
      -pose.shiftY * this.height,
      this.width,
      this.height
    );
    this.camera.updateMatrixWorld();
    this.setHaze(pose.haze, pose.warmth, pose.sunSize);

    const lunar = isMoonShot(shot.plan.kind);
    this.moonFocus = lunar ? 1 : 0;
    this.placeMoon();
    setOpacity(this.axis, 0);
    this.setRingOpacity(0);
    if (this.moon) {
      this.moonOpacity = lunar ? 1 : 0;
      this.moon.visible = lunar;
      this.moon.material.uniforms.opacity.value = this.moonOpacity;
      this.moon.material.depthWrite = true;
    }
    this.advanceMeteor(now, lunar);
  }

  private advanceMeteor(now: number, lunar: boolean) {
    if (
      this.ambientOptions.meteors &&
      !this.meteorPath &&
      !this.reducedMotion &&
      now > this.nextMeteorAt
    ) {
      // 月球上没有大气，看不到流星
      if (lunar) this.scheduleMeteor();
      else this.launchMeteor();
    }
    if (!this.meteor) return;
    const path = this.meteorPath;
    const t = path ? (now - path.startedAt) / 1000 / METEOR_SECONDS : 1;
    this.meteor.visible = t < 1;
    if (!path || t >= 1) {
      this.meteorPath = null;
      return;
    }

    // 位置按画面比例给，放到远处，这样会被地球挡住
    const halfHeight =
      METEOR_DEPTH * Math.tan((this.camera.fov / 2) * RADIANS);
    const toCamera = ({ x, y }: Vector3) =>
      new Vector3(
        x * halfHeight * this.camera.aspect,
        y * halfHeight,
        -METEOR_DEPTH
      );
    const from = toCamera(path.from);
    const to = toCamera(path.to);
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    this.meteor.position
      .lerpVectors(from, to, t)
      .applyMatrix4(this.camera.matrixWorld);
    this.meteor.quaternion
      .copy(this.camera.quaternion)
      .multiply(
        new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle)
      );
    this.meteor.scale.setScalar(halfHeight);
    this.meteor.material.opacity = Math.sin(Math.PI * t) ** 0.7;
  }

  /** 锁屏时收起所有城市标记，只摆"到访城市"的标签 */
  private updateAmbientLabel({ plan, label }: AmbientShot) {
    for (const { element } of this.markers) element.style.visibility = 'hidden';
    if (!label || !plan.target) return;
    const { latitude, longitude } = plan.target;
    const point = CoordinateUtils.latLngToVector3(latitude, longitude, 1);
    const { x, y } = this.toScreen(point);
    label.style.visibility = isOccluded(point, this.camera.position)
      ? 'hidden'
      : 'visible';
    label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  // ---------- 平面地图 ↔ 地球 ----------

  /** 立刻摊平并画出第一帧，画面与 2D 地图重合。之后调用 morphTo('globe') */
  startFlat(map: HTMLCanvasElement) {
    this.finishFlight();
    this.setMapImage(map);
    this.morph = 0;
    this.morphTarget = 0;
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    this.renderFrame();
  }

  /** 从当前形状平滑变过去；途中可以随时改主意 */
  morphTo(shape: 'map' | 'globe', map?: HTMLCanvasElement) {
    this.pendingMorph = null;
    // 正从"看月亮"返回时，先回到地球再摊平
    if (this.modeChange?.fromMode === 'moon' && this.morph === 1) {
      if (shape === 'map') {
        this.pendingMorph = () => this.morphTo(shape, map);
      }
      return;
    }
    if (map) this.setMapImage(map);
    this.finishFlight();
    this.modeChange = null;
    this.morphTarget = shape === 'globe' ? 1 : 0;
    this.invalidate();
  }

  /** 正在飞向某地时直接当作已经到达，变形以那里为终点 */
  private finishFlight() {
    if (this.flight) {
      this.views[this.mode] = { ...this.flight.to };
      this.zoom = this.flight.toZoom;
    }
    this.settle();
  }

  private setMapImage(map: HTMLCanvasElement) {
    if (!this.earthMaterial) return;
    const texture = new CanvasTexture(map);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    const slot = this.earthMaterial.uniforms.mapTexture;
    (slot.value as Texture).dispose();
    slot.value = texture;
  }

  /** 返回是否还在变形 */
  private advanceMorph(elapsed: number): boolean {
    if (this.morph !== this.morphTarget) {
      const step = elapsed / MORPH_DURATION;
      this.morph =
        this.morphTarget === 1
          ? Math.min(1, this.morph + step)
          : Math.max(0, this.morph - step);
    }

    const { curvature, mapMix, space, reveal } = morphStage(this.morph);
    this.renderer.setClearColor(BACKGROUND, space);
    if (this.earthMaterial) {
      const { uniforms } = this.earthMaterial;
      uniforms.curvature.value = curvature;
      uniforms.mapMix.value = mapMix;
      uniforms.reveal.value = reveal;
    }
    if (this.atmosphereMaterial) {
      this.atmosphereMaterial.uniforms.reveal.value = reveal;
      this.atmosphereMaterial.visible = reveal > 0;
    }
    setOpacity(this.stars, space);
    setOpacity(this.sun, reveal);

    return this.morph !== this.morphTarget;
  }

  // ---------- 视角 ----------

  /** 平滑转到某地。太空视角下只绕黄道转，不改变俯仰；两个月球视角都不转 */
  flyTo(latitude: number, longitude: number) {
    if (this.isLunarMode()) return;
    if (this.mode === 'earth') {
      this.startFlight({
        azimuth: longitude,
        elevation: clampElevation(latitude * 0.8),
      });
      return;
    }
    const { azimuth } = directionToAngles(
      CoordinateUtils.latLngToVector3(latitude, longitude, 1),
      this.currentFrame()
    );
    this.startFlight({ azimuth, elevation: this.views.space.elevation });
  }

  flyHome() {
    const homes = {
      earth: this.home,
      space: SPACE_HOME,
      moon: MOON_HOME,
      'from-moon': MOON_HOME,
    };
    this.startFlight(homes[this.mode], 1);
  }

  /** 转到能看见月球的角度：让它出现在地球侧后方，左右两侧选转得少的 */
  flyToMoon() {
    if (this.isLunarMode()) return;
    const moon = directionToAngles(
      moonDirection(this.targetMoon),
      this.currentFrame()
    );
    const current = this.views[this.mode];
    const [azimuth] = [FIND_MOON_ANGLE, -FIND_MOON_ANGLE]
      .map(angle => MathUtils.normalizeAngle(moon.azimuth + angle))
      .sort(
        (a, b) =>
          Math.abs(MathUtils.angleDifference(current.azimuth, a)) -
          Math.abs(MathUtils.angleDifference(current.azimuth, b))
      );

    // 窄屏时拉远一些，保证月球在画面内
    const halfWidth =
      this.fitDistance() *
      Math.tan((FIELD_OF_VIEW / 2) * RADIANS) *
      this.camera.aspect;
    this.startFlight(
      { azimuth, elevation: 10 },
      MathUtils.clamp(2.25 / halfWidth, 1, MAX_ZOOM)
    );
  }

  /** 按屏幕像素拖动，手指下的地表跟着手指走 */
  dragBy(dx: number, dy: number) {
    if (this.morph < 1 || this.ambient) return;
    this.settle();
    const degrees = this.degreesPerPixel();
    this.rotate(-dx * degrees, dy * degrees);
    this.invalidate();
  }

  /** 松手后按最后的速度（像素/毫秒）继续滑行一小段 */
  release(velocityX: number, velocityY: number) {
    if (this.morph < 1 || this.ambient) return;
    if (this.reducedMotion || Math.hypot(velocityX, velocityY) < 0.08) return;
    const degrees = this.degreesPerPixel();
    this.inertia = {
      azimuth: -velocityX * degrees,
      elevation: velocityY * degrees,
    };
    this.invalidate();
  }

  zoomBy(factor: number) {
    if (this.morph < 1 || this.ambient) return;
    this.flight = null;
    this.zoom = MathUtils.clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (this.zoom < DETAIL_ZOOM && this.mode !== 'moon') {
      if (this.detailOnZoom) this.loadEarthDetail();
      else void this.loadFinestEarth();
    }
    this.invalidate();
  }

  /** 停止正在进行的转动 */
  settle() {
    this.flight = null;
    this.inertia = null;
  }

  /** 离屏幕坐标（相对容器）最近的可见标记 */
  markerAt(x: number, y: number, radius: number): string | null {
    let nearest: string | null = null;
    let nearestDistance = radius;
    for (const marker of this.markers) {
      if (typeof marker.anchor === 'string' || !marker.chip) continue;
      const point = this.markerPosition(marker);
      if (isOccluded(point, this.camera.position)) continue;
      const screen = this.toScreen(point);
      const distance = Math.hypot(screen.x - x, screen.y - y);
      if (distance < nearestDistance) {
        nearest = marker.id;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  dispose() {
    this.disposed = true;
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    disposeObject(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
  }

  // ---------- 内部 ----------

  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    this.options.onError('显卡上下文丢失');
  };

  /** 先用小图尽快显示出来，再换成大图 */
  private async loadEarth() {
    try {
      const [day, lights, relief, water] = await Promise.all([
        this.loadTexture(daySmallUrl, true),
        this.loadTexture(lightsSmallUrl),
        this.loadTexture(reliefUrl),
        this.loadTexture(waterUrl),
      ]);
      if (this.disposed) {
        [day, lights, relief, water].forEach(texture => texture.dispose());
        return;
      }

      this.earthMaterial = createEarthMaterial(
        { day, lights, relief, water },
        this.sunVector
      );
      this.atmosphereMaterial = createAtmosphereMaterial(this.sunVector);
      const earth = new Mesh(createEarthGrid(), this.earthMaterial);
      // 顶点在着色器里移动，three 算不出包围球
      earth.frustumCulled = false;
      this.scene.add(
        earth,
        new Mesh(
          new SphereGeometry(ATMOSPHERE_RADIUS, 96, 64),
          this.atmosphereMaterial
        )
      );
      // 能并行编译着色器时先在后台编译，页面不会卡住
      if (this.renderer.extensions.has('KHR_parallel_shader_compile')) {
        await this.renderer.compileAsync(this.scene, this.camera);
      }
      if (this.disposed) return;
      // 第一帧画好了才通知外面换上
      this.earthReady = true;
      this.lastFrameTime = performance.now();
      this.renderFrame();
      this.options.onReady();
      if (this.moonEnabled) void this.loadMoon();
    } catch {
      if (!this.disposed) this.options.onError('地球贴图加载失败');
      return;
    }

    // 高清图占下载量的一半，不和首屏抢；开了省流量时等放大了再说
    if (prefersLessData()) this.detailOnZoom = true;
    else {
      whenIdle(() => {
        this.loadEarthDetail();
        if (this.cloudsEnabled) void this.loadClouds();
      });
    }
  }

  private loadEarthDetail() {
    this.detailOnZoom = false;
    if (this.disposed) return;
    if (this.renderer.capabilities.maxTextureSize < 4096) return;
    // 大图加载失败不影响使用，继续用小图
    this.detail = Promise.all([
      this.upgradeTexture('dayMap', dayUrl, true),
      this.upgradeTexture('lightsMap', lightsUrl),
    ]);
  }

  /** 凑近看时换成 8K 图。约 1.8 MB、占近 200 MB 显存，手机不用 */
  private async loadFinestEarth() {
    if (this.finestRequested || this.coarsePointer || prefersLessData()) return;
    if (this.renderer.capabilities.maxTextureSize < 8192) return;
    this.finestRequested = true;
    await this.detail;
    await this.upgradeTexture('dayMap', dayFinestUrl, true, true);
  }

  /** 云不是必需的，加载失败就没有云 */
  private async loadClouds() {
    if (this.cloudsRequested || this.disposed) return;
    this.cloudsRequested = true;
    try {
      const texture = await this.loadTexture(
        this.coarsePointer ? cloudsSmallUrl : cloudsUrl
      );
      if (this.disposed || !this.earthMaterial) {
        texture.dispose();
        return;
      }
      this.earthMaterial.uniforms.cloudMap.value = texture;
      this.invalidate();
    } catch {
      // 重新打开开关时再试
      this.cloudsRequested = false;
    }
  }

  /** 返回是否还在淡入淡出或追赶时间 */
  private advanceClouds(elapsed: number): boolean {
    if (!this.earthMaterial) return false;
    const { uniforms } = this.earthMaterial;
    const loaded = uniforms.cloudMap.value !== null;
    const goal = this.cloudsEnabled && loaded ? 1 : 0;
    const step = this.reducedMotion ? 1 : elapsed / CLOUD_FADE;
    this.cloudAmount += MathUtils.clamp(goal - this.cloudAmount, -step, step);
    uniforms.cloudAmount.value = this.cloudAmount;

    // 走近的那一边：差 0.9 圈就倒着走 0.1 圈
    let gap = this.targetDrift - this.displayedDrift;
    gap -= Math.round(gap);
    const drifting = Math.abs(gap) > 5e-5;
    this.displayedDrift = drifting
      ? this.displayedDrift + gap * (1 - Math.exp(-elapsed / SUN_SMOOTHING))
      : this.targetDrift;
    uniforms.cloudDrift.value = this.displayedDrift;
    return this.cloudAmount !== goal || (drifting && this.cloudAmount > 0);
  }

  /** 月球不是必需的，加载失败就不显示；重新打开开关时再试 */
  private loadMoon(): Promise<void> {
    this.moonLoad ??= this.fetchMoon().catch(() => {
      this.moonLoad = null;
    });
    return this.moonLoad;
  }

  private async fetchMoon() {
    const texture = await this.loadTexture(moonUrl, true);
    if (this.disposed) {
      texture.dispose();
      return;
    }
    this.moon = new Mesh(
      new SphereGeometry(MOON_RADIUS, 48, 32),
      createMoonMaterial({ map: texture, slopes: null }, this.sunVector)
    );
    // 先于时刻环画，环才能正确地从它前面或后面经过
    this.moon.renderOrder = 1;
    this.scene.add(this.moon);
    this.applySun();
    if (this.mode === 'moon') void this.loadMoonDetail();
    this.invalidate();
  }

  /** 凑近看时才需要的高清月面和地形。失败时继续用低清图，下次进入再试 */
  private loadMoonDetail(): Promise<void> {
    if (!this.moon) return Promise.resolve();
    this.moonDetailLoad ??= this.fetchMoonDetail().catch(() => {
      this.moonDetailLoad = null;
    });
    return this.moonDetailLoad;
  }

  private async fetchMoonDetail() {
    const [map, slopes] = await Promise.all([
      this.loadTexture(moonDetailUrl, true),
      this.loadTexture(moonSlopesUrl),
    ]);
    if (this.disposed || !this.moon) {
      map.dispose();
      slopes.dispose();
      return;
    }
    const { uniforms } = this.moon.material;
    (uniforms.map.value as Texture).dispose();
    uniforms.map.value = map;
    uniforms.slopes.value = slopes;
    uniforms.relief.value = MOON_SLOPE_SCALE;
    // 凑近时边缘不能露出棱角
    this.moon.geometry.dispose();
    this.moon.geometry = new SphereGeometry(MOON_RADIUS, 192, 128);
    this.moonDetailed = true;
    this.invalidate();
  }

  private async upgradeTexture(
    uniform: string,
    url: string,
    color = false,
    huge = false
  ) {
    try {
      const texture = await this.loadTexture(url, color, huge);
      if (this.disposed || !this.earthMaterial) {
        texture.dispose();
        return;
      }
      const slot = this.earthMaterial.uniforms[uniform];
      const apply = () => {
        (slot.value as Texture).dispose();
        slot.value = texture;
        this.invalidate();
      };
      // 上传大图会卡一下，变形途中先攒着
      if (this.morph === 1) apply();
      else this.pendingUpgrades.push(apply);
    } catch {
      // 保留小图
    }
  }

  private async loadTexture(
    url: string,
    color = false,
    /** 很大的图在后台解码，免得卡住画面 */
    huge = false
  ): Promise<Texture> {
    const texture = huge
      ? await loadInBackground(url)
      : await this.loader.loadAsync(url);
    texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = Math.min(
      8,
      this.renderer.capabilities.getMaxAnisotropy()
    );
    return texture;
  }

  private invalidate() {
    // 地球还没好时外面盖着占位图或 2D 地图，画了也看不见
    if (!this.earthReady) return;
    if (this.frameHandle !== null || this.disposed) return;
    this.lastFrameTime = performance.now();
    this.frameHandle = requestAnimationFrame(this.renderFrame);
  }

  private readonly renderFrame = () => {
    this.frameHandle = null;
    if (this.disposed) return;
    const now = performance.now();
    if (
      this.ambient &&
      this.ambientOptions.saver &&
      now - this.lastFrameTime < SAVER_INTERVAL
    ) {
      this.frameHandle = requestAnimationFrame(this.renderFrame);
      return;
    }
    const elapsed = Math.min(100, now - this.lastFrameTime);

    const wasMorphing = this.morph !== this.morphTarget;
    const morphing = this.advanceMorph(elapsed);
    const sunMoving = this.advanceSun(elapsed);
    const cloudsMoving = this.advanceClouds(elapsed);
    const flying = this.advanceFlight(now);
    const coasting = this.advanceInertia(elapsed);
    const changingMode = this.updateCamera(now);

    this.renderer.render(this.scene, this.camera);
    if (this.ambient) this.updateAmbientLabel(this.ambient);
    else this.updateMarkers();
    if (!changingMode && this.pendingMorph) this.pendingMorph();

    if (
      morphing ||
      sunMoving ||
      cloudsMoving ||
      flying ||
      coasting ||
      changingMode ||
      this.ambient
    ) {
      this.lastFrameTime = now;
      this.frameHandle = requestAnimationFrame(this.renderFrame);
    }

    if (wasMorphing && !morphing) {
      if (this.morph === 1) {
        this.pendingUpgrades.splice(0).forEach(apply => apply());
        this.pendingFlight?.();
      }
      this.pendingFlight = null;
      this.options.onMorphEnd(this.morph === 1 ? 'globe' : 'map');
    }
  };

  private advanceSun(elapsed: number): boolean {
    const gap =
      Math.abs(
        MathUtils.angleDifference(
          this.displayedSun.longitude,
          this.targetSun.longitude
        )
      ) +
      Math.abs(this.targetSun.declination - this.displayedSun.declination) +
      Math.abs(
        MathUtils.angleDifference(
          this.displayedMoon.longitude,
          this.targetMoon.longitude
        )
      ) +
      Math.abs(this.targetMoon.declination - this.displayedMoon.declination);

    const moving = gap > 0.02;
    const step = 1 - Math.exp(-elapsed / SUN_SMOOTHING);
    this.displayedSun = moving
      ? interpolateSun(this.displayedSun, this.targetSun, step)
      : this.targetSun;
    this.displayedMoon = moving
      ? interpolateMoon(this.displayedMoon, this.targetMoon, step)
      : this.targetMoon;
    this.applySun();
    return moving;
  }

  private applySun() {
    const sun = {
      ...this.displayedSun,
      longitude: this.displayedSun.longitude + this.sunSpin,
    };
    this.sunVector.copy(sunDirection(sun));
    this.sun.position.copy(this.sunVector).multiplyScalar(80);
    this.hourRing.rotation.y = sun.longitude * RADIANS;
    // 星空按恒星时转动
    this.stars.rotation.y = vernalEquinoxLongitude(sun) * RADIANS;

    if (this.moon) {
      // 始终以同一面朝向地球：贴图中心（局部 +X）指向地心
      const { x, y, z } = lunarFrame(this.displayedMoon);
      this.moon.quaternion.setFromRotationMatrix(
        new Matrix4().makeBasis(x.negate(), y, z.negate())
      );
    }
  }

  private startFlight(to: ViewAngles, toZoom = this.zoom) {
    this.inertia = null;
    if (this.morph < 1) {
      this.pendingFlight = () => this.startFlight(to, toZoom);
      return;
    }
    if (this.reducedMotion) {
      this.views[this.mode] = { ...to };
      this.zoom = toZoom;
      this.invalidate();
      return;
    }
    this.flight = {
      from: { ...this.views[this.mode] },
      to: { ...to },
      fromZoom: this.zoom,
      toZoom,
      startedAt: performance.now(),
    };
    this.invalidate();
  }

  private advanceFlight(now: number): boolean {
    if (!this.flight) return false;
    const { from, to, fromZoom, toZoom, startedAt } = this.flight;
    const progress = MathUtils.clamp((now - startedAt) / FLY_DURATION, 0, 1);
    const t = easeInOut(progress);

    this.views[this.mode] = {
      azimuth: MathUtils.normalizeAngle(
        from.azimuth + MathUtils.angleDifference(from.azimuth, to.azimuth) * t
      ),
      elevation: from.elevation + (to.elevation - from.elevation) * t,
    };
    this.zoom = fromZoom + (toZoom - fromZoom) * t;

    if (progress === 1) this.flight = null;
    return progress < 1;
  }

  private advanceInertia(elapsed: number): boolean {
    if (!this.inertia) return false;
    this.rotate(
      this.inertia.azimuth * elapsed,
      this.inertia.elevation * elapsed
    );
    const decay = Math.exp(-elapsed / 260);
    this.inertia.azimuth *= decay;
    this.inertia.elevation *= decay;
    if (Math.hypot(this.inertia.azimuth, this.inertia.elevation) < 0.002) {
      this.inertia = null;
    }
    return this.inertia !== null;
  }

  private rotate(azimuth: number, elevation: number) {
    const view = this.views[this.mode];
    this.views[this.mode] = {
      azimuth: MathUtils.normalizeAngle(view.azimuth + azimuth),
      elevation: clampElevation(view.elevation + elevation),
    };
  }

  private currentFrame(): Frame {
    switch (this.mode) {
      case 'space':
        return eclipticFrame(this.displayedSun);
      case 'from-moon':
        return lunarFrame(this.displayedMoon);
      case 'moon': {
        // X 轴从月球指向地球：方位角为 0 时看到的就是从地球看到的月面
        const { x, y, z } = lunarFrame(this.displayedMoon);
        return { x: x.negate(), y, z: z.negate() };
      }
      default:
        return EARTH_FRAME;
    }
  }

  private fitDistance(): number {
    return earthFitDistance(this.camera.aspect);
  }

  /** 镜头到主角中心的距离 */
  private distance(): number {
    if (this.mode === 'moon') {
      const halfVertical = (FIELD_OF_VIEW / 2) * RADIANS;
      const halfHorizontal = Math.atan(
        Math.tan(halfVertical) * this.camera.aspect
      );
      const fit =
        (MOON_RADIUS * 1.3) / Math.sin(Math.min(halfVertical, halfHorizontal));
      return Math.max(MOON_RADIUS * 1.5, fit * this.zoom);
    }
    return Math.max(1.6, this.fitDistance() * this.zoom);
  }

  private degreesPerPixel(): number {
    const radius = this.mode === 'moon' ? MOON_RADIUS : 1;
    const visibleHeight =
      2 *
      Math.tan((FIELD_OF_VIEW / 2) * RADIANS) *
      (this.distance() - radius);
    return visibleHeight / this.height / radius / RADIANS;
  }

  /** 返回是否还在切换视角 */
  private updateCamera(now: number): boolean {
    if (this.ambient) {
      this.updateAmbientCamera(this.ambient, now);
      return false;
    }
    const frame = this.currentFrame();
    if (this.morph < 1) {
      this.updateMorphCamera(frame);
      return false;
    }

    let orientation = viewQuaternion(this.views[this.mode], frame);

    let progress = 1;
    if (this.modeChange && !this.reducedMotion) {
      progress = MathUtils.clamp(
        (now - this.modeChange.startedAt) / MODE_DURATION,
        0,
        1
      );
      orientation = blendViews(
        this.modeChange.from,
        orientation,
        easeInOut(progress)
      );
    }
    const { fromMode, fromTarget, fromDistance } = this.modeChange ?? {
      fromMode: this.mode,
      fromTarget: this.target,
      fromDistance: 0,
    };
    const eased = easeInOut(progress);
    if (progress === 1) this.modeChange = null;

    const focusOf = (mode: GlobeMode) => Number(mode === 'moon');
    this.moonFocus =
      focusOf(fromMode) + (focusOf(this.mode) - focusOf(fromMode)) * eased;
    this.placeMoon();

    // 主角可能在地球和月球之间切换：绕着转的点和距离一起过渡
    const goal =
      this.mode === 'moon' ? this.moonPosition() : new Vector3();
    this.target.lerpVectors(fromTarget, goal, eased);
    const distance = MathUtils.lerp(fromDistance, this.distance(), eased);

    this.camera.quaternion.copy(orientation);
    this.camera.position
      .set(0, 0, distance)
      .applyQuaternion(this.camera.quaternion)
      .add(this.target);
    if (progress < 1) this.avoidEarth();
    this.camera.updateMatrixWorld();

    // 地轴只在太空视角出现；两个月球视角都收起时刻环和指针
    const blend = (visibleIn: (mode: GlobeMode) => boolean) =>
      Number(visibleIn(fromMode)) * (1 - progress) +
      Number(visibleIn(this.mode)) * progress;
    setOpacity(this.axis, blend(mode => mode === 'space'));
    this.setRingOpacity(blend(mode => mode === 'earth' || mode === 'space'));
    this.updateMoonOpacity(1);

    return progress < 1;
  }

  private setRingOpacity(opacity: number) {
    setOpacity(this.hourRing, opacity);
    if (this.basePointer) setOpacity(this.basePointer, opacity);
  }

  private isLunarMode(): boolean {
    return this.mode === 'moon' || this.mode === 'from-moon';
  }

  private moonPosition(): Vector3 {
    return moonDirection(this.displayedMoon).multiplyScalar(
      MathUtils.lerp(MOON_DISTANCE, MOON_FOCUS_DISTANCE, this.moonFocus)
    );
  }

  private placeMoon() {
    this.moon?.position.copy(this.moonPosition());
  }

  /** 往返月球的直线可能穿过地球，此时从北侧绕开 */
  private avoidEarth() {
    const clearance = 1.6;
    const gap = clearance ** 2 - this.camera.position.lengthSq();
    if (gap <= 0) return;
    const { y } = lunarFrame(this.displayedMoon);
    this.camera.position.addScaledVector(y, Math.sqrt(gap));
  }

  private updateMoonOpacity(factor: number) {
    if (!this.moon) return;
    const visibility = moonVisibility(
      this.moon.position,
      this.camera.position
    );
    // 作为主角时不淡出
    const opacity = this.moonEnabled
      ? factor * MathUtils.lerp(visibility, 1, this.moonFocus)
      : 0;
    this.moonOpacity = opacity;
    this.moon.visible = opacity > 0;
    this.moon.material.uniforms.opacity.value = opacity;
    // 半透明时不写深度，后面的时刻环才能透出来
    this.moon.material.depthWrite = opacity === 1;
  }

  private updateMorphCamera(frame: Frame) {
    const view = this.views[this.mode];
    // 换算成地理经纬度，太空视角多出来的部分就是滚转
    const target = directionToAngles(
      anglesToDirection(view, frame),
      EARTH_FRAME
    );
    this.moonFocus = 0;
    this.placeMoon();
    this.target.set(0, 0, 0);
    const { position, orientation } = morphPose({
      progress: this.morph,
      target,
      roll: rollBetween(
        viewQuaternion(target, EARTH_FRAME),
        viewQuaternion(view, frame)
      ),
      flatHeight: flatHeight(
        fitViewport(this.width, this.height).width,
        this.height,
        FIELD_OF_VIEW
      ),
      globeHeight: this.distance() - 1,
    });
    this.camera.position.copy(position);
    this.camera.quaternion.copy(orientation);
    this.camera.updateMatrixWorld();

    this.axis.visible = this.mode === 'space';
    const { reveal } = morphStage(this.morph);
    setOpacity(this.axis, this.axis.visible ? reveal : 0);
    this.setRingOpacity(this.isLunarMode() ? 0 : reveal);
    this.updateMoonOpacity(reveal);
  }

  private markerPosition({ anchor }: GlobeMarker): Vector3 {
    if (anchor === 'sun') return this.sunVector.clone();
    if (anchor === 'moon') {
      return this.moonPosition();
    }
    return CoordinateUtils.latLngToVector3(
      anchor.latitude,
      anchor.longitude,
      anchor.radius ?? 1
    );
  }

  private toScreen(point: Vector3): { x: number; y: number } {
    const projected = point.clone().project(this.camera);
    return {
      x: ((projected.x + 1) / 2) * this.width,
      y: ((1 - projected.y) / 2) * this.height,
    };
  }

  /** 月球标签要让到圆面之外（像素） */
  private moonGap(point: Vector3): number {
    const pixelsPerUnit =
      this.height /
      (2 *
        Math.tan((FIELD_OF_VIEW / 2) * RADIANS) *
        point.distanceTo(this.camera.position));
    return MOON_RADIUS * pixelsPerUnit + 8;
  }

  /** 把 HTML 标记摆到地球上：背面的隐藏，标签互相避让 */
  private updateMarkers() {
    const items: LabelItem[] = [];
    const visible: Array<{ marker: GlobeMarker; x: number; y: number }> = [];

    for (const marker of this.markers) {
      const point = this.markerPosition(marker);
      // 看月亮时地球只是远景，不标城市
      const faded =
        this.moonFocus > 0 ||
        (marker.anchor === 'moon' && this.moonOpacity < 0.5);
      if (faded || isOccluded(point, this.camera.position)) {
        marker.element.style.visibility = 'hidden';
        continue;
      }

      const { x, y } = this.toScreen(point);
      visible.push({ marker, x, y });

      const size = this.chipSizes.get(marker.id);
      if (size) {
        items.push({
          id: marker.id,
          x,
          y,
          ...size,
          gap: marker.anchor === 'moon' ? this.moonGap(point) : undefined,
          // 同等优先级时，离画面中心近的先占位
          priority:
            marker.priority -
            Math.hypot(x - this.width / 2, y - this.height / 2) / 1e4,
          required: marker.required,
        });
      }
    }

    this.labelSides = layoutLabels(
      items,
      { width: this.width, height: this.height },
      this.labelSides
    );

    const gaps = new Map(items.map(({ id, gap }) => [id, gap]));
    for (const { marker, x, y } of visible) {
      marker.element.style.visibility = 'visible';
      marker.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;

      const size = this.chipSizes.get(marker.id);
      if (!marker.chip || !size) continue;
      const side = this.labelSides.get(marker.id);
      marker.chip.style.visibility = side ? 'inherit' : 'hidden';
      if (side) {
        const offset = labelOffset(
          side,
          size.width,
          size.height,
          gaps.get(marker.id)
        );
        marker.chip.style.transform = `translate(${offset.x}px, ${offset.y}px)`;
      }
    }
  }
}

/** 提前把贴图放进浏览器缓存，切到 3D 时不用等 */
export const preloadTextures = (includeMoon: boolean) => {
  [
    daySmallUrl,
    lightsSmallUrl,
    reliefUrl,
    waterUrl,
    dayUrl,
    lightsUrl,
    ...(includeMoon ? [moonUrl] : []),
  ].forEach(url => {
    const image = new Image();
    image.crossOrigin = 'anonymous'; // 与 TextureLoader 一致，缓存才能复用
    image.src = url;
  });
};

/** 释放一棵子树占用的显存 */
const disposeObject = (root: Object3D) => {
  root.traverse(object => {
    const { geometry, material } = object as Partial<Mesh>;
    geometry?.dispose();
    const materials: Material[] = material
      ? Array.isArray(material)
        ? material
        : [material]
      : [];
    for (const item of materials) {
      if (item instanceof ShaderMaterial) {
        Object.values(item.uniforms).forEach(({ value }) => {
          if (value instanceof Texture) value.dispose();
        });
      }
      const { map } = item as MeshBasicMaterial;
      map?.dispose();
      item.dispose();
    }
  });
};
