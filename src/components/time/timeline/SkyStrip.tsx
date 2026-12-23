import React, { useLayoutEffect, useRef } from 'react';
import { skyColor } from './skyColor';

interface SkyStripProps {
  /** 从左到右等距的太阳高度角 */
  altitudes: number[];
  className?: string;
}

/** 天色带：画一行像素，由浏览器平滑拉伸，拖动和播放时重绘很便宜 */
export const SkyStrip: React.FC<SkyStripProps> = ({
  altitudes,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const image = ctx.createImageData(altitudes.length, 1);
    altitudes.forEach((altitude, index) => {
      image.data.set([...skyColor(altitude), 255], index * 4);
    });
    ctx.putImageData(image, 0, 0);
  }, [altitudes]);

  return (
    <canvas
      ref={canvasRef}
      width={altitudes.length}
      height={1}
      aria-hidden
      className={`absolute inset-0 w-full h-full ${className}`}
    />
  );
};
