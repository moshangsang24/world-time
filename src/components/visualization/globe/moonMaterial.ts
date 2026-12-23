import { ShaderMaterial, type Texture, type Vector3 } from 'three';

/** 月球与地球的半径比，按真实比例 */
export const MOON_RADIUS = 0.2727;
/** 画面中月球到地心的距离（地球半径）。真实距离约 60，会小到看不见 */
export const MOON_DISTANCE = 1.95;

/** 月相由真实的太阳方向照出来，不单独处理 */
export const createMoonMaterial = (
  map: Texture,
  sun: Vector3
): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    uniforms: {
      map: { value: map },
      sun: { value: sun },
      opacity: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vNormal = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      uniform vec3 sun;
      uniform float opacity;
      varying vec2 vUv;
      varying vec3 vNormal;

      void main() {
        float sinAltitude = dot(normalize(vNormal), sun);
        // 没有大气，明暗界线很窄；暗面留一点地球反照的微光
        float lit = smoothstep(-0.02, 0.10, sinAltitude)
          * (0.55 + 0.45 * max(sinAltitude, 0.0));
        vec3 color = texture2D(map, vUv).rgb
          * (lit * 1.75 + vec3(0.012, 0.016, 0.026));
        gl_FragColor = vec4(color, opacity);
        #include <colorspace_fragment>
      }
    `,
  });
