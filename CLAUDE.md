# 世界时间网页（world-time）

## 项目目标

用网页可视化全世界的时间与太阳光照：以一个基准城市的时间为准（默认洛杉矶，用户可切换），通过滚轮前后滚动 ±24 小时、日期滑块前后半年，观察各时区时间与昼夜的变化。运行时的基准一律读 `timeStore.baseZone`（`{ timezone, label, cityId }`），默认值是 `src/data/constants.ts` 的 `DEFAULT_BASE_CITY_ID`；不要在别处硬编码时区名或“洛杉矶时间”文案。

需求与技术方案见 `docs/项目需求文档.md`、`docs/技术方案文档.md`，已完成的修复与功能计划见 `docs/修复方案.md`、`docs/功能方案二.md`、`docs/功能方案三.md`（3D 地球）。**项目需求与技术方案这两份文档描述的是目标态，大量功能尚未实现，不能当作现状依据**；`README.md` 描述的是现状。

## 常用命令

```bash
npm run dev         # http://localhost:3000（vite 配置了 open:true）
npm run type-check  # tsc --noEmit
npm run build       # = tsc && vite build
npm run lint        # 0 error；还有 8 个 warning（no-explicit-any）
npm test            # vitest run，测试文件为 src/**/*.test.{ts,tsx}
```

- Node 18+（Vite 5 要求）。
- 提交前四条命令都要通过；涉及界面的改动另外在 dev 页面确认。
- vitest 配置写在 `vite.config.ts` 的 `test` 字段里（环境 happy-dom，复用同一套别名）。

## 技术栈

React 18 + TypeScript + Vite 5 + Zustand 4 + Luxon + Tailwind CSS 3。
3D 用原生 `three`，不用 React Three Fiber。世界时间里 `three` 只能从 `globe/` 和 `utils/coordinateUtils.ts` 引用（纯数学函数在 `utils/mathUtils.ts`，不依赖 three），这两处都只在懒加载的 `Globe3D` 里用到；在别处引用会让它进入首屏包。

## 架构（以实际挂载为准）

```
main.tsx → App → MainLayout
                    ├─ Header（主题切换、基准时间、实时/偏移状态）
                    ├─ Sidebar → WorldClock → CityTimeCard
                    │            AddCityPanel（在线搜索 + 常用城市）
                    ├─ SettingsPanel（齿轮打开：基准城市、跟随设备时区、云层和月亮开关、卡片样式、主题）
                    ├─ AmbientPanel（lazy，从设置面板进入：锁屏动画的预览和配置）
                    ├─ EarthVisualization（2D/3D 切换、选中城市面板）
                    │     ├─ Globe3D（lazy，默认）→ GlobeScene
                    │     └─ WorldMap2D
                    └─ TimeSlider → TimeTape 或 CityCompare、YearBand（可收起）
```

- **`WorldMap2D`**：单个 `<canvas>` + 等距圆柱投影，地图固定 2:1、在容器内居中留边。绘制逻辑拆在 `components/visualization/map2d/`：
  - `projection.ts`：经纬度 → 画布坐标，**2D 唯一一份**，绘制和点击命中都用它。
  - `worldData.ts`：Natural Earth 1:110m 陆地和国界（`world-atlas` + `topojson-client`）。
  - `drawBaseMap.ts`：海洋、陆地、国界、经纬网。结果缓存在离屏 canvas，只在尺寸或主题变化时重画。跨 ±180° 的多边形用 `traceRing` 展开后平移补画，不要用断开折线的方式画闭合环。
  - `drawNightShade.ts`：按 1° 网格逐格算太阳高度角着色（含曙暮光渐变），再平滑放大。
  - `drawOverlay.ts`：晨昏线、太阳直射点、底部地方平时刻度、城市点与防重叠标签。
  - `palette.ts`：浅色 / 深色 / 卫星三套配色。
  - `drawSatellite.ts`：卫星图样式（`settingsStore.mapStyle`，默认 `satellite`）。按屏幕像素预生成白天、夜晚两张底图，每次重绘用 1° 网格当遮罩合成。明暗公式与 `globe/earthMaterial.ts` 相同，**要一起改**，否则变形动画会变色。素材由 `useSatelliteImages.ts` 加载，没到或失败时用矢量底图。
