import { lerp, type Random } from './math';

/** 街上的位置：x 向右，z 向前（米），路面中线是 x = 0 */
export interface Car {
  x: number;
  z: number;
  /** 1 往远处开，-1 迎面开来，0 停着 */
  heading: -1 | 0 | 1;
  speed: number;
  color: readonly [number, number, number];
}

export interface Walker {
  x: number;
  z: number;
  /** 每秒走多少米，负数是迎面走来 */
  speed: number;
  phase: number;
  umbrella: readonly [number, number, number];
}

const FAR = 112;
const NEAR = 4.5;
const LANE = { away: 2.4, toward: -2.5 };
const CAR_COLORS = [
  [120, 54, 50],
  [62, 84, 104],
  [70, 74, 86],
  [150, 146, 140],
  [48, 82, 74],
  [150, 108, 54],
] as const;
const UMBRELLAS = [
  [196, 60, 58],
  [230, 178, 70],
  [74, 120, 170],
  [120, 150, 120],
  [200, 110, 130],
  [90, 90, 120],
] as const;

const PARKED: readonly Car[] = [
  { x: 4.35, z: 13.5, heading: 0, speed: 0, color: CAR_COLORS[1] },
  { x: -4.4, z: 18.5, heading: 0, speed: 0, color: CAR_COLORS[0] },
  { x: -4.4, z: 27, heading: 0, speed: 0, color: CAR_COLORS[2] },
  { x: 4.4, z: 41, heading: 0, speed: 0, color: CAR_COLORS[3] },
];

/** 几点钟街上有多热闹，0–1 */
export const bustle = (hour: number): number => {
  const points: ReadonlyArray<[number, number]> = [
    [0, 0.15],
    [4, 0.04],
    [6, 0.2],
    [8.5, 0.9],
    [12, 0.8],
    [18.5, 1],
    [21, 0.7],
    [24, 0.15],
  ];
  const next = points.findIndex(([time]) => time > hour);
  if (next <= 0) return points[0][1];
  const [t0, v0] = points[next - 1];
  const [t1, v1] = points[next];
  return lerp(v0, v1, (hour - t0) / (t1 - t0));
};

export class Traffic {
  readonly cars: Car[] = [];
  readonly walkers: Walker[] = [];
  private nextCar = 2;
  private nextWalker = 0;

  constructor(private readonly random: Random) {
    // 一开始街上就有人有车
    this.cars.push(
      { x: LANE.away, z: 22, heading: 1, speed: 8, color: CAR_COLORS[0] },
      { x: LANE.away, z: 62, heading: 1, speed: 8, color: CAR_COLORS[4] },
      { x: LANE.toward, z: 38, heading: -1, speed: 8, color: CAR_COLORS[3] }
    );
    for (const z of [11, 16, 24, 33, 47]) this.addWalker(z);
  }

  get all(): Car[] {
    return [...PARKED, ...this.cars];
  }

  update(dt: number, hour: number) {
    const { random } = this;
    const busy = bustle(((hour % 24) + 24) % 24);
    for (const car of this.cars) car.z += car.heading * car.speed * dt;
    for (const walker of this.walkers) {
      walker.z += walker.speed * dt;
      walker.phase += Math.abs(walker.speed) * dt * 4.4;
    }
    keep(this.cars, car => car.z > NEAR && car.z < FAR);
    keep(this.walkers, walker => walker.z > NEAR && walker.z < 72);

    this.nextCar -= dt * busy;
    if (this.nextCar <= 0) {
      this.nextCar = 2.5 + random() * 7;
      const heading = random() < 0.5 ? 1 : -1;
      this.cars.push({
        x: heading > 0 ? LANE.away : LANE.toward,
        z: heading > 0 ? NEAR + 0.1 : FAR - 1,
        heading,
        // 同一条车道速度一样，不会追尾
        speed: 8,
        color: CAR_COLORS[Math.floor(random() * CAR_COLORS.length)],
      });
    }
    this.nextWalker -= dt * busy;
    if (this.nextWalker <= 0 && this.walkers.length < 12) {
      this.nextWalker = 3 + random() * 9;
      this.addWalker(random() < 0.5 ? NEAR + 0.2 : 70);
    }
  }

  private addWalker(z: number) {
    const { random } = this;
    const direction = z < 6 ? 1 : z > 65 ? -1 : random() < 0.5 ? 1 : -1;
    const side = random() < 0.5 ? 1 : -1;
    this.walkers.push({
      x: side * (6.4 + 0.9 * random()),
      z,
      speed: direction * (0.9 + 0.6 * random()),
      phase: random() * 6,
      umbrella: UMBRELLAS[Math.floor(random() * UMBRELLAS.length)],
    });
  }
}

const keep = <T>(list: T[], test: (item: T) => boolean) => {
  for (let index = list.length - 1; index >= 0; index--) {
    if (!test(list[index])) list.splice(index, 1);
  }
};
