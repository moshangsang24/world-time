import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
} from 'three';
import { createRandom } from '../core/noise';
import { sampleHeight, type Terrain } from '../core/terrain';
import { HEIGHT_SCALE, TILE } from './materials';

/** 模型底面的高度 */
const BASE = -1.15;

/** 网格平面，顶点高度由着色器决定 */
export const createGrid = (size: number): BufferGeometry => {
  const positions = new Float32Array(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    positions[i * 3] = ((i % size) / (size - 1) - 0.5) * TILE;
    positions[i * 3 + 2] = (Math.floor(i / size) / (size - 1) - 0.5) * TILE;
  }
  const indices = new Uint32Array((size - 1) ** 2 * 6);
  let cursor = 0;
  for (let row = 0; row < size - 1; row++) {
    for (let column = 0; column < size - 1; column++) {
      const i = row * size + column;
      indices.set([i, i + size, i + 1, i + 1, i + size, i + size + 1], cursor);
      cursor += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
};

/** 四面切口：上面一层海水，下面是泥土。地形边缘变化时更新 */
export class Walls {
  readonly soil: Mesh<BufferGeometry, MeshStandardMaterial>;
  readonly water: Mesh<BufferGeometry, MeshBasicMaterial>;

  constructor(private readonly size: number) {
    this.soil = new Mesh(
      this.createStrip([0.36, 0.29, 0.22, 1], [0.13, 0.11, 0.1, 1]),
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 1,
        side: DoubleSide,
      })
    );
    this.water = new Mesh(
      this.createStrip([0.03, 0.2, 0.36, 0.8], [0.02, 0.1, 0.22, 0.86]),
      new MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
      })
    );
    this.soil.frustumCulled = false;
    this.water.frustumCulled = false;
  }

  update(heights: Float32Array) {
    const soil = this.soil.geometry.getAttribute('position');
    const water = this.water.geometry.getAttribute('position');
    this.eachEdgeCell((cell, slot) => {
      const ground = heights[cell] * HEIGHT_SCALE;
      soil.setY(slot, ground);
      water.setY(slot + 1, Math.min(0, ground));
    });
    soil.needsUpdate = true;
    water.needsUpdate = true;
  }

  private eachEdgeCell(callback: (cell: number, slot: number) => void) {
    const { size } = this;
    const last = size - 1;
    for (let k = 0; k < size; k++) {
      [k, last * size + last - k, (last - k) * size, k * size + last].forEach(
        (cell, edge) => callback(cell, (edge * size + k) * 2)
      );
    }
  }

  private createStrip(top: number[], bottom: number[]): BufferGeometry {
    const { size } = this;
    const positions = new Float32Array(size * 4 * 2 * 3);
    const normals = new Float32Array(size * 4 * 2 * 3);
    const colors = new Float32Array(size * 4 * 2 * 4);
    const indices: number[] = [];
    const facing = [
      [0, 0, -1],
      [0, 0, 1],
      [-1, 0, 0],
      [1, 0, 0],
    ];
    this.eachEdgeCell((cell, slot) => {
      const x = ((cell % size) / (size - 1) - 0.5) * TILE;
      const z = (Math.floor(cell / size) / (size - 1) - 0.5) * TILE;
      positions.set([x, 0, z, x, BASE, z], slot * 3);
      const normal = facing[Math.floor(slot / (size * 2))];
      normals.set([...normal, ...normal], slot * 3);
      colors.set([...top, ...bottom], slot * 4);
      if ((slot / 2) % size < size - 1) {
        indices.push(slot, slot + 2, slot + 1, slot + 1, slot + 2, slot + 3);
      }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(normals, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    return geometry;
  }
}

/** 树：位置事先撒好，每次按地形挑出能长的 */
export class Forest {
  readonly mesh: InstancedMesh<ConeGeometry, MeshStandardMaterial>;
  private readonly spots: Array<{
    /** 0–1 */
    u: number;
    v: number;
    scale: number;
    color: Color;
    /** 越小越早长出来 */
    order: number;
  }> = [];
  private readonly matrix = new Matrix4();

  constructor(columns: number) {
    const random = createRandom(29);
    const dark = new Color('#3f6a33');
    const light = new Color('#6f8f3f');
    for (let row = 0; row < columns; row++) {
      for (let column = 0; column < columns; column++) {
        this.spots.push({
          u: (column + random()) / columns,
          v: (row + random()) / columns,
          scale: 0.7 + random() * 0.7,
          color: dark.clone().lerp(light, random()),
          order: random(),
        });
      }
    }
    const cone = new ConeGeometry(0.026, 0.085, 5);
    cone.translate(0, 0.036, 0);
    this.mesh = new InstancedMesh(
      cone,
      new MeshStandardMaterial({ roughness: 1, flatShading: true }),
      this.spots.length
    );
    // 先建好颜色缓冲，后面只改内容
    this.mesh.setColorAt(0, dark);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** growth：0 没有树，1 长满 */
  update(terrain: Terrain, rivers: Uint8Array, growth: number) {
    const { size, heights } = terrain;
    let count = 0;
    for (const { u, v, scale, color, order } of this.spots) {
      const age = (growth * 1.4 - order) / 0.4;
      if (age <= 0) continue;
      const column = Math.min(size - 2, Math.max(1, Math.round(u * (size - 1))));
      const row = Math.min(size - 2, Math.max(1, Math.round(v * (size - 1))));
      const index = row * size + column;
      const height = heights[index];
      if (height < 0.028 || height > 0.4 || rivers[index] > 20) continue;
      const slope =
        (Math.hypot(
          heights[index + 1] - heights[index - 1],
          heights[index + size] - heights[index - size]
        ) *
          HEIGHT_SCALE *
          (size - 1)) /
        (2 * TILE);
      if (slope > 0.72) continue;

      const grown = scale * Math.min(1, age);
      const ground = sampleHeight(terrain, u * (size - 1), v * (size - 1));
      this.matrix
        .makeScale(grown, grown, grown)
        .setPosition(
          (u - 0.5) * TILE,
          ground * HEIGHT_SCALE,
          (v - 0.5) * TILE
        );
      this.mesh.setMatrixAt(count, this.matrix);
      this.mesh.setColorAt(count, color);
      count++;
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** 雨丝，在着色器里循环下落 */
export const createRain = (): LineSegments<BufferGeometry, ShaderMaterial> => {
  const random = createRandom(5);
  const positions: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < 900; i++) {
    const x = (random() - 0.5) * TILE;
    const y = random();
    const z = (random() - 0.5) * TILE;
    positions.push(x, y, z, x, y, z);
    ends.push(0, 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(positions), 3)
  );
  geometry.setAttribute('end', new BufferAttribute(new Float32Array(ends), 1));
  const rain = new LineSegments(
    geometry,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 } },
      vertexShader: `
        attribute float end;
        uniform float time;
        varying float vFade;
        void main() {
          float fall = fract(position.y - time * 1.1);
          vec3 place = vec3(position.x + end * 0.03, 0.15 + fall * 4.8 - end * 0.28, position.z);
          vFade = smoothstep(1.0, 0.85, fall) * smoothstep(0.0, 0.06, fall);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
        }
      `,
      fragmentShader: `
        varying float vFade;
        void main() {
          gl_FragColor = vec4(0.75, 0.88, 1.0, 0.42 * vFade);
        }
      `,
    })
  );
  rain.frustumCulled = false;
  rain.visible = false;
  return rain;
};

const RING_POINTS = 96;

/** 贴着地面的笔刷范围 */
export class BrushRing {
  readonly line: LineLoop<BufferGeometry, LineBasicMaterial>;

  constructor() {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(RING_POINTS * 3), 3)
    );
    this.line = new LineLoop(
      geometry,
      new LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
      })
    );
    this.line.frustumCulled = false;
    this.line.renderOrder = 5;
    this.line.visible = false;
  }

  /** x、y、radius 的单位是格子 */
  update(terrain: Terrain, x: number, y: number, radius: number) {
    const last = terrain.size - 1;
    const positions = this.line.geometry.getAttribute('position');
    for (let i = 0; i < RING_POINTS; i++) {
      const angle = (i / RING_POINTS) * Math.PI * 2;
      const column = Math.min(last, Math.max(0, x + Math.cos(angle) * radius));
      const row = Math.min(last, Math.max(0, y + Math.sin(angle) * radius));
      const height = Math.max(0, sampleHeight(terrain, column, row));
      positions.setXYZ(
        i,
        (column / last - 0.5) * TILE,
        height * HEIGHT_SCALE + 0.03,
        (row / last - 0.5) * TILE
      );
    }
    positions.needsUpdate = true;
  }
}