- **`Globe3D`**（`components/visualization/globe/`）：
  - `Globe3D.tsx`：React 外壳，渲染城市标记的 HTML，把状态推给场景。
  - `GlobeScene.ts`：three.js 场景类，**按需重绘**（改状态后调 `invalidate()`，没有动画时不排帧）。
  - **场景坐标固定在地球上**，地球不自转；动的是太阳方向、星空、时刻环和太空视角的相机。坐标与昼夜计算都在 `astronomy.ts`（纯函数，有测试）。
  - 着色器里的 `sinAltitude` 必须与 `SunPositionCalculator.altitudeAt` 一致，光照向量不要混用视图空间法线。
  - `labelLayout.ts`：标签避让（纯函数）；`sceneObjects.ts`：星空、时刻环、指针、地轴；`earthMaterial.ts`：着色器；`useGlobeGestures.ts`：拖动、捏合、点击、双击、`Ctrl`+滚轮。
  - 月球：`moonMaterial.ts` 的 `MOON_DISTANCE` 是缩短后的画面距离；转到镜头和地球之间时由 `moonVisibility` 淡出。`GlobeMode` 的 `from-moon` 是从月球看地球，`moon` 是绕着月球看月球：此时月球推远到 `MOON_FOCUS_DISTANCE`、镜头围着 `target`（不再是地心）转，高清月面和坡度贴图也在这时才加载。切到 2D 前要先退出 `moon`。
  - **月亮默认关闭**（`settingsStore.showMoon`，设置面板里打开）：关闭时不下载月面贴图，月球、标签、月相、两个月球视角和 2D 图标全部不显示。新增月亮相关界面都要判断它。
  - **加载**：`vite.config.ts` 的 `preloadGlobe` 在 HTML 里就开始下载 3D 代码和第一批贴图（用户停在 2D 时不下载；这些文件改名要同步改 `GLOBE_FILES`，否则构建报错；`three` 是地球和造岛共用的包）。期间由 `GlobePoster` 用内嵌的 `earth-poster.webp` 画一个同位置、同昼夜的占位地球（`poster.ts`，明暗是 `earthMaterial.ts` 的简化版），第一帧画好后淡出。构图公式在 `framing.ts`，两边共用。这三个文件在首屏包里，**不能引用 three**。高清图空闲时才下，只有用户开了省流量才等放大再下（不要按 `effectiveType` 判断，延迟高就会误报慢网）。
  - **云层**（`settingsStore.showClouds`，默认开）：画在 `earthMaterial.ts` 的同一个着色器里，视差和云影都靠偏移取样，没有单独的球面；变形时随 `reveal` 消失。云图固定，由 `cloudDriftAt` 跟着展示时刻往东飘。空闲时才下载，触屏设备用小图。2D 地图没有云。
  - **8K 地球图**：放大到 `DETAIL_ZOOM` 才下载，必须排在 4K 图之后；触屏、省流量或显卡不支持 8192 贴图时不用。
  - 出错（无 WebGL、贴图失败、上下文丢失）由 `EarthVisualization` 退回 2D，不改 `preferredView`。
- **时间控制条**（`components/time/timeline/`）：
  - 指针固定在正中，拖的是带子（`useTapeDrag`），所以向左拖时间前进；可见范围由 `visibleHours(width)` 决定。
  - 天色由太阳高度角算出（`skyColor.ts`），高度角用 `sampleAltitudes` 批量取样（两端精确、中间插值），不要逐点调用 `calculateSunPosition`。
  - **看月亮（`globeMode === 'moon'`）时整条换成按月**：`MoonTape`（每格一天）、`MoonYear`，移动用 `timeStore.moveToTime`，播放用 `startPlayback(速度, 'month')`，滚轮 / 键盘步长在 `useScrollControl` 里切换。时刻本身不变，只换刻度。
  - 展开 / 对比 / 播放速度存在 `settingsStore`（`showYearBand`、`compareCities`、`playbackSpeed`）。
  - 自身要滚动的区域加 `data-native-scroll`，否则滚轮会被拿去调时间。
