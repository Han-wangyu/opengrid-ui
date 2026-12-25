import React, { useCallback, useEffect, useReducer, useRef } from 'react';
import { OgColumnChooser } from './chooser';
import type { OgPopupController } from './popup-controller';
import { OgMenuPopup } from './menu-popup';
import { findLiveColumnHeader } from './popup-anchor-identity';

export interface OgPopupLayerProps {
  controller: OgPopupController;
  // When omitted/undefined the popups portal into document.body, matching the
  // default popup-parent resolution.
  popupParent?: HTMLElement | undefined;
  // UI-gesture dismissal seam; defaults to the controller's bare close.
  onClose?: ((reopenId?: string) => void) | undefined;
  // Getter for surfaces whose outside-pointerdown dismisses the menu. Read at
  // event time (not render time) so a root element attached after first render
  // still enters the surface set.
  getCloseSurfaces?: (() => readonly HTMLElement[]) | undefined;
  // Chooser centering container, resolved at open/render time.
  getPositionParent?: (() => HTMLElement) | undefined;
}

// React 17-safe external-store shim: a number-only reducer mirrors the
// subscription pattern used by the compatibility grid bridge.
export function OgPopupLayer({
  controller, popupParent, onClose, getCloseSurfaces, getPositionParent,
}: OgPopupLayerProps) {
  const [, forceRender] = useReducer((n: number) => n + 1, 0);
  const restoreTarget = useRef<(HTMLElement & { __ogR?: 1 }) | null>(null);
  // Imperative API closes (hidePopupMenu/hideColumnChooser) must leave focus
  // where it was; only in-popup gestures (Escape, activation, outside press)
  // restore focus to the anchor element.
  const gestureClose = useRef(false);
  const outsideClose = useRef(false);
  const previousKind = useRef<'menu' | 'chooser' | null>(null);
  const openedParent = useRef<[number, HTMLElement, HTMLElement] | null>(null);

  useEffect(() => controller.subscribe(forceRender), [controller]);

  const request = controller.getRequest();
  useEffect(() => {
    if (request) {
      previousKind.current = request.kind;
      restoreTarget.current = request.kind === 'menu'
        ? request.restoreTarget
        : request.restoreTarget ?? null;
      return;
    }
    const focusFellToBody = document.activeElement === null || document.activeElement === document.body;
    const restoreChooser = previousKind.current === 'chooser' && !outsideClose.current && focusFellToBody;
    const restore = previousKind.current === 'chooser' ? restoreChooser : gestureClose.current && focusFellToBody;
    const originalTarget = restore ? restoreTarget.current : null;
    const columnId = originalTarget?.getAttribute('data-og-col-id');
    const liveTarget = previousKind.current === 'menu' && originalTarget && !originalTarget.isConnected
      ? findLiveColumnHeader(getCloseSurfaces?.() ?? [], columnId)
      : undefined;
    const target = (liveTarget ?? originalTarget) as typeof originalTarget;
    gestureClose.current = false;
    outsideClose.current = false;
    previousKind.current = null;
    restoreTarget.current = null;
    // Focus restoration happens after the popup unmounts so the header cell
    // receives it without a competing autofocus.
    // Separate core entries keep separate keyboard state; the grid root consumes this marker.
    if (restoreChooser && target) target.__ogR = 1;
    target?.focus?.();
    if (target) delete target.__ogR;
  }, [request]);

  // Stable identity so the menu popup's document-level effect does not
  // re-bind its pointerdown listener on every layer render.
  const handleGestureClose = useCallback((): void => {
    gestureClose.current = true;
    if (onClose) onClose();
    else controller.close();
  }, [controller, onClose]);

  // Outside presses usually leave focus to the browser; an own-button toggle
  // opts into the same header restoration as an in-popup gesture close.
  const handleOutsideClose = useCallback((reopenId?: string, restore?: boolean): void => {
    if (restore) gestureClose.current = true;
    else outsideClose.current = true;
    if (onClose) onClose(reopenId);
    else controller.close();
  }, [controller, onClose]);

  if (!request) return null;
  const openSequence = controller.getOpenSequence();
  if (openedParent.current?.[0] !== openSequence) {
    openedParent.current = [openSequence, popupParent ?? document.body, getPositionParent?.() ?? document.body];
  }
  const parent = openedParent.current[1];
  return request.kind === 'menu' ? (
    <OgMenuPopup
      key={`menu-${openSequence}`}
      request={request}
      parent={parent}
      close={() => { if (controller.getRequest() === request) handleGestureClose(); }}
      onOutsideClose={handleOutsideClose}
      getCloseSurfaces={getCloseSurfaces}
    />
  ) : (
    <OgColumnChooser
      key={`chooser-${openSequence}`}
      request={request}
      parent={parent}
      positionParent={openedParent.current[2]}
      close={handleGestureClose}
    />
  );
}
