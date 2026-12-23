import { ShaderMaterial, Texture, type Vector3 } from 'three';

/** 月球与地球的半径比，按真实比例 */
export const MOON_RADIUS = 0.2727;
/** 画面中月球到地心的距离（地球半径）。真实距离约 60，会小到看不见 */
export const MOON_DISTANCE = 1.95;
/** "看月亮"时把月球推远，镜头绕它转才不会撞进地球 */
export const MOON_FOCUS_DISTANCE = 6;

/** 坡度贴图的满量程是 ±0.5；略微夸张一点，环形山更清楚 */
export const MOON_SLOPE_SCALE = 0.5 * 1.3;

export interface MoonTextures {
  map: Texture;
  /** 地形坡度：R 为东西向，G 为南北向，0.5 表示平坦；没有时按光滑球面 */
  slopes: Texture | null;
}

/** 月相由真实的太阳方向照出来，不单独处理；坡度让明暗交界处的环形山有起伏 */
export const createMoonMaterial = (
  { map, slopes }: MoonTextures,
  sun: Vector3
): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    uniforms: {
      map: { value: map },
      slopes: { value: slopes ?? new Texture() },
      relief: { value: slopes ? MOON_SLOPE_SCALE : 0 },
      sun: { value: sun },
      opacity: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vEast;
      varying vec3 vPosition;
      void main() {
        vUv = uv;
        mat3 rotation = mat3(modelMatrix);
        vNormal = rotation * normal;
        vEast = rotation * cross(vec3(0.0, 1.0, 0.0), normal);
        vPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      uniform sampler2D slopes;
      uniform float relief;
      uniform vec3 sun;
      uniform float opacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vEast;
      varying vec3 vPosition;

      void main() {
        vec3 normal = normalize(vNormal);
        vec3 view = normalize(cameraPosition - vPosition);

        vec3 surface = normal;
        if (relief > 0.0) {
          vec3 east = normalize(vEast + vec3(1e-6, 0.0, 0.0));
          vec3 north = cross(normal, east);
          vec2 slope = texture2D(slopes, vUv).rg * 2.0 - 1.0;
          surface = normalize(normal - (east * slope.x + north * slope.y) * relief);
        }

        // 月壤的反光（Lommel–Seeliger）：满月时整个圆面一样亮，边缘不变暗
        float incidence = max(dot(surface, sun), 0.0);
        float emission = max(dot(normal, view), 0.0);
        float reflected = 2.0 * incidence / (incidence + emission + 0.05);
        // 整体已在背阳面时，朝阳的坡也照不到
        float lit = min(reflected, 1.25)
          * smoothstep(-0.05, 0.05, dot(normal, sun));

        // 原图反差偏低，稍微拉开月海与高地
        vec3 albedo = pow(texture2D(map, vUv).rgb, vec3(1.5)) * 1.9;
        // 暗面留一点地球反照的微光
        vec3 color = albedo * (lit + vec3(0.010, 0.014, 0.022));
        gl_FragColor = vec4(color, opacity);
        #include <colorspace_fragment>
      }
    `,
  });
