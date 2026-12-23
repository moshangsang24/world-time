import React, { useEffect, useRef } from 'react';
import posterUrl from '@/assets/textures/earth-poster.webp';
import { useTimeStore } from '@store/timeStore';
import { SunPositionCalculator } from '@utils/sunCalculations';
import { earthFitDistance, homeView } from './framing';
import { drawPoster, posterExtent } from './poster';

/** 贴图本来就很小，画得再细也没有更多细节，放大交给浏览器 */
const MAX_SIZE = 220;

interface GlobePosterProps {
  /** 真地球已经画出，淡出 */
  leaving: boolean;
  onGone: () => void;
}

/** 3D 加载期间的占位地球，与真地球的初始画面重合 */
export const GlobePoster: React.FC<GlobePosterProps> = ({
  leaving,
  onGone,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    const texture = new Image();
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = root;
      if (!texture.naturalWidth || !width || !height) return;
      const { baseTime, baseZone, cities } = useTimeStore.getState();
      const distance = earthFitDistance(width / height);
      const side = posterExtent(distance) * height;
      canvas.style.width = canvas.style.height = `${side}px`;
      drawPoster(canvas, texture, {
        size: Math.min(MAX_SIZE, Math.round(side)),
        view: homeView(
          cities.find(city => city.id === baseZone.cityId) ?? null,
          baseTime.offset
        ),
        distance,
        sun: SunPositionCalculator.calculateSunPosition(baseTime),
      });
    };
    texture.onload = draw;
    texture.src = posterUrl;
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    return () => {
      texture.onload = null;
      observer.disconnect();
    };
  }, []);

  // 不用 transitionend：标签页在后台或关闭动画时它可能不触发
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(onGone, 400);
    return () => clearTimeout(timer);
  }, [leaving, onGone]);

  return (
    <div
      ref={rootRef}
      aria-hidden
      data-globe-poster
      className={`absolute inset-0 overflow-hidden bg-[#02040b] pointer-events-none
                  transition-opacity duration-300 ${leaving ? 'opacity-0' : ''}`}
    >
      <canvas
        ref={canvasRef}
        className="absolute left-1/2 top-1/2 max-w-none -translate-x-1/2 -translate-y-1/2"
      />
    </div>
  );
};
