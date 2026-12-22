import { useCallback, useLayoutEffect, useState } from 'react';
import type { UIEvent } from 'react';

interface ScrollViewport {
  width: number;
  height: number;
  top: number;
  left: number;
}

export function useViewport(initialHeight: number) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<ScrollViewport>({ width: 640, height: initialHeight, top: 0, left: 0 });
  const read = useCallback((target: HTMLDivElement) => {
    const { clientWidth: width, clientHeight: height, scrollTop: top, scrollLeft: left } = target;
    setViewport(old => old.width === width && old.height === height && old.top === top && old.left === left
      ? old : { width, height, top, left });
  }, []);

  useLayoutEffect(() => {
    if (!element) return;
    read(element);
    const resize = new ResizeObserver(() => read(element));
    resize.observe(element);
    return () => resize.disconnect();
  }, [element, read]);

  return { element, ref: setElement, viewport, onScroll: (event: UIEvent<HTMLDivElement>) => read(event.currentTarget) };
}

export function useReveal(perform: (index: number | null, columnId?: string) => void) {
  const [target, setTarget] = useState<[number | null, string | undefined]>();
  useLayoutEffect(() => {
    if (!target) return;
    perform(...target);
    setTarget(undefined);
  });
  return (index: number | null, columnId?: string): void => {
    perform(index, columnId);
    setTarget([index, columnId]);
  };
}
