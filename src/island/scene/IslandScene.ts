import {
  ACESFilmicToneMapping,
  DataTexture,
  DirectionalLight,
  FloatType,
  HemisphereLight,
  Mesh,
  NearestFilter,
  type Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  RGFormat,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
} from 'three';
import { sampleHeight, type Terrain } from '../core/terrain';
import {
  HOME_VIEW,
  clampView,
  fitDistance,
  type OrbitView,
} from './camera';
import {
  HEIGHT_SCALE,
  TILE,
  createTerrainDepthMaterial,
  createTerrainMaterial,
  createWaterMaterial,
  type TerrainUniforms,
} from './materials';
import { BrushRing, Forest, Walls, createGrid, createRain } from './objects';

const FIELD_OF_VIEW = 28;
const MAX_LAND = 0.95 * HEIGHT_SCALE;

export interface GridPoint {
  x: number;
  y: number;
}

/** 造岛的 3D 场景。只在有变化时重绘；下雨时才连续画 */
export class IslandScene {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 90);
  private readonly raycaster = new Raycaster();
  private readonly texture: DataTexture;
  private readonly walls: Walls;
  private readonly forest: Forest;
  private readonly rain = createRain();
  private readonly ring = new BrushRing();
  private readonly reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches;

  private view: OrbitView = { ...HOME_VIEW };
  private width = 1;
  private height = 1;
  private bottomInset = 0;
  private raining = false;
  private frameHandle: number | null = null;
  private disposed = false;

  constructor(
    container: HTMLElement,
    private terrain: Terrain,
    /** 手机等性能有限的设备 */
    light: boolean,
    private readonly onContextLost: () => void
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, light ? 1.75 : 2)
    );
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    // 转视角时影子不变，只在地形变化后重画
    this.renderer.shadowMap.autoUpdate = false;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'absolute inset-0 block';
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    container.prepend(this.canvas);

    const { size } = terrain;
    this.texture = new DataTexture(
      new Float32Array(size * size * 2),
      size,
      size,
      RGFormat,
      FloatType
    );
    this.texture.minFilter = NearestFilter;
    this.texture.magFilter = NearestFilter;
    const uniforms: TerrainUniforms = {
      field: { value: this.texture },
      gridSize: { value: size },
    };

    const ground = new Mesh(createGrid(size), createTerrainMaterial(uniforms));
    ground.customDepthMaterial = createTerrainDepthMaterial(uniforms);
    ground.castShadow = true;
    ground.receiveShadow = true;
    ground.frustumCulled = false;

    const seaSurface = new PlaneGeometry(TILE, TILE);
    seaSurface.rotateX(-Math.PI / 2);
    const water = new Mesh(seaSurface, createWaterMaterial(uniforms));
    water.receiveShadow = true;
    water.renderOrder = 1;

    this.walls = new Walls(size);
    this.forest = new Forest(light ? 88 : 116);

    const sun = new DirectionalLight(0xffe2b8, 3.6);
    sun.position.set(-7, 6.2, 3.2);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(light ? 2048 : 4096);
    Object.assign(sun.shadow.camera, {
      left: -7.5,
      right: 7.5,
      top: 7.5,
      bottom: -7.5,
      near: 0.1,
      far: 30,
    });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;

    this.scene.add(
      sun,
      new HemisphereLight(0xa9ccf5, 0x4c4436, 1.25),
      ground,
      water,
      this.walls.soil,
      this.walls.water,
      this.forest.mesh,
      this.rain,
      this.ring.line
    );
  }

  // ---------- 状态输入 ----------

  /** bottomInset：底部被面板挡住的像素，画面整体上移一半 */
  resize(width: number, height: number, bottomInset: number) {
    if (width === 0 || height === 0) return;
    this.width = width;
    this.height = height;
    this.bottomInset = bottomInset;
    this.renderer.setSize(width, height);
    this.updateCamera();
  }

  setTerrain(terrain: Terrain, rivers: Uint8Array, growth: number) {
    this.terrain = terrain;
    const data = this.texture.image.data as unknown as Float32Array;
    for (let i = 0; i < terrain.heights.length; i++) {
      data[i * 2] = terrain.heights[i];
      data[i * 2 + 1] = rivers[i] / 255;
    }
    this.texture.needsUpdate = true;
    this.walls.update(terrain.heights);
    this.forest.update(terrain, rivers, growth);
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  setRaining(raining: boolean) {
    this.raining = raining && !this.reducedMotion;
    this.rain.visible = this.raining;
    this.invalidate();
  }

  setBrush(point: GridPoint | null, radius = 0) {
    this.ring.line.visible = point !== null;
    if (point) this.ring.update(this.terrain, point.x, point.y, radius);
    this.invalidate();
  }

  rotateBy(dx: number, dy: number) {
    this.view = clampView({
      ...this.view,
      azimuth: this.view.azimuth - dx * 0.006,
      elevation: this.view.elevation + dy * 0.005,
    });
    this.updateCamera();
  }

  zoomBy(factor: number) {
    this.view = clampView({ ...this.view, zoom: this.view.zoom * factor });
    this.updateCamera();
  }

  resetView() {
    this.view = { ...HOME_VIEW };
    this.updateCamera();
  }

  // ---------- 查询 ----------

  /** 屏幕坐标（相对画布）落在地形或海面的哪一格；没碰到返回 null */
  pick(x: number, y: number): GridPoint | null {
    this.raycaster.setFromCamera(
      new Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2),
      this.camera
    );
    const { origin, direction } = this.raycaster.ray;
    if (direction.y >= 0) return null;
    // 沿视线一小步一小步走，第一次低于地面（或海面）时就是交点
    const last = this.terrain.size - 1;
    const start = (MAX_LAND - origin.y) / direction.y;
    const end = -origin.y / direction.y;
    const steps = 240;
    const point = new Vector3();
    let previous = Math.max(0, start);
    for (let i = 0; i <= steps; i++) {
      const travel = Math.max(0, start) + ((end - Math.max(0, start)) * i) / steps;
      if (this.isBelowGround(point, origin, direction, travel)) {
        let above = previous;
        let below = travel;
        for (let k = 0; k < 10; k++) {
          const middle = (above + below) / 2;
          if (this.isBelowGround(point, origin, direction, middle)) {
            below = middle;
          } else {
            above = middle;
          }
        }
        point.copy(direction).multiplyScalar(below).add(origin);
        return {
          x: (point.x / TILE + 0.5) * last,
          y: (point.z / TILE + 0.5) * last,
        };
      }
      previous = travel;
    }
    return null;
  }

  /** 连同背景一起存成 PNG */
  toImage(): Promise<Blob | null> {
    const ringVisible = this.ring.line.visible;
    this.ring.line.visible = false;
    this.renderer.render(this.scene, this.camera);
    const { width, height } = this.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);
    const gradient = ctx.createRadialGradient(
      width / 2,
      height * 0.42,
      0,
      width / 2,
      height * 0.42,
      Math.hypot(width, height) * 0.6
    );
    gradient.addColorStop(0, '#24405c');
    gradient.addColorStop(0.55, '#0e1a2b');
    gradient.addColorStop(1, '#070d18');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    // 必须紧跟在 render 之后，画布内容不保留到下一帧
    ctx.drawImage(this.canvas, 0, 0);
    this.ring.line.visible = ringVisible;
    this.invalidate();
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  dispose() {
    this.disposed = true;
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.scene.traverse((object: Object3D) => {
      const { geometry, material } = object as Partial<
        Mesh<BufferGeometry, Material>
      >;
      geometry?.dispose();
      material?.dispose();
    });
    this.texture.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  // ---------- 内部 ----------

  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    if (!this.disposed) this.onContextLost();
  };

  private isBelowGround(
    point: Vector3,
    origin: Vector3,
    direction: Vector3,
    travel: number
  ): boolean {
    point.copy(direction).multiplyScalar(travel).add(origin);
    const half = TILE / 2;
    if (Math.abs(point.x) > half || Math.abs(point.z) > half) return false;
    const last = this.terrain.size - 1;
    const ground = sampleHeight(
      this.terrain,
      (point.x / TILE + 0.5) * last,
      (point.z / TILE + 0.5) * last
    );
    return point.y <= Math.max(0, ground * HEIGHT_SCALE) + 1e-6;
  }

  private updateCamera() {
    const { azimuth, elevation, zoom } = this.view;
    const aspect = this.width / this.height;
    const distance = fitDistance(aspect) * zoom;
    const flat = Math.cos(elevation) * distance;
    this.camera.aspect = aspect;
    this.camera.position.set(
      Math.sin(azimuth) * flat,
      Math.sin(elevation) * distance,
      Math.cos(azimuth) * flat
    );
    this.camera.lookAt(0, -0.2, 0);
    this.camera.setViewOffset(
      this.width,
      this.height,
      0,
      this.bottomInset / 2,
      this.width,
      this.height
    );
    this.camera.updateMatrixWorld();
    this.invalidate();
  }

  private invalidate() {
    if (this.frameHandle !== null || this.disposed) return;
    this.frameHandle = requestAnimationFrame(this.renderFrame);
  }

  private readonly renderFrame = (now: number) => {
    this.frameHandle = null;
    if (this.disposed) return;
    this.rain.material.uniforms.time.value = (now / 1000) % 1000;
    this.renderer.render(this.scene, this.camera);
    if (this.raining) this.invalidate();
  };
}
