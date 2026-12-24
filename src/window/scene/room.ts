import { clamp, createRandom } from '../core/math';

// 屋里这一侧：窗框、窗台、杯子和盆栽。画在盖着玻璃的透明画布上，换尺寸时才重画。

export interface RoomLayout {
  /** 玻璃的位置 */
  left: number;
  top: number;
  width: number;
  height: number;
  sill: number;
  /** 杯口中心，热气从这里冒出来 */
  cup: { x: number; y: number; scale: number };
}

export const layoutRoom = (width: number, height: number): RoomLayout => {
  const narrow = width < 1024;
  const short = height < 500;
  const frame = Math.round(clamp(Math.min(width, height) * 0.033, 8, 40));
  // 窄屏的操作条有两行，窗台要高一些
  const sill = short ? 62 : narrow ? 176 : Math.round(clamp(height * 0.107, 92, 132));
  const scale = clamp(Math.min(width / 1500, height / 1050), short ? 0.42 : 0.5, 1.1);
  const base = height - sill + (narrow || short ? 24 : sill * 0.62);
  return {
    left: frame,
    top: frame,
    width: width - frame * 2,
    height: height - frame - sill,
    sill,
    cup: {
      x: width - (narrow ? 66 : 250 * scale),
      y: base - 116 * scale,
      scale,
    },
  };
};

export const paintRoom = (
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  pixelRatio: number,
  layout: RoomLayout
) => {
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(pixelRatio, pixelRatio);
  const random = createRandom(5);
  const { left: frame, sill } = layout;
  const edge = height - sill;

  const wood = (
    x: number,
    y: number,
    w: number,
    h: number,
    vertical: boolean,
    colors: [string, string]
  ) => {
    const shade = vertical
      ? g.createLinearGradient(x, 0, x + w, 0)
      : g.createLinearGradient(0, y, 0, y + h);
    shade.addColorStop(0, colors[0]);
    shade.addColorStop(1, colors[1]);
    g.fillStyle = shade;
    g.fillRect(x, y, w, h);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    const across = vertical ? w : h;
    const along = vertical ? h : w;
    for (let index = 0; index < across / 2.6; index++) {
      const tint = random() < 0.5 ? '255,190,140' : '0,0,0';
      g.strokeStyle = `rgba(${tint},${0.02 + 0.05 * random()})`;
      g.lineWidth = 0.5 + random();
      g.beginPath();
      const offset = random() * across;
      for (let step = 0; step <= 30; step++) {
        const a = (along * step) / 30;
        const b = offset + 2 * Math.sin(step * 0.4 + index);
        if (vertical) g.lineTo(x + b, y + a);
        else g.lineTo(x + a, y + b);
      }
      g.stroke();
    }
    g.restore();
  };

  wood(0, 0, width, frame, false, ['#2a1e1e', '#3a2a26']);
  wood(0, 0, frame, height, true, ['#2a1e1e', '#3a2a26']);
  wood(width - frame, 0, frame, height, true, ['#3a2a26', '#2a1e1e']);
  g.fillStyle = 'rgba(255,206,160,.16)';
  g.fillRect(frame - 2, frame - 2, width - frame * 2 + 4, 2);
  g.fillRect(frame - 2, frame, 2, edge - frame);
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.fillRect(width - frame, frame, 3, edge - frame);

  wood(0, edge, width, sill, false, ['#3a2a26', '#2a1e1e']);
  const surface = g.createLinearGradient(0, edge, 0, height);
  surface.addColorStop(0, 'rgba(255,196,138,.32)');
  surface.addColorStop(0.08, 'rgba(255,186,128,.14)');
  surface.addColorStop(1, 'rgba(10,6,10,.55)');
  g.fillStyle = surface;
  g.fillRect(0, edge, width, sill);

  // 窗外的光落在窗台上
  g.save();
  g.beginPath();
  g.rect(0, edge, width, sill);
  g.clip();
  g.globalCompositeOperation = 'screen';
  for (const [at, color] of [
    [0.2, '255,180,100'],
    [0.52, '255,210,160'],
    [0.83, '255,170,96'],
  ] as const) {
    const reach = Math.max(width * 0.17, 120);
    const glow = g.createRadialGradient(width * at, edge, 0, width * at, edge, reach);
    glow.addColorStop(0, `rgba(${color},.2)`);
    glow.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = glow;
    g.fillRect(0, edge, width, sill);
  }
  g.restore();

  const { cup } = layout;
  paintCup(g, cup.x, cup.y + 116 * cup.scale, cup.scale);
  paintPlant(
    g,
    width < 1024 ? 58 : 180 * cup.scale,
    cup.y + 118 * cup.scale,
    cup.scale
  );
};

