import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Points,
  PointsMaterial,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import { CoordinateUtils } from '@utils/coordinateUtils';

export const HOUR_RING_INNER = 1.34;
export const HOUR_RING_OUTER = 1.53;
const BASE_COLOR = 0xffb02e;

/** 固定种子的随机数，每次打开星空都一样 */
const createRandom = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
};

export const createStars = (pixelRatio: number): Points => {
  const random = createRandom(7);
  const positions: number[] = [];
  const colors: number[] = [];
  const distance = 90;

  for (let i = 0; i < 2400; i++) {
    const height = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(1 - height * height);
    positions.push(
      distance * radius * Math.cos(angle),
      distance * height,
      distance * radius * Math.sin(angle)
    );
    const brightness = 0.12 + 0.75 * random() ** 5;
    colors.push(brightness, brightness, brightness * 1.08);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return new Points(
    geometry,
    new PointsMaterial({
      size: 1.1 * pixelRatio,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    })
  );
};

const createCanvasTexture = (
  draw: (ctx: CanvasRenderingContext2D, size: number) => void
): CanvasTexture => {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
};

/** 远处的太阳光斑，转到夜半球时会从地球边缘露出来 */
export const createSun = (): Sprite => {
  const texture = createCanvasTexture((ctx, size) => {
    const center = size / 2;
    const glow = ctx.createRadialGradient(center, center, 0, center, center, center);
    glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
    glow.addColorStop(0.12, 'rgba(255, 250, 225, 1)');
    glow.addColorStop(0.2, 'rgba(255, 225, 150, 0.45)');
    glow.addColorStop(0.5, 'rgba(255, 190, 90, 0.1)');
    glow.addColorStop(1, 'rgba(255, 170, 60, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
  });
  const sprite = new Sprite(
    new SpriteMaterial({
      map: texture,
      blending: AdditiveBlending,
      depthWrite: false,
    })
  );
  sprite.scale.setScalar(16);
  return sprite;
};

/** 流星：一条拖尾，头在 +X 一端。大小以画面半高为 1 */
export const createMeteor = (): Mesh<PlaneGeometry, MeshBasicMaterial> => {
  const texture = createCanvasTexture((ctx, size) => {
    const tail = ctx.createLinearGradient(0, 0, size, 0);
    tail.addColorStop(0, 'rgba(160, 200, 255, 0)');
    tail.addColorStop(0.75, 'rgba(200, 225, 255, 0.45)');
    tail.addColorStop(0.97, 'rgba(255, 255, 255, 1)');
    tail.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = tail;
    // 越往尾巴越细
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size * 0.2);
    ctx.lineTo(size, size * 0.8);
    ctx.fill();
  });
  const meteor = new Mesh(
    new PlaneGeometry(0.42, 0.007),
    new MeshBasicMaterial({
      map: texture,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    })
  );
  meteor.visible = false;
  meteor.frustumCulled = false;
  return meteor;
};

/**
 * 赤道外的 0–24 时刻度环，表示真太阳时。
 * 按"12 点在经度 0"建模，使用时绕 Y 轴转到太阳所在经度。
 */
export const createHourRing = (): Group => {
  const group = new Group();
  const pointAt = (hour: number, radius: number) =>
    CoordinateUtils.latLngToVector3(0, (hour - 12) * 15, radius);

  const addBand = (inner: number, outer: number, color: number, opacity: number) => {
    const band = new Mesh(
      new RingGeometry(inner, outer, 180),
      new MeshBasicMaterial({
        color,
        opacity,
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
      })
    );
    band.rotation.x = -Math.PI / 2;
    band.renderOrder = 2;
    group.add(band);
  };
  addBand(HOUR_RING_INNER, HOUR_RING_INNER + 0.005, 0xffffff, 0.6);
  addBand(HOUR_RING_INNER, HOUR_RING_OUTER, 0x6f93d8, 0.1);

  const ticks: Vector3[] = [];
  for (let hour = 0; hour < 24; hour += 0.5) {
    const length = hour % 6 === 0 ? 0.05 : hour % 1 === 0 ? 0.03 : 0.015;
    ticks.push(
      pointAt(hour, HOUR_RING_INNER),
      pointAt(hour, HOUR_RING_INNER + length)
    );
  }
  const tickLines = new LineSegments(
    new BufferGeometry().setFromPoints(ticks),
    new LineBasicMaterial({ color: 0xffffff, opacity: 0.7, transparent: true })
  );
  tickLines.renderOrder = 3;
  group.add(tickLines);

  for (let hour = 0; hour < 24; hour += 2) {
    const major = hour % 6 === 0;
    const texture = createCanvasTexture((ctx, size) => {
      ctx.font = `${major ? 700 : 500} 62px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = hour >= 6 && hour <= 18 ? '#ffd98a' : '#a9bdf5';
      ctx.fillText(String(hour), size / 2, size / 2 + 3);
    });
    const label = new Sprite(
      new SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
    );
    label.position.copy(pointAt(hour, 1.45));
    label.scale.setScalar(major ? 0.2 : 0.16);
    label.renderOrder = 4;
    group.add(label);
  }

  return group;
};

/** 基准城市的指针：沿经线走到赤道，再伸到时刻环上 */
export const createBasePointer = (latitude: number, longitude: number): Group => {
  const group = new Group();
  const material = new MeshBasicMaterial({ color: BASE_COLOR });
  const surface = 1.004;

  const steps = Math.max(2, Math.ceil(Math.abs(latitude) / 2));
  const meridian = Array.from({ length: steps + 1 }, (_, index) =>
    CoordinateUtils.latLngToVector3(
      latitude * (1 - index / steps),
      longitude,
      surface
    )
  );
  if (Math.abs(latitude) > 0.5) {
    group.add(
      new Mesh(
        new TubeGeometry(new CatmullRomCurve3(meridian), steps * 2, 0.0026, 6),
        material
      )
    );
  }

  const start = CoordinateUtils.latLngToVector3(0, longitude, surface);
  const end = CoordinateUtils.latLngToVector3(0, longitude, HOUR_RING_INNER);
  group.add(
    new Mesh(
      new TubeGeometry(new CatmullRomCurve3([start, end]), 1, 0.0032, 6),
      material
    )
  );
  const tip = new Mesh(new SphereGeometry(0.014, 16, 12), material);
  tip.position.copy(end);
  group.add(tip);

  return group;
};

/** 地轴：两极外各露出一段 */
export const createAxis = (): Group => {
  const group = new Group();
  const material = new MeshBasicMaterial({
    color: 0xffffff,
    opacity: 0.6,
    transparent: true,
  });
  const length = 0.14;
  for (const side of [1, -1]) {
    const mesh = new Mesh(new CylinderGeometry(0.004, 0.004, length, 8), material);
    mesh.position.y = side * (1 + length / 2);
    group.add(mesh);
  }
  return group;
};

/**
 * 地球表面的经纬网格。位置由着色器从 uv 算出（要能摊平成地图），
 * 不用 SphereGeometry 是因为它两极的 uv 有半格错位，摊平后边缘对不齐。
 */
export const createEarthGrid = (): PlaneGeometry =>
  new PlaneGeometry(1, 1, 192, 96);

/** 整组淡入淡出，保留各材质原本的透明度 */
export const setOpacity = (root: Object3D, factor: number) => {
  root.visible = factor > 0;
  root.traverse(object => {
    const { material } = object as Partial<Mesh>;
    if (!(material instanceof Material)) return;
    if (material.userData.baseOpacity === undefined) {
      material.userData.baseOpacity = material.opacity;
      material.userData.baseTransparent = material.transparent;
    }
    material.opacity = material.userData.baseOpacity * factor;
    material.transparent = material.userData.baseTransparent || factor < 1;
  });
};
