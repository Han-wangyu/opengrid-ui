import React, { useEffect, useState } from 'react';

export function FpsMetric() {
  const [fps, setFps] = useState<number>();
  useEffect(() => {
    let start = performance.now();
    let frames = 0;
    let handle = 0;
    function next(now: number) {
      frames++;
      const duration = now - start;
      if (duration >= 800) {
        setFps(Math.round((frames * 1000) / duration));
        start = now;
        frames = 0;
      }
      handle = requestAnimationFrame(next);
    }
    handle = requestAnimationFrame(next);
    return () => cancelAnimationFrame(handle);
  }, []);
  return <div><span>FPS</span><strong>{fps ?? '—'}</strong></div>;
}