- **2D ↔ 3D 变形**：
  - 挂载时机在 `useViewTransition.ts`：切换期间地图和地球同时挂载，地球画出重合的第一帧后才隐藏地图。
  - 公式在 `globe/morph.ts`（曲率 0 是平面，1 是单位球），`earthMaterial.ts` 的 `morphPosition` 是同一公式的 GLSL 版，**两处要一起改**。
  - 起点必须与 2D 地图重合：依赖 `fitViewport` 和 `WorldMap2D` 的 `capture()`，`morph.test.ts` 有核对。
  - 变形途中 `GlobeScene.morph < 1`，拖动、缩放无效，转向请求攒到结束后执行。
- **沉浸模式**（`hooks/useImmersive.ts`，只在 `EarthVisualization` 调用一次）：`visualizationStore.immersive` / `idle`。新增浮在地图上的控件要在 `idle` 时淡出。
- **锁屏动画**（`components/ambient/`，只在 3D 里）：沉浸模式控件淡出后再过几秒开始；时间不是实时的时候不放。
  - `config.ts`：配置类型、预设、`playlist`（此刻轮流放哪些镜头）、`sanitizeConfig`。在首屏包里，**不能引用 three**。配置存在 `ambientStore`（`world-time-ambient`），改预设的任意一项就变成 `custom`。
  - `director.ts`：排片。轮流换镜头，插播日出日落和整点；`AmbientStage.tsx` 出文字和换镜头时盖的那层黑，全屏和设置预览共用。
  - `globe/shots.ts`：机位数学（纯函数，有测试）。`planShot` 按此刻的太阳、月亮选景，`poseShot` 给出途中的机位。取景参考和地名在 `globe/regions.ts`。加新镜头要改 `ShotKind`、这两个函数和面板的 `SHOT_INFO`。
  - 场景入口是 `GlobeScene.setAmbient(镜头 | null)`：期间连续重绘、不理会拖动，`null` 时回到用户原来的视角。两个月亮镜头由 `prepareMoon` 按需下载贴图，不受 `showMoon` 影响。
  - 唤醒逻辑在 `useImmersive`：忽略鼠标没动时浏览器补发的 `pointermove`；锁屏时唤醒的那一下不改时间、不选城市。
- 视图选择是 `settingsStore.preferredView`（持久化，默认 `3d`）；视角是 `visualizationStore.globeMode`（不持久化）。
- 贴图在 `src/assets/textures/`，来源见其中的 README。

```
src/components/{common,layout,time,visualization}
src/hooks/  src/store/  src/utils/  src/data/  src/types/
```

各目录有 `index.ts` barrel，但业务代码基本不用；全局样式只在 `src/index.css`。

## 造岛页（`src/island/`，网址 `/island/`）

独立页面，与世界时间只共用 `MathUtils`、`index.css`、React 和 three；不要互相引用组件或 store。入口是 `island/index.html`（Vite 多入口，见 `vite.config.ts` 的 `rollupOptions.input`）。方案见 `docs/造岛方案.md`。

- `core/`：纯函数，有测试，**不引用 three 和 DOM**（要在 Worker 里跑）。高度 0 是海平面，1 约 2000 米；参数都在 512 分辨率下调出，按 `REFERENCE_SIZE` 换算。`erosion.ts` 水滴侵蚀与塌方，`flow.ts` 河流，`rain.ts` 一场雨（40 批的生成器），`generate.ts` 随机岛与起伏，`brush.ts` 笔刷，`history.ts` 时间线。
- `fresh`：捏过但没淋过雨的地方。光滑坡面汇不成河，第一次下雨时按它补上起伏，补过就清零。
- `erosion.worker.ts`：页面收到一批、画完再要下一批，所以停雨只是不再要；用 `requestId` 丢掉过期回复。
- `IslandController.ts`：把地形、Worker、场景、时间线、自动保存（IndexedDB）接在一起，React 用 `useSyncExternalStore` 订阅。
- `scene/`：高度和河流放进一张浮点贴图，顶点、法线、颜色都在着色器里算（`materials.ts`）；网格每边 512，触屏设备 384。按需重绘，下雨时才连续画。
- 笔刷的速度随高度变化时必须平缓，突变会在坡上撑出台阶。

## 混沌实验室（`src/chaos/`，网址 `/chaos/`）

独立页面，不用 three，自己写了很小的 WebGL2 画笔。方案见 `docs/混沌实验室方案.md`。

