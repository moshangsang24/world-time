# 地球贴图

| 文件 | 内容 | 来源 |
|---|---|---|
| `earth-day*.webp` | 白天卫星图 | NASA Blue Marble: Next Generation（2004 年 12 月，含地形与海底） |
| `earth-day-8k.webp` | 放大时才用的 8K 白天图 | 颜色取自上面那张，细节取自同系列的夏季版 Blue Marble 瓦片（公开 S3 `com.modestmaps.bluemarble`，第 6 级） |
| `earth-clouds.webp`、`earth-clouds-small.webp` | 云量（灰度，越白越厚） | npm 包 `earth-visualization` 1.1.0（MIT，自述图片为 NASA 公有领域影像）的云图，去掉薄云、淡化两极 |
| `earth-lights*.webp` | 城市灯光（灰度） | NASA Black Marble，去掉了底图颜色，只留灯光 |
| `earth-poster.webp` | 加载时的占位图 256×256：上半白天（已叠加海色），下半灯光 | 由上面两张的小图和水面遮罩缩成，构建时内嵌进首屏包 |
| `earth-relief.webp` | 地形高度（灰度） | `three-globe` 示例素材 `earth-topology.png` |
| `earth-water.webp` | 水面遮罩（海白陆黑） | 用 `world-atlas` 的 Natural Earth 1:50m 陆地数据生成 |
| `moon.webp`、`moon-small.webp` | 月面颜色 | NASA SVS 4720 “CGI Moon Kit”（月球勘测轨道器 LROC 影像，公有领域） |
| `moon-slopes.webp` | 月面坡度（R 东西向、G 南北向，满量程 ±0.5） | 由 USGS 官方的 LRO LOLA 高程模型 `Lunar_LRO_LOLA_Global_LDEM_118m_Mar2014` 计算 |

- 前三张的文件取自 npm 包 `three-globe` 2.45.7（MIT）的 `example/img/`，再压缩成 WebP。
- 该包没有注明每张图的原始出处。白天和夜晚两张是按画面内容认出的 NASA 影像（NASA 影像一般不受版权限制，可自由使用）；地形图的原始出处**未能确认**。制作时开发环境无法访问 NASA 网站，没有逐张比对原图。
- 8K 图只叠加明暗细节、不取颜色，换图时才不会变色；两张季节不同（有雪）处和南纬 55° 以南（瓦片有拼接缺陷）不叠加。
- 月面颜色取自 GitHub 上的一份 4K 副本，与另一份注明 NASA SVS 4720 出处的 2K 版本比对，内容一致。高程直接从 USGS 的公开存储读取。
- 投影都是等距圆柱（经度 -180 到 180，纬度 90 到 -90）。`-small` 是先行显示的低清版。
