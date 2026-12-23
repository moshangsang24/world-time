import { useEffect, useState } from 'react';
import dayUrl from '@/assets/textures/earth-day.webp';
import daySmallUrl from '@/assets/textures/earth-day-small.webp';
import lightsUrl from '@/assets/textures/earth-lights.webp';
import lightsSmallUrl from '@/assets/textures/earth-lights-small.webp';
import waterUrl from '@/assets/textures/earth-water.webp';
import type { SatelliteImages } from './drawSatellite';

// 用 onload 而不是 decode()：后者在浏览器繁忙时会对正常图片报解码失败
const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`图片加载失败：${url}`));
    image.crossOrigin = 'anonymous'; // 与预加载和 3D 贴图一致，缓存才能复用
    image.src = url;
  });

const loadSet = async (
  day: string,
  lights: string
): Promise<SatelliteImages> => {
  const [dayImage, lightsImage, water] = await Promise.all([
    loadImage(day),
    loadImage(lights),
    loadImage(waterUrl),
  ]);
  return { day: dayImage, lights: lightsImage, water };
};

// 2D/3D 来回切换会反复挂载地图，加载过的素材留着，避免先闪一下低清图
let cached: SatelliteImages | null = null;

/** 先给低清图，再换成高清；加载失败时返回 null，由调用方继续用矢量底图 */
export const useSatelliteImages = (
  enabled: boolean
): SatelliteImages | null => {
  const [images, setImages] = useState(cached);

  useEffect(() => {
    if (!enabled) return;
    if (cached) {
      setImages(cached);
      return;
    }
    let cancelled = false;

    // 两档各自加载，低清失败不影响高清；都失败时保留矢量底图
    loadSet(daySmallUrl, lightsSmallUrl).then(
      small => {
        if (!cancelled) setImages(current => current ?? small);
      },
      () => undefined
    );
    loadSet(dayUrl, lightsUrl).then(
      full => {
        cached = full;
        if (!cancelled) setImages(full);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return enabled ? images : null;
};
