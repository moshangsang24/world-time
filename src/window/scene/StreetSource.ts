import type { Look } from './palette';
import { paintStreet, type Context } from './street';
import type { StreetReply, StreetRequest } from './street.worker';

export interface StreetPicture {
  image: HTMLCanvasElement | ImageBitmap;
  lights: Float32Array;
}

const createContext = (width: number, height: number): Context => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d')!;
};

const canUseWorker = (): boolean => {
  try {
    return (
      typeof Worker !== 'undefined' &&
      typeof OffscreenCanvas !== 'undefined' &&
      new OffscreenCanvas(1, 1).getContext('2d') !== null
    );
  } catch {
    return false;
  }
};

/** 在后台线程里画街景；不支持时（较旧的 Safari）在主线程画。同时只画一张 */
export class StreetSource {
  private worker: Worker | null = null;
  private nextId = 0;
  busy = false;

  constructor(private readonly onPicture: (picture: StreetPicture) => void) {
    if (!canUseWorker()) return;
    this.worker = new Worker(new URL('./street.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = ({ data }: MessageEvent<StreetReply>) => {
      this.busy = false;
      if (data.id === this.nextId) this.onPicture(data);
      else data.image.close();
    };
    this.worker.onerror = () => {
      // 线程起不来就退回主线程；下一次请求会在主线程画
      this.worker?.terminate();
      this.worker = null;
      this.busy = false;
    };
  }

  request(width: number, height: number, look: Look) {
    const id = ++this.nextId;
    if (this.worker) {
      this.busy = true;
      const message: StreetRequest = { id, width, height, look };
      this.worker.postMessage(message);
      return;
    }
    const g = createContext(width, height);
    const lights = paintStreet(g, width, height, look, createContext);
    this.onPicture({ image: g.canvas as HTMLCanvasElement, lights });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.nextId++;
  }
}