- `core/`：物理计算，纯函数，有测试。`pendulum.ts` 双摆、`bodies.ts` 三体（步长随距离变小，测试核对能量守恒）、`magnets.ts` 磁铁摆、`lorenz.ts`、`divergence.ts` 分歧曲线。
- `render/maps.ts` 是双摆和磁铁摆方程的 GLSL 版，**和 `core/` 要一起改**。`GridMap.ts` 在显卡里分帧迭代、按帧率调整每帧步数，需要 `EXT_color_buffer_float`，不支持时只隐藏地图。
- `Painter.ts`：坐标是 CSS 像素；输出 alpha 为 0 就是叠加发光，`solid` 才会盖住底下的东西。
- `experiments/`：每个实验实现 `Experiment` 接口；加新实验时在 `ChaosLab.create`、`layout.ts`、`panels.tsx` 各加一处。实验时间除以 `speed` 才是界面上的秒数。
- 画法：少数“主角”拖几秒长的发光轨迹，其余的用 `veil()`（`experiments/types.ts`）按到邻居的距离定亮度，叠在一起时不过曝、散开后退成背景。磁铁摆的轨迹颜色是预先算出的归宿。
- `ChaosLab.ts` 管时钟、画布、地图和当前实验，React 用 `useSyncExternalStore` 订阅；当前实验记在网址的 `#` 后面。

## 窗外（`src/window/`，网址 `/window/`）

独立页面，不用 three，自己写 WebGL2。方案见 `docs/窗外方案.md`。

- `core/`：纯函数和模拟，有测试。`climate.ts` 是天气的因果（用户只给气温、雨雪、时间，雨还是雪、雾、冰花、积雪都由它推出）；`water.ts` 玻璃上的水（细水珠按格子存、不动；大的才是会滑的 `Drop`）；`frost.ts` 冰花生长；`traffic.ts` 车和行人。
- `scene/`：`street.ts` 用 canvas 2D 画静态街景，**不引用 DOM**（在 `street.worker.ts` 里跑，旧浏览器退回主线程），也不要用 `ctx.filter`（Safari 不支持）；`props.ts` 画每帧会动的东西；两者共用 `StreetView` 的透视。`palette.ts` 是一天的配色；`room.ts` 窗框、窗台和布局。
- 街景里每扇窗的随机数要一次取全，否则亮灯比例一变，后面的窗户全跟着变。
- `render/Renderer.ts`：窗外 → 逐级模糊加光斑 → 玻璃合成。细水珠和擦痕画在常驻的贴图上，靠 `GlassWater.takeChanges()` 增量更新；`shaders.ts` 开头写了 y 方向的约定。
- 冰花一次长完，每段记下出生时刻，靠 `frost` 这个数前后播放。
- `WindowScene.ts` 管天气、时钟和每一帧，React 用 `useSyncExternalStore` 订阅。帧率低时自动降分辨率。

## 多个站点

页面清单在 `scripts/world-time-sites.json`（Vite 多入口、`siteUrl`、发布脚本都读它）。发布检查要求：每个页面都有指向其他所有页面的链接（操作条淡出时也要留在 DOM 里），有 `<canvas>` 和清单里 `control` 对应的 `aria-label`。加新页面时，服务器上的清单、nginx 和证书要先配好再合并，否则发布会失败。

## 状态管理与数据流

三份 Zustand store，互不直接调用，跨 store 的聚合放在 hooks 里。

