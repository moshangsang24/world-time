import {
  Color,
  type DataTexture,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
} from 'three';

// 地形整块放在显卡里：顶点高度、法线和颜色都从一张高度贴图算出来，
// 每次变化只需上传这张贴图，不用在 JS 里重算几十万个顶点。

/** 整块模型的边长（场景单位） */
export const TILE = 10;
/** 高度 1 对应的场景高度 */
export const HEIGHT_SCALE = 2.75;

export interface TerrainUniforms {
  /** R 高度，G 河流强度 0–1 */
  field: { value: DataTexture };
  gridSize: { value: number };
}

/** 颜色写成线性空间的 GLSL 常量 */
const glsl = (hex: string): string => {
  const { r, g, b } = new Color(hex);
  return `vec3(${[r, g, b].map(value => value.toFixed(5)).join(', ')})`;
};

const FIELD = /* glsl */ `
  uniform highp sampler2D field;
  uniform float gridSize;
  vec2 fieldAt(ivec2 cell) {
    return texelFetch(field, clamp(cell, ivec2(0), ivec2(int(gridSize) - 1)), 0).rg;
  }
`;

const NOISE = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x),
      f.y
    );
  }
`;

const CELL = /* glsl */ `
  ivec2 cell = ivec2(round((position.xz / ${TILE.toFixed(1)} + 0.5) * (gridSize - 1.0)));
  vec2 fieldValue = fieldAt(cell);
`;

export const createTerrainMaterial = (
  uniforms: TerrainUniforms
): MeshStandardMaterial => {
  const material = new MeshStandardMaterial({ roughness: 0.95 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${FIELD}
        varying vec3 vGround; // 高度、坡度、河流
        varying vec2 vPlace;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `${CELL}
        float stepSize = ${TILE.toFixed(1)} / (gridSize - 1.0);
        vec2 rise = vec2(
          fieldAt(cell + ivec2(1, 0)).r - fieldAt(cell - ivec2(1, 0)).r,
          fieldAt(cell + ivec2(0, 1)).r - fieldAt(cell - ivec2(0, 1)).r
        ) * ${HEIGHT_SCALE.toFixed(3)} / (2.0 * stepSize);
        vec3 objectNormal = normalize(vec3(-rise.x, 1.0, -rise.y));
        vGround = vec3(fieldValue.r, length(rise), fieldValue.g);
        vPlace = position.xz;`
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position.x, fieldValue.r * ${HEIGHT_SCALE.toFixed(3)}, position.z);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${NOISE}
        varying vec3 vGround;
        varying vec2 vPlace;`
      )
      .replace(
        '#include <color_fragment>',
        `
        float height = vGround.x;
        float slope = vGround.y;
        float grain = valueNoise(vPlace * 42.0);
        float patchy = valueNoise(vPlace * 5.0);
        #define BLEND(tint, amount) ground = mix(ground, tint, clamp(amount, 0.0, 1.0))
        vec3 ground;
        if (height < 0.0) {
          ground = mix(${glsl('#b9b083')}, ${glsl('#3d5a63')}, clamp(-height * 5.0, 0.0, 1.0));
        } else {
          ground = ${glsl('#d9c48f')};
          BLEND(${glsl('#7f9a4a')}, (height - 0.011 - grain * 0.005) / 0.012);
          BLEND(${glsl('#4c7038')}, (height - 0.07) / 0.12 * (0.5 + patchy * 0.7));
          BLEND(${glsl('#857a6c')}, (height - 0.38 - grain * 0.05) / 0.14);
          float steep = smoothstep(0.03, 0.08, height);
          BLEND(${glsl('#857a6c')}, (slope - 0.75) / 0.35 * steep);
          BLEND(${glsl('#6a5f55')}, (slope - 1.35) / 0.6 * steep);
          BLEND(${glsl('#f3f6fa')}, (height - 0.49 - patchy * 0.05) / 0.05 * max(0.0, 1.5 - slope * 0.5));
          BLEND(${glsl('#3f9fc4')}, vGround.z);
        }
        diffuseColor.rgb = ground * (0.94 + 0.12 * grain);`
      );
  };
  return material;
};

/** 投影子时顶点也要按同一张高度图抬起来 */
export const createTerrainDepthMaterial = (
  uniforms: TerrainUniforms
): MeshDepthMaterial => {
  const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FIELD}`)
      .replace(
        '#include <begin_vertex>',
        `${CELL}
        vec3 transformed = vec3(position.x, fieldValue.r * ${HEIGHT_SCALE.toFixed(3)}, position.z);`
      );
  };
  return material;
};

export const createWaterMaterial = (
  uniforms: TerrainUniforms
): MeshStandardMaterial => {
  const material = new MeshStandardMaterial({
    roughness: 0.34,
    metalness: 0.05,
    transparent: true,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlace;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvPlace = position.xz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${FIELD}
        ${NOISE}
        varying vec2 vPlace;
        // 浮点贴图不一定支持硬件插值，自己做
        float groundHeight(vec2 place) {
          vec2 grid = (place / ${TILE.toFixed(1)} + 0.5) * (gridSize - 1.0);
          ivec2 cell = ivec2(floor(grid));
          vec2 f = fract(grid);
          return mix(
            mix(fieldAt(cell).r, fieldAt(cell + ivec2(1, 0)).r, f.x),
            mix(fieldAt(cell + ivec2(0, 1)).r, fieldAt(cell + ivec2(1, 1)).r, f.x),
            f.y
          );
        }
        float ripple(vec2 p) {
          return valueNoise(p * vec2(2.2, 3.4)) + 0.5 * valueNoise(p.yx * 5.3 + 7.0);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `
        float depth = -groundHeight(vPlace);
        if (depth < -0.004) discard;
        vec3 water = mix(${glsl('#7fd3c8')}, ${glsl('#3b93ad')}, clamp(depth / 0.055, 0.0, 1.0));
        water = mix(water, ${glsl('#1d4f78')}, clamp((depth - 0.05) / 0.14, 0.0, 1.0));
        float opacity = min(0.93, 0.42 + depth * 5.5);
        // 岸边一圈白沫，外面再有一道断断续续的
        float broken = valueNoise(vPlace * 9.0);
        float foam = 1.0 - smoothstep(0.003, 0.0055, depth + broken * 0.002);
        foam = max(foam, 0.45 * smoothstep(0.0022, 0.0, abs(depth - 0.013 - broken * 0.006)) * step(0.45, broken));
        water = mix(water, ${glsl('#f2fbff')}, foam);
        diffuseColor = vec4(water, max(opacity, foam * 0.85));`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 swell = vec2(
          ripple(vPlace + vec2(0.06, 0.0)) - ripple(vPlace - vec2(0.06, 0.0)),
          ripple(vPlace + vec2(0.0, 0.06)) - ripple(vPlace - vec2(0.0, 0.06))
        ) * 0.32;
        normal = normalize((viewMatrix * vec4(-swell.x, 1.0, -swell.y, 0.0)).xyz);`
      );
  };
  return material;
};
