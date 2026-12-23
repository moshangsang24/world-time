# 地球贴图

| 文件 | 内容 | 来源 |
|---|---|---|
| `earth-day*.webp` | 白天卫星图 | NASA Blue Marble: Next Generation（2004 年 12 月，含地形与海底） |
| `earth-lights*.webp` | 城市灯光（灰度） | NASA Black Marble，去掉了底图颜色，只留灯光 |
| `earth-relief.webp` | 地形高度（灰度） | `three-globe` 示例素材 `earth-topology.png` |
| `earth-water.webp` | 水面遮罩（海白陆黑） | 用 `world-atlas` 的 Natural Earth 1:50m 陆地数据生成 |
| `moon.webp` | 月面 | three.js 仓库示例素材 `moon_1024.jpg`（MIT），仓库没有注明更早的出处 |

- 前三张的文件取自 npm 包 `three-globe` 2.45.7（MIT）的 `example/img/`，再压缩成 WebP。
- 该包没有注明每张图的原始出处。白天和夜晚两张是按画面内容认出的 NASA 影像（NASA 影像一般不受版权限制，可自由使用）；地形图的原始出处**未能确认**。制作时开发环境无法访问 NASA 网站，没有逐张比对原图。
- 投影都是等距圆柱（经度 -180 到 180，纬度 90 到 -90）。`-small` 是先行显示的低清版。