1. **`timeStore`（核心）**：持久化 `selectedCities`、`customCities`、`baseCityId`、`followDeviceZone` 到 `world-time-cities`（`merge` 里校验并丢弃无效数据），时间状态不持久化。
   - `baseZone` 由 `resolveBaseZone()` 从 `baseCityId` / `followDeviceZone` / 城市列表推出；改这几项后调用 `applyBaseZone()`，它只把 `baseTime`、`anchorTime` 换到新时区表示，时刻、暂停状态和偏移都不变。
   - 跟随设备时区：设备时区来自 `TimeCalculator.getDeviceTimeZone()`（测试里 mock 它），实时走秒时检查是否变化；列表里没有同时区城市时 `baseZone.cityId` 为 `null`，标签是“本机时间”。
   - 基准城市不能移除；`setBaseCity` 会关闭跟随设备，城市不在列表里时先加入。
   - `baseTime: DateTime`（Luxon，`baseZone.timezone`）是**唯一时间事实来源**。
   - `timeOffset: number`，单位**分钟**，范围 ±1440。
   - `dayOffset: number`，整天数，范围 ±183，按日历天加减（保持基准时区的钟点）。
   - `moveToTime(毫秒)`：移动到任意时刻（前后半年内），自动拆成 `dayOffset` + `timeOffset`（后者约在 ±12 小时内）。
   - `isPlaying`：`startPlayback(每秒分钟数)` 从当前偏移匀速走到 +24 小时；任何手动调时间都会停止它。
   - `cities` 是由 `selectedCities` 派生出的 `CityTimeData[]`。城市 id 先查 `MAJOR_CITIES`，再查 `customCities`（搜索添加的城市，id 前缀 `custom-`）。
   - `anchorTime`：离开实时模式那一刻冻结的时刻，`baseTime = anchorTime + dayOffset 天 + timeOffset 分钟`；实时模式下为 `null`。
   - 模块加载时自动启动 1s interval（实时模式）并初始化城市，不是 React effect；HMR 时通过 `import.meta.hot.dispose` 清理。
2. **`settingsStore`（persist 到 `world-time-settings`）**：主题、卡片样式 `cardStyle`（`digital` / `analog`）、语言、时间格式等。基准城市不在这里，在 `timeStore`。
3. **`visualizationStore`**：`selectedCity` 是“当前选中城市”的唯一来源，地球、地图和侧栏都读写它；`globeMode` 是 3D 视角。

Hooks 分工：

- `useTimeState`：时间展示，按用户设置重新格式化 `cities` 的时间字符串。
- `useSunPosition`：由 `baseTime` 计算太阳位置、晨昏线、日出日落。
- `useScrollControl({ targetRef, keyboard })`：wheel 只绑在 `targetRef` 上（地图容器、时间控制区各调用一次），keydown 绑在 document 上（只由地图那次调用注册）。
- `useWindowSize` / `useBreakpoint`：响应式（768px 断点）。`isShort`（高度 ≤ 500px，即手机横屏）对应 tailwind 的 `short:` 变体，两处数值要一致；矮屏即使够宽也不显示常驻侧栏。

**滚轮链路**：地图容器 / 时间控制区的 `wheel` → `useScrollControl`（`preventDefault`；只取 `deltaY` 符号，每个事件 **1 分钟**，按住 `Shift` 15 分钟；`Ctrl`+滚轮不处理，留给 3D 缩放；用 `useTimeStore.getState()` 读最新偏移）→ `timeStore.setTimeOffset`（退出实时、冻结锚点、clamp ±1440）→ `updateCityTimes()` 对每个城市 `setZone(city.timezone)` → 组件重渲染 + `WorldMap2D` 重绘（贴缓存底图 → 夜面 → 标注）。侧栏等其他区域保持原生滚动。

**布局**：`MainLayout` 根节点是 `h-screen`，整页不滚动；侧栏列表、弹窗各自内部滚动。往 flex 列里加可滚动内容时记得给父级 `min-h-0`。

**键盘**：`←/→` ±1 分钟（`Shift` ±15）、`Space` 暂停 / 恢复实时、`Home` 回到当前时间并恢复实时、`F` 进出沉浸模式。

## 时间与天文约定（最容易踩坑）

