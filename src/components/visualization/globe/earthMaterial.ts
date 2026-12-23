import {
  AdditiveBlending,
  BackSide,
  DoubleSide,
  ShaderMaterial,
  Texture,
  Vector3,
} from 'three';

export interface EarthTextures {
  day: Texture; // 白天卫星图
  lights: Texture; // 城市灯光（灰度）
  relief: Texture; // 地形高度（灰度）
  water: Texture; // 水面遮罩：海为 1，陆地为 0
}

/** 云离地面的高度（地球半径为 1），比实际夸张，凑近时才看得出层次 */
const CLOUD_HEIGHT = 0.007;

/** 大气层外缘半径 */
export const ATMOSPHERE_RADIUS = 1.11;

// 所有向量都在场景坐标系（固定在地球上）里算，光照不会跟着镜头转。
export const createEarthMaterial = (
  textures: EarthTextures,
  sun: Vector3
): ShaderMaterial =>
  new ShaderMaterial({
    // 卷成球之前能从缝隙看到内侧
    side: DoubleSide,
    uniforms: {
      dayMap: { value: textures.day },
      lightsMap: { value: textures.lights },
      reliefMap: { value: textures.relief },
      waterMap: { value: textures.water },
      sun: { value: sun },
      curvature: { value: 1 }, // 0 平面地图，1 地球，见 morph.ts
      mapTexture: { value: new Texture() }, // 2D 地图的画面
      mapMix: { value: 0 },
      reveal: { value: 1 },
      cloudMap: { value: null as Texture | null },
      cloudAmount: { value: 0 }, // 0 没有云，1 完整显示
      cloudDrift: { value: 0 }, // 云向东飘了多少圈
    },
    vertexShader: `
      uniform float curvature;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vPosition;
      const float PI = 3.141592653589793;

      // 与 morph.ts 的 morphPoint 是同一个公式
      vec3 morphPosition(float lat, float lng) {
        float k = max(curvature, 1e-4);
        float phi = lat * k;
        float theta = lng * k;
        float sinHalfPhi = sin(phi * 0.5);
        float sinHalfTheta = sin(theta * 0.5);
        return vec3(
          1.0 - 2.0 * (sinHalfPhi * sinHalfPhi * cos(theta)
            + sinHalfTheta * sinHalfTheta) / k,
          sin(phi) / k,
          -cos(phi) * sin(theta) / k
        );
      }

      void main() {
        vUv = uv;
        float lng = (uv.x - 0.5) * 2.0 * PI;
        float lat = (uv.y - 0.5) * PI;
        // 地理法线与变形无关，所以变形途中昼夜始终正确
        vNormal = vec3(cos(lat) * cos(lng), sin(lat), -cos(lat) * sin(lng));
        vPosition = morphPosition(lat, lng);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vPosition, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D dayMap;
      uniform sampler2D lightsMap;
      uniform sampler2D reliefMap;
      uniform sampler2D waterMap;
      uniform sampler2D mapTexture;
      uniform float mapMix;
      uniform float reveal;
      uniform vec3 sun;
      uniform sampler2D cloudMap;
      uniform float cloudAmount;
      uniform float cloudDrift;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vPosition;

      // 从地面这一点沿 direction 看上去，穿过云层的地方有多少云
      float cloudToward(vec3 direction, vec3 normal, vec3 east, vec3 north) {
        vec3 offset = direction / max(dot(direction, normal), 0.22) * ${CLOUD_HEIGHT.toFixed(4)};
        float narrowing = max(length(normal.xz), 0.1);
        vec2 shift = vec2(
          dot(offset, east) / narrowing * 0.1591549,
          dot(offset, north) * 0.3183099
        );
        return texture2D(cloudMap, vUv + shift - vec2(cloudDrift, 0.0)).r;
      }

      void main() {
        vec3 normal = normalize(vNormal);
        vec3 view = normalize(cameraPosition - vPosition);

        // 由地形图求坡度，让山脉在晨昏线附近有明暗
        vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), normal) + vec3(1e-6, 0.0, 0.0));
        vec3 north = cross(normal, east);
        vec2 texel = vec2(1.0 / 2048.0, 1.0 / 1024.0);
        float slopeEast = texture2D(reliefMap, vUv + vec2(texel.x, 0.0)).r
          - texture2D(reliefMap, vUv - vec2(texel.x, 0.0)).r;
        float slopeNorth = texture2D(reliefMap, vUv + vec2(0.0, texel.y)).r
          - texture2D(reliefMap, vUv - vec2(0.0, texel.y)).r;
        vec3 surface = normalize(normal - (east * slopeEast + north * slopeNorth) * 1.8);

        // sinAltitude 就是太阳高度角的正弦，与 altitudeAt 一致
        float sinAltitude = dot(normal, sun);
        // 从太阳低于地平线约 6°（民用曙暮光）过渡到高于约 9°
        float daylight = smoothstep(-0.105, 0.155, sinAltitude);

        vec3 land = texture2D(dayMap, vUv).rgb;
        float water = texture2D(waterMap, vUv).r;

        // 白天
        vec3 day = land * 2.0 * (0.22 + 1.05 * max(dot(surface, sun), 0.0));
        day += water * vec3(0.010, 0.042, 0.092) * (0.3 + max(sinAltitude, 0.0));
        float glint = pow(max(dot(reflect(-sun, normal), view), 0.0), 24.0);
        day += reveal * water * glint * vec3(0.55, 0.72, 0.85) * 0.10;

        float cloud = 0.0;
        if (cloudAmount > 0.0) {
          cloud = cloudToward(view, normal, east, north) * cloudAmount * reveal;
          // 云影：朝太阳看过去有云挡着
          float shadow = cloudToward(sun, normal, east, north) * cloudAmount * reveal;
          day *= 1.0 - 0.5 * shadow * smoothstep(0.0, 0.2, sinAltitude);
          // 太阳低的时候云是暖色的
          vec3 sunlit = mix(vec3(1.0, 0.60, 0.40), vec3(1.0), smoothstep(0.02, 0.3, sinAltitude));
          day = mix(day, sunlit * (0.10 + 0.86 * max(sinAltitude, 0.0)), cloud * 0.94);
        }

        // 夜晚：极暗的地表加城市灯光
        float light = texture2D(lightsMap, vUv).r;
        vec3 night = land * vec3(0.045, 0.065, 0.13) + vec3(0.002, 0.004, 0.012);
        night += vec3(1.0, 0.70, 0.34) * pow(light, 1.25) * 1.7;
        // 云遮住一部分灯光，也被灯光从下面照亮一点
        night = mix(night, night * 0.3 + vec3(0.010, 0.015, 0.028), cloud * 0.85);

        vec3 color = mix(night, day, daylight);

        // 晨昏线上淡淡的暖色
        float dusk = (sinAltitude - 0.02) / 0.06;
        color += vec3(0.85, 0.36, 0.14) * exp(-dusk * dusk) * 0.022;

        // 边缘的大气
        float rim = pow(1.0 - max(dot(normal, view), 0.0), 3.4);
        color += reveal * vec3(0.26, 0.55, 1.0) * rim
          * (0.05 + 0.48 * smoothstep(-0.2, 0.4, sinAltitude));

        if (mapMix > 0.0) {
          color = mix(color, texture2D(mapTexture, vUv).rgb, mapMix);
        }
        if (!gl_FrontFacing) color *= 0.3;

        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

export const createAtmosphereMaterial = (sun: Vector3): ShaderMaterial =>
  new ShaderMaterial({
    side: BackSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      sun: { value: sun },
      reveal: { value: 1 },
      haze: { value: 0 }, // 0 远看的厚光晕，1 低空看的薄大气
      warmth: { value: 0 }, // 朝太阳方向的地平线有多红
    },
    vertexShader: `
      varying vec3 vPosition;
      void main() {
        vPosition = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 sun;
      uniform float reveal;
      uniform float haze;
      uniform float warmth;
      varying vec3 vPosition;
      const float OUTER = ${ATMOSPHERE_RADIUS.toFixed(3)};

      void main() {
        // 视线离地心最近处的高度决定亮度，越贴近地表越亮
        vec3 ray = normalize(vPosition - cameraPosition);
        vec3 closest = cameraPosition - ray * dot(cameraPosition, ray);
        float height = length(closest);
        float low = clamp((OUTER - height) / (OUTER - 1.0), 0.0, 1.0);
        float glow = pow(low, mix(3.0, 11.0, haze));
        float lit = smoothstep(-0.25, 0.35, dot(normalize(closest), sun));

        vec3 sky = vec3(0.28, 0.58, 1.0) * glow * (0.04 + 0.7 * lit)
          * mix(1.0, 1.25, haze);

        if (warmth > 0.0) {
          float toward = pow(smoothstep(0.62, 1.0, dot(ray, sun)), 2.2);
          sky += warmth * toward * (
            vec3(1.0, 0.42, 0.12) * pow(low, 16.0) * 1.5
            + vec3(1.0, 0.75, 0.5) * pow(low, 50.0) * 0.9
            + vec3(0.25, 0.40, 0.90) * pow(low, 8.0) * 0.35
          );
        }

        gl_FragColor = vec4(reveal * sky, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