const shadow = (
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number
) => {
  g.fillStyle = 'rgba(0,0,0,.4)';
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
};

const paintCup = (
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number
) => {
  const [w, h] = [104, 116];
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  shadow(g, 14, 3, w * 0.72, 13);
  g.lineWidth = 15;
  g.strokeStyle = '#b9553f';
  g.beginPath();
  g.ellipse(w * 0.46, -h * 0.52, 32, 32, 0, -1.5, 1.5);
  g.stroke();
  const glaze = g.createLinearGradient(-w / 2, 0, w / 2, 0);
  glaze.addColorStop(0, '#e08a62');
  glaze.addColorStop(0.4, '#c8624a');
  glaze.addColorStop(1, '#6e2f2e');
  g.fillStyle = glaze;
  g.beginPath();
  g.moveTo(-w / 2, -h);
  g.lineTo(-w / 2 + 5, -12);
  g.quadraticCurveTo(-w / 2 + 8, 0, -w / 2 + 22, 0);
  g.lineTo(w / 2 - 22, 0);
  g.quadraticCurveTo(w / 2 - 8, 0, w / 2 - 5, -12);
  g.lineTo(w / 2, -h);
  g.fill();
  for (const [rx, ry, dy, color] of [
    [w / 2, 13, 0, '#f0a47c'],
    [w / 2 - 6, 9.5, 1, '#3a1c18'],
  ] as const) {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(0, -h + dy, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
};

const LEAVES: ReadonlyArray<[number, number, number, string]> = [
  [-1.15, 120, 21, '#2f5a48'],
  [1.1, 128, 21, '#2a4f44'],
  [-0.72, 160, 23, '#3f7459'],
  [0.7, 154, 23, '#386a53'],
  [-0.3, 185, 23, '#4b8564'],
  [0.26, 196, 22, '#447a5e'],
  [0, 150, 20, '#5b9670'],
];

const paintPlant = (
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number
) => {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  shadow(g, 10, 3, 70, 12);
  for (const [angle, length, width, color] of LEAVES) {
    g.save();
    g.translate(0, -86);
    g.rotate(angle);
    const leaf = g.createLinearGradient(0, 0, 0, -length);
    leaf.addColorStop(0, '#14241f');
    leaf.addColorStop(1, color);
    g.fillStyle = leaf;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-width, -length * 0.35, -width * 0.8, -length * 0.8, 0, -length);
    g.bezierCurveTo(width * 0.8, -length * 0.8, width, -length * 0.35, 0, 0);
    g.fill();
    g.strokeStyle = 'rgba(190,220,180,.18)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -length * 0.94);
    g.stroke();
    g.restore();
  }
  const pot = g.createLinearGradient(-56, 0, 56, 0);
  pot.addColorStop(0, '#6b6a78');
  pot.addColorStop(0.6, '#a7a2a6');
  pot.addColorStop(1, '#d8bda4');
  g.fillStyle = pot;
  g.beginPath();
  g.moveTo(-54, -92);
  g.lineTo(-40, -6);
  g.quadraticCurveTo(-38, 0, -30, 0);
  g.lineTo(30, 0);
  g.quadraticCurveTo(38, 0, 40, -6);
  g.lineTo(54, -92);
  g.fill();
  g.fillStyle = 'rgba(20,16,22,.35)';
  g.fillRect(-54, -92, 108, 5);
  g.restore();
};
