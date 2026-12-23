import {
  CanvasTexture,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Material,
  Mesh,
  MeshBasicMaterial,
  NoColorSpace,
  Object3D,
  PerspectiveCamera,
  Points,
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
  type Quaternion,
} from 'three';
import dayUrl from '@/assets/textures/earth-day.webp';
import daySmallUrl from '@/assets/textures/earth-day-small.webp';
import lightsUrl from '@/assets/textures/earth-lights.webp';
import lightsSmallUrl from '@/assets/textures/earth-lights-small.webp';
import reliefUrl from '@/assets/textures/earth-relief.webp';
import waterUrl from '@/assets/textures/earth-water.webp';
import type { SunPosition } from '@/types/geography';
import type { GlobeMode } from '@store/visualizationStore';
import { CoordinateUtils } from '@utils/coordinateUtils';
import { MathUtils } from '@utils/mathUtils';
import {
  EARTH_FRAME,
  blendViews,
  anglesToDirection,
  directionToAngles,
  eclipticFrame,
  interpolateSun,
  isOccluded,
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
import { flatHeight, morphPose, morphStage, rollBetween } from './morph';
import { labelOffset, layoutLabels, type LabelItem, type LabelSide } from './labelLayout';
import {
  createAxis,
  createBasePointer,
  createEarthGrid,
  createHourRing,
  createStars,
  createSun,
  setOpacity,
} from './sceneObjects';

/** 画在地球上方的 HTML 标记；element 的左上角对准锚点，chip 是可避让的标签 */
export interface GlobeMarker {
  id: string;
  anchor: { latitude: number; longitude: number; radius?: number } | 'sun';
  element: HTMLElement;
  chip: HTMLElement | null;
  priority: number;
  required?: boolean;
}

interface GlobeSceneOptions {
  onReady: () => void;
  onError: (reason: string) => void;
  /** 变形结束：停在平面地图或地球 */
  onMorphEnd: (shape: 'map' | 'globe') => void;
}

const FIELD_OF_VIEW = 32;
const MIN_ZOOM = 0.42;
const MAX_ZOOM = 1.7;
const MAX_ELEVATION = 86;
/** 太空视角的默认机位：太阳在画面左侧，略从上方俯视 */
const SPACE_HOME: ViewAngles = { azimuth: 80, elevation: 16 };
const FLY_DURATION = 900;
const MODE_DURATION = 1300;
/** 平面地图卷成地球的时长 */
const MORPH_DURATION = 1700;
/** 太阳位置追上目标的时间常数（毫秒） */
const SUN_SMOOTHING = 110;
const RADIANS = Math.PI / 180;
const BACKGROUND = 0x02040b;

const easeInOut = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

const clampElevation = (elevation: number) =>
  MathUtils.clamp(elevation, -MAX_ELEVATION, MAX_ELEVATION);

/**
 * 3D 地球场景。只在时间、视角或标记变化时重绘，静止时不占用显卡。
 * React 只负责把状态推进来，见 Globe3D.tsx。
 */
export class GlobeScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 250);
  private readonly loader = new TextureLoader();
  private readonly reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches;

  private readonly sunVector = new Vector3(1, 0, 0);
  private readonly stars: Points;
  private readonly sun: Sprite;
  private readonly hourRing: Group;
  private readonly axis: Group;
  private earthMaterial: ShaderMaterial | null = null;
  private atmosphereMaterial: ShaderMaterial | null = null;
  private basePointer: Group | null = null;

  private width = 1;
  private height = 1;
  private frameHandle: number | null = null;
  private lastFrameTime = 0;
  private disposed = false;

  private displayedSun: SunPosition;
  private targetSun: SunPosition;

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
  private modeChange: { from: Quaternion; startedAt: number } | null = null;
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
    initial: { sun: SunPosition; mode: GlobeMode; home: ViewAngles },
    private readonly options: GlobeSceneOptions
  ) {
    // 浏览器不支持 WebGL 时这里会抛错，由调用方退回 2D
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: true, // 变形时要透出 2D 地图的底色
      powerPreference: 'high-performance',
    });
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.75 : 2)
    );
    this.renderer.setClearColor(BACKGROUND);
    this.renderer.domElement.className = 'absolute inset-0 block';
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.handleContextLost
    );
    container.prepend(this.renderer.domElement);

    this.displayedSun = initial.sun;
    this.targetSun = initial.sun;
    this.mode = initial.mode;
    this.views = { earth: { ...initial.home }, space: { ...SPACE_HOME } };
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

  setSun(sun: SunPosition) {
    this.targetSun = sun;
    if (this.reducedMotion) this.displayedSun = sun;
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
      startedAt: performance.now(),
    };
    this.mode = mode;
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
    setOpacity(this.hourRing, reveal);
    if (this.basePointer) setOpacity(this.basePointer, reveal);

    return this.morph !== this.morphTarget;
  }

  // ---------- 视角 ----------

  /** 平滑转到某地。太空视角下只绕黄道转，不改变俯仰 */
  flyTo(latitude: number, longitude: number) {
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
    this.startFlight(this.mode === 'earth' ? this.home : SPACE_HOME, 1);
  }

  /** 按屏幕像素拖动，手指下的地表跟着手指走 */
  dragBy(dx: number, dy: number) {
    if (this.morph < 1) return;
    this.settle();
    const degrees = this.degreesPerPixel();
    this.rotate(-dx * degrees, dy * degrees);
    this.invalidate();
  }

  /** 松手后按最后的速度（像素/毫秒）继续滑行一小段 */
  release(velocityX: number, velocityY: number) {
    if (this.morph < 1) return;
    if (this.reducedMotion || Math.hypot(velocityX, velocityY) < 0.08) return;
    const degrees = this.degreesPerPixel();
    this.inertia = {
      azimuth: -velocityX * degrees,
      elevation: velocityY * degrees,
    };
    this.invalidate();
  }

  zoomBy(factor: number) {
    if (this.morph < 1) return;
    this.flight = null;
    this.zoom = MathUtils.clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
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
      if (marker.anchor === 'sun' || !marker.chip) continue;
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
      this.invalidate();
      this.options.onReady();
    } catch {
      if (!this.disposed) this.options.onError('地球贴图加载失败');
      return;
    }

    if (this.renderer.capabilities.maxTextureSize < 4096) return;
    // 大图加载失败不影响使用，继续用小图
    void this.upgradeTexture('dayMap', dayUrl, true);
    void this.upgradeTexture('lightsMap', lightsUrl);
  }

  private async upgradeTexture(uniform: string, url: string, color = false) {
    try {
      const texture = await this.loadTexture(url, color);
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

  private async loadTexture(url: string, color = false): Promise<Texture> {
    const texture = await this.loader.loadAsync(url);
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
    if (this.frameHandle !== null || this.disposed) return;
    this.lastFrameTime = performance.now();
    this.frameHandle = requestAnimationFrame(this.renderFrame);
  }

  private readonly renderFrame = () => {
    this.frameHandle = null;
    if (this.disposed) return;
    const now = performance.now();
    const elapsed = Math.min(100, now - this.lastFrameTime);

    const wasMorphing = this.morph !== this.morphTarget;
    const morphing = this.advanceMorph(elapsed);
    const sunMoving = this.advanceSun(elapsed);
    const flying = this.advanceFlight(now);
    const coasting = this.advanceInertia(elapsed);
    const changingMode = this.updateCamera(now);

    this.renderer.render(this.scene, this.camera);
    this.updateMarkers();

    if (morphing || sunMoving || flying || coasting || changingMode) {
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
      ) + Math.abs(this.targetSun.declination - this.displayedSun.declination);

    const moving = gap > 0.02;
    this.displayedSun = moving
      ? interpolateSun(
          this.displayedSun,
          this.targetSun,
          1 - Math.exp(-elapsed / SUN_SMOOTHING)
        )
      : this.targetSun;
    this.applySun();
    return moving;
  }

  private applySun() {
    const sun = this.displayedSun;
    this.sunVector.copy(sunDirection(sun));
    this.sun.position.copy(this.sunVector).multiplyScalar(80);
    this.hourRing.rotation.y = sun.longitude * RADIANS;
    // 星空按恒星时转动
    this.stars.rotation.y = vernalEquinoxLongitude(sun) * RADIANS;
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
    return this.mode === 'earth'
      ? EARTH_FRAME
      : eclipticFrame(this.displayedSun);
  }

  /** 让地球和时刻环刚好放得下的距离；竖屏时只保证放得下地球 */
  private fitDistance(): number {
    const halfVertical = (FIELD_OF_VIEW / 2) * RADIANS;
    const halfHorizontal = Math.atan(
      Math.tan(halfVertical) * this.camera.aspect
    );
    const wide = MathUtils.clamp((this.camera.aspect - 0.7) / 0.5, 0, 1);
    return Math.max(
      (1.22 + 0.08 * wide) / Math.sin(halfVertical),
      (1.18 + 0.44 * wide) / Math.sin(halfHorizontal)
    );
  }

  private distance(): number {
    return Math.max(1.6, this.fitDistance() * this.zoom);
  }

  private degreesPerPixel(): number {
    const visibleHeight =
      2 * Math.tan((FIELD_OF_VIEW / 2) * RADIANS) * (this.distance() - 1);
    return visibleHeight / this.height / RADIANS;
  }

  /** 返回是否还在切换视角 */
  private updateCamera(now: number): boolean {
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
    if (progress === 1) this.modeChange = null;

    this.camera.quaternion.copy(orientation);
    this.camera.position
      .set(0, 0, this.distance())
      .applyQuaternion(this.camera.quaternion);
    this.camera.updateMatrixWorld();

    const axisOpacity = this.mode === 'space' ? progress : 1 - progress;
    setOpacity(this.axis, axisOpacity);

    return progress < 1;
  }

  private updateMorphCamera(frame: Frame) {
    const view = this.views[this.mode];
    // 换算成地理经纬度，太空视角多出来的部分就是滚转
    const target = directionToAngles(
      anglesToDirection(view, frame),
      EARTH_FRAME
    );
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
    setOpacity(this.axis, this.axis.visible ? morphStage(this.morph).reveal : 0);
  }

  private markerPosition({ anchor }: GlobeMarker): Vector3 {
    if (anchor === 'sun') return this.sunVector.clone();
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

  /** 把 HTML 标记摆到地球上：背面的隐藏，标签互相避让 */
  private updateMarkers() {
    const items: LabelItem[] = [];
    const visible: Array<{ marker: GlobeMarker; x: number; y: number }> = [];

    for (const marker of this.markers) {
      const point = this.markerPosition(marker);
      if (isOccluded(point, this.camera.position)) {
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

    for (const { marker, x, y } of visible) {
      marker.element.style.visibility = 'visible';
      marker.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;

      const size = this.chipSizes.get(marker.id);
      if (!marker.chip || !size) continue;
      const side = this.labelSides.get(marker.id);
      marker.chip.style.visibility = side ? 'inherit' : 'hidden';
      if (side) {
        const offset = labelOffset(side, size.width, size.height);
        marker.chip.style.transform = `translate(${offset.x}px, ${offset.y}px)`;
      }
    }
  }
}

/** 提前把贴图放进浏览器缓存，切到 3D 时不用等 */
export const preloadTextures = () => {
  [
    daySmallUrl,
    lightsSmallUrl,
    reliefUrl,
    waterUrl,
    dayUrl,
    lightsUrl,
  ].forEach(url => {
    new Image().src = url;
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
