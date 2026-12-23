import { findRivers } from './core/flow';
import { rain, type RainStep } from './core/rain';
import type { Terrain } from './core/terrain';

export type WorkerRequest =
  | {
      type: 'rain';
      id: number;
      terrain: Terrain;
      fresh: Uint8Array | null;
      seed: number;
    }
  /** 算下一批。页面不再要就是雨停了 */
  | { type: 'next'; id: number }
  | { type: 'rivers'; id: number; terrain: Terrain };

export type WorkerResponse =
  | { type: 'step'; id: number; step: RainStep }
  | { type: 'rivers'; id: number; rivers: Uint8Array; largestBasin: number };

const worker = self as unknown as {
  onmessage: (event: MessageEvent<WorkerRequest>) => void;
  postMessage: (message: WorkerResponse, transfer: ArrayBufferLike[]) => void;
};

let current: { id: number; steps: Generator<RainStep> } | null = null;

const advance = () => {
  if (!current) return;
  const { value } = current.steps.next();
  if (!value) {
    current = null;
    return;
  }
  worker.postMessage({ type: 'step', id: current.id, step: value }, [
    value.heights.buffer,
    value.rivers.buffer,
  ]);
};

worker.onmessage = ({ data }) => {
  switch (data.type) {
    case 'rain':
      current = {
        id: data.id,
        steps: rain(data.terrain, data.fresh, data.seed),
      };
      advance();
      break;
    case 'next':
      if (current?.id === data.id) advance();
      break;
    case 'rivers': {
      const { strength, largestBasin } = findRivers(data.terrain);
      worker.postMessage(
        { type: 'rivers', id: data.id, rivers: strength, largestBasin },
        [strength.buffer]
      );
      break;
    }
  }
};
