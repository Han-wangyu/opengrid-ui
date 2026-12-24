import { useLayoutEffect } from 'react';
import { ensurePopupStyles } from './popup-style';

interface NodeRef {
  current: HTMLElement | null;
}

// A transformed ancestor makes position: fixed relative to that ancestor.
// Measure the actual origin and express viewport coordinates in its local
// CSS coordinates instead of double-applying the ancestor's offset.
export function useFixedViewportPosition(
  ref: NodeRef,
  left: number,
  top: number,
  enabled = true,
  revision = 0,
  fitHeight = false,
): void {
  useLayoutEffect(() => {
    ensurePopupStyles();
    const node = ref.current;
    if (!node || !enabled) return;
    const rect = node.getBoundingClientRect();
    const currentLeft = Number.parseFloat(node.style.left) || 0;
    const currentTop = Number.parseFloat(node.style.top) || 0;
    const nextTop = fitHeight ? Math.max(0, Math.min(top, window.innerHeight - (rect.height || node.firstElementChild?.getBoundingClientRect().height || 0))) : top;
    node.style.left = `${left - (rect.left - currentLeft)}px`;
    node.style.top = `${nextTop - (rect.top - currentTop)}px`;
  }, [ref, left, top, enabled, revision, fitHeight]);
}