- 一切时间运算用 Luxon `DateTime`；跨时区显示用 `baseTime.setZone(city.timezone).toFormat(...)`。时区缩写（PST/PDT）用 `TimeFormatter.formatZoneAbbr`。
- **不要** `toJSDate()` + `Intl.DateTimeFormat` 且不传 `timeZone`——会按运行环境时区格式化，跨日会显示错星期。`I18nFormatters` 已统一传 `dateTime.zoneName`，新代码优先用 `toFormat`。
- 偏移是**经过的分钟数**（对绝对时刻加减），不是墙上时钟的分钟数；洛杉矶有夏令时，不要改成按本地时间字段加减。
- `CityData.utcOffset` 单位是**小时**，是标准时、**不随夏令时变化**，只是静态参考数据。排序、分组、时差一律用当前真实偏移：`currentTime.offset / 60`、`toFormat('ZZ')` 或 `TimeCalculator.differenceFromZone`。
- 太阳位置来自 `utils/sunCalculations.ts` 的 NOAA 算法（`SunPositionCalculator`），测试里用 `suncalc` 做对照。`SunPosition.declination` / `longitude` 就是直射点的纬度 / 经度，单位是**度**；`suncalc` 返回的是**弧度**。
- 某地太阳高度角用 `SunPositionCalculator.altitudeAt(lat, lng, sunPosition)`；晨昏线用 `calculateDayNightBoundary`（按经度采样，用 `atan` 而不是 `atan2`）。
- 月球用 `utils/moonCalculations.ts`（`MoonCalculator`），误差约 0.1°；**不要用 `suncalc` 的月球函数**，它误差可达 2–3°。组件里用 `useMoon()`。月相图标统一用 `moonLitPath`（SVG 和 canvas 共用）/ `MoonPhaseIcon`，表示从地球北半球看到的样子。
- 白昼阈值：太阳高度角 `> -0.833°`。
- 日出日落用 `SunPositionCalculator.sunTimesFor(cityTime, lat, lng)`（内部用 `suncalc`），按城市当地日期计算，极昼 / 极夜时返回 `polar`。
- 城市的 `isDaytime` 在 `timeStore.updateCityTimes()` 里统一计算，`useTimeStore().cities` 和 `useTimeState().cities` 都可以直接用，不要在组件里另算一套。
- 经纬度 → 3D 统一用 `CoordinateUtils.latLngToVector3`：入参是**度**；北极是 `+Y`；`lng=0 → +X`，`lng=+90 → -Z`；默认半径 1。逆变换是 `vector3ToLatLng`。这是唯一一份，不要再复制。
- 真太阳时用 `SunPositionCalculator.solarTimeAt` / `solarMinusClock`；二分二至用 `findSeasonMarks`。

## 城市搜索

- `utils/geocoding.ts` 调用 Open-Meteo 地理编码接口（无 key，支持中文），在**用户浏览器里**发请求。本开发容器的网络代理会拦截该域名，页面测试里用 Playwright `page.route` 模拟响应；单元测试用 `vi.stubGlobal('fetch', ...)`。
- 在线结果若与某个预置城市同时区且经纬度相差 < 0.3°，按预置城市添加，避免重复。
- 城市卡片的时区缩写用 `TimeFormatter.formatZoneAbbr`：有通用缩写的显示 `PST` / `GMT`，否则显示 `UTC+09:00`。

## 代码约定

- 2 空格、单引号、分号、printWidth 80（`.prettierrc`）；实际项目未强制跑 Prettier。
- 组件用**命名导出** `export const X: React.FC<Props> = ...`，只有 `App` 用 default export；Props 接口写在组件文件内。
- Hook `useXxx.ts`；store `xxxStore.ts` 导出 `useXxxStore`；工具类是 PascalCase 静态方法类（`TimeCalculator` / `TimeFormatter` / `SunPositionCalculator`）。
- 注释和 UI 文案用中文，标识符英文。
- 样式全部 Tailwind utility（`primary` 色阶 50–900 已补齐，与 blue 一致），`darkMode: 'class'`，主题由 `settingsStore` 在 `<html>` 上加 `light` / `dark`；不用 `@apply`、CSS Modules 或组件级 CSS 文件。
- import：跨目录用别名，同目录用相对路径，两种风格并存。可用别名：`@`、`@components`、`@utils`、`@hooks`、`@store`、`@data`。
  - **没有 `@types` 别名**（已删除，TypeScript 会把它当成 `node_modules/@types` 下的声明包）。类型导入用 `@/types/...` 或相对路径。
- 新增城市：在 `src/data/cities.ts` 的 `MAJOR_CITIES` 里补 IANA 时区、经纬度、国家、静态 `utcOffset`（只用于排序/分组）。

## 已知问题

所有 bug、技术债与文档差异统一记录在 **`docs/当前问题.md`**，按 P0 / P1 / P2 分级，附位置、现象、影响与修复建议。改动相关模块前先读该文档；修好一条就把对应条目勾选为完成。
