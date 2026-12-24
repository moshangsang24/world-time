import { paintStreet, type Context } from './street';
import type { Look } from './palette';

export interface StreetRequest {
  id: number;
  width: number;
  height: number;
  look: Look;
}
export interface StreetReply {
  id: number;
  image: ImageBitmap;
  lights: Float32Array;
}

const createContext = (width: number, height: number): Context =>
  new OffscreenCanvas(width, height).getContext('2d')!;

self.onmessage = ({ data }: MessageEvent<StreetRequest>) => {
  const { id, width, height, look } = data;
  const canvas = new OffscreenCanvas(width, height);
  const lights = paintStreet(
    canvas.getContext('2d')!,
    width,
    height,
    look,
    createContext
  );
  const image = canvas.transferToImageBitmap();
  const reply: StreetReply = { id, image, lights };
  (self as unknown as Worker).postMessage(reply, [image, lights.buffer]);
};
