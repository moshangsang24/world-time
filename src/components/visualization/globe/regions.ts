import { MathUtils } from '@utils/mathUtils';

interface Region {
  name: string;
  latitude: number;
  longitude: number;
  /** 从低空看有多值得一看：夜里灯光多、海岸线好认的分高 */
  interest: number;
}

const region = (
  name: string,
  latitude: number,
  longitude: number,
  interest: number
): Region => ({ name, latitude, longitude, interest });

/** 锁屏镜头的取景参考，也用来说明画面在哪里 */
const REGIONS: readonly Region[] = [
  region('日本', 36, 138, 1),
  region('朝鲜半岛', 37, 127.5, 1),
  region('华东', 31, 119, 1),
  region('华北', 38, 115, 0.95),
  region('华南', 23.5, 113, 1),
  region('中国东北', 45, 126, 0.7),
  region('四川盆地', 30, 105, 0.8),
  region('青藏高原', 33, 88, 0.45),
  region('新疆', 41, 85, 0.4),
  region('蒙古', 46, 104, 0.35),
  region('西伯利亚', 61, 100, 0.2),
  region('中南半岛', 16, 102, 0.85),
  region('菲律宾', 13, 122.5, 0.8),
  region('马来群岛', 0, 112, 0.6),
  region('爪哇岛', -7, 110, 0.9),
  region('印度', 22, 78, 1),
  region('孟加拉湾', 14, 88, 0.45),
  region('阿拉伯海', 14, 64, 0.4),
  region('波斯湾', 26.5, 52, 0.95),
  region('伊朗高原', 33, 55, 0.7),
  region('阿拉伯半岛', 22, 46, 0.6),
  region('中亚', 43, 66, 0.4),
  region('高加索', 42, 44, 0.75),
  region('东地中海', 34, 30, 0.95),
  region('尼罗河', 27, 31.5, 1),
  region('意大利', 42, 13, 1),
  region('西欧', 48.5, 4, 1),
  region('中欧', 50, 15, 0.95),
  region('伊比利亚半岛', 40, -4, 0.95),
  region('北欧', 61, 15, 0.6),
  region('东欧平原', 54, 36, 0.75),
  region('撒哈拉', 23, 8, 0.4),
  region('西非', 8, 0, 0.6),
  region('中非', 0, 21, 0.3),
  region('东非', 0, 37, 0.5),
  region('南部非洲', -27, 26, 0.7),
  region('马达加斯加', -19, 47, 0.45),
  region('印度洋', -20, 78, 0.1),
  region('澳大利亚东部', -32, 149, 0.75),
  region('澳大利亚西部', -28, 121, 0.4),
  region('新西兰', -41, 174, 0.6),
  region('珊瑚海', -16, 158, 0.25),
  region('西太平洋', 14, 150, 0.12),
  region('北太平洋', 38, 178, 0.1),
  region('夏威夷', 20.5, -157, 0.35),
  region('南太平洋', -28, -130, 0.08),
  region('东太平洋', 2, -115, 0.1),
  region('阿拉斯加', 63, -152, 0.35),
  region('美国西海岸', 37, -120, 0.95),
  region('落基山', 42, -108, 0.55),
  region('北美五大湖', 43, -84, 1),
  region('美国东海岸', 38, -77, 1),
  region('墨西哥湾', 27, -90, 0.95),
  region('加拿大北部', 60, -100, 0.2),
  region('墨西哥', 20, -101, 0.85),
  region('加勒比海', 17, -72, 0.7),
  region('安第斯山', -15, -72, 0.55),
  region('亚马孙', -5, -60, 0.35),
  region('巴西东南', -22, -46, 0.95),
  region('拉普拉塔河', -34, -59, 0.85),
  region('巴塔哥尼亚', -46, -70, 0.4),
  region('北大西洋', 38, -42, 0.1),
  region('南大西洋', -25, -15, 0.08),
  region('格陵兰', 72, -41, 0.3),
  region('北冰洋', 84, 0, 0.1),
  region('南大洋', -58, 40, 0.08),
  region('南极洲', -80, 90, 0.15),
];

const separation = (
  a: { latitude: number; longitude: number },
  latitude: number,
  longitude: number
): number => {
  const phi1 = MathUtils.degToRad(a.latitude);
  const phi2 = MathUtils.degToRad(latitude);
  const lambda = MathUtils.degToRad(longitude - a.longitude);
  const cosine =
    Math.sin(phi1) * Math.sin(phi2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.cos(lambda);
  return MathUtils.radToDeg(Math.acos(MathUtils.clamp(cosine, -1, 1)));
};

export const nearestRegion = (latitude: number, longitude: number): string => {
  let best = REGIONS[0];
  let bestDistance = Infinity;
  for (const item of REGIONS) {
    const distance = separation(item, latitude, longitude);
    if (distance < bestDistance) {
      best = item;
      bestDistance = distance;
    }
  }
  return best.name;
};

/** 这一带有多值得一看，0–1 */
export const interestAt = (latitude: number, longitude: number): number =>
  REGIONS.reduce((highest, item) => {
    const distance = separation(item, latitude, longitude) / 14;
    return Math.max(highest, item.interest * Math.exp(-distance * distance));
  }, 0);
