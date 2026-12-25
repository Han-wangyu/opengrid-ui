import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { OgResolvedMenuItem } from '../engine/column-menu';
import type { OgMenuRequest } from './popup-controller';
import { isOwnHeaderButton } from './popup-anchor-identity';
import { ensurePopupStyles } from './popup-style';
import { isFocusInSameLayer, isFocusInSubmenu, shouldCloseSubmenuOnParentHover, shouldDeferOpenParentHover, shouldDeferSiblingHover, shouldInitializeActiveOnDisabledFocus, shouldPreventDeferredItemFocus, shouldRestoreActiveOnDisabledFocus, shouldRestoreParentFocus } from './submenu-focus';
import { useFixedViewportPosition } from './viewport-position';

interface MenuLayerProps {
  items: readonly OgResolvedMenuItem[];
  parentRect?: DOMRect;
  depth: number;
  // Closes just this layer: Escape / ArrowLeft inside a submenu collapse it
  // without dismissing the root menu.
  onCloseSelf(): void;
  // Dismisses the whole menu tree after a selectable item activates.
  onCloseAll(): void;
  onActivate(item: OgResolvedMenuItem): void;
  register(node: HTMLElement | null, previous?: HTMLElement | null): void;
  focusOnMount?: boolean;
  // Depth-0 only: hands over the connected root menu element once mounted.
  onRootNode?(node: HTMLElement | null): void;
  onSubMenuMount?: ((element: HTMLElement, source: HTMLElement, mouseEvent?: MouseEvent) => void) | undefined;
  subMenuSource?: HTMLElement | undefined;
  subMenuEvent?: MouseEvent | undefined;
}
type Placement = { top: number; left: number };

function anchorPlacement(rect: DOMRect): Placement {
  const estimatedWidth = 240;
  const estimatedHeight = 360;
  const gap = 2;
  const below = rect.bottom + gap + estimatedHeight < window.innerHeight;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - estimatedWidth - 8);
  return {
    top: below ? rect.bottom + gap : Math.max(8, rect.top - gap - estimatedHeight),
    left,
  };
}

function childPlacement(parentRect: DOMRect): Placement {
  const width = 180;
  const openRight = parentRect.right + width < window.innerWidth - 8;
  const left = openRight ? parentRect.right - 2 : Math.max(8, parentRect.left - width + 2);
  return { top: parentRect.top, left };
}

function MenuList({ depth, children }: { depth: number; children: React.ReactNode }) { return depth ? <div className="og-menu-list" role="menu">{children}</div> : <>{children}</>; }
function MenuLayer({ items, parentRect, depth, onCloseSelf, onCloseAll, onActivate, register, onRootNode, focusOnMount = true, onSubMenuMount, subMenuSource, subMenuEvent }: MenuLayerProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const focusable = useMemo(() => items.filter(item => item.role !== 'separator'), [items]);
  const first = focusable.findIndex(item => !item.disabled);
  const [active, setActive] = useState(focusOnMount ? first : -1);
  const [openSub, setOpenSub] = useState<number | null>(null); const [subRun, setSubRun] = useState(0);
  const [openWithKeyboard, setOpenWithKeyboard] = useState(true);
  const optionRefs = useRef(new Map<string, HTMLDivElement>());
  const openEvent = useRef<MouseEvent | undefined>(undefined);
  const subMenuNotified = useRef(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const keyboardNavigation = useRef(false);
  const childPosition = parentRect ? childPlacement(parentRect) : null;
  useFixedViewportPosition(ref, childPosition?.left ?? 0, childPosition?.top ?? 0, childPosition !== null, 0, true);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  const focusAt = useCallback((index: number) => {
    if (!focusable.length) return; const next = (index + focusable.length) % focusable.length;
    if (next === active) return; clearTimeout(hoverTimer.current);
    setActive(next);
    const current = focusable[active];
    setOpenSub(open => open === items.indexOf(current!) || current?.subMenu !== undefined ? null : open);
  }, [active, items, focusable]);
  useLayoutEffect(() => {
    if (active < 0) { if (!depth) (focusable[0] ? optionRefs.current.get(focusable[0].key) : ref.current)?.focus(); return; }
    if (!focusable.length && depth > 0) return;
    const current = focusable[active];
    const node = current ? optionRefs.current.get(current.key) : undefined;
    (node ?? ref.current)?.focus();
  }, [focusable, active, depth]);
  useLayoutEffect(() => { if (depth && !subMenuNotified.current) { subMenuNotified.current = true; onSubMenuMount?.(ref.current!, subMenuSource!, subMenuEvent); } });
  const openSubmenu = useCallback((index: number, keyboard: boolean, event?: MouseEvent) => {
    clearTimeout(hoverTimer.current); setOpenWithKeyboard(keyboard);
    openEvent.current = event;
    setOpenSub(index); setSubRun(run => run + 1);
  }, [onSubMenuMount]);

  const activate = useCallback((item: OgResolvedMenuItem, pointer = false, event?: MouseEvent) => {
    if (item.disabled) return;
    if (item.custom?.action === undefined && item.subMenu !== undefined) {
      openSubmenu(items.indexOf(item), !pointer, event);
      return;
    }
    onActivate(item);
    if (!item.suppressCloseOnSelect) onCloseAll();
  }, [items, onActivate, onCloseAll, openSubmenu]);

  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    // Nested layers own every key that reaches them; otherwise ArrowDown or
    // Enter also activates the parent layer and closes the submenu.
    if (depth > 0) event.stopPropagation();
    const current = focusable[active];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') keyboardNavigation.current = true;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt(active + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(active < 0 ? focusable.length - 1 : active - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusAt(focusable.length - 1);
    } else if (event.key === 'ArrowRight' && current?.subMenu !== undefined && (!current.disabled || keyboardNavigation.current)) {
      event.preventDefault();
      openSubmenu(items.indexOf(current), true);
    } else if (event.key === 'ArrowLeft' && depth > 0) {
      // Stop propagation so the root layer does not dismiss too.
      event.preventDefault();
      event.stopPropagation();
      onCloseSelf();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (current && (event.target as Element).getAttribute('aria-disabled') !== 'true') activate(current);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCloseSelf();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey && depth > 0) onCloseSelf();
    }
  }, [active, focusable, focusAt, activate, items, openSubmenu, depth, onCloseSelf, onCloseAll]);
  const subItem = openSub !== null ? items[openSub] : undefined;
  const closeSubmenu = useCallback(() => { const parentItem = openSub !== null ? items[openSub] : undefined; setOpenSub(null); if (parentItem && shouldRestoreParentFocus(ref.current, document.activeElement)) optionRefs.current.get(parentItem.key)?.focus(); }, [items, openSub]);
  const dismissParentOwnedSubmenu = (): void => {
    if (shouldCloseSubmenuOnParentHover(openSub, isFocusInSubmenu(ref.current, document.activeElement))) hoverTimer.current = setTimeout(() => { if (!isFocusInSubmenu(ref.current, document.activeElement)) closeSubmenu(); }, 80);
  };

  return (
    <div
      ref={(node) => {
        const previous = ref.current;
        ref.current = node;
        register(node, previous);
        if (depth === 0) onRootNode?.(node);
      }}
      role={depth ? 'presentation' : 'menu'}
      aria-label="Column Menu"
      tabIndex={-1}
      className="og-column-menu"
      style={childPosition ? { ...childPosition, position: 'fixed' } : undefined}
      onKeyDown={onKeyDown}
      onPointerOver={(event) => { if ((event.target as Element).closest('.og-column-menu') !== ref.current) clearTimeout(hoverTimer.current); }}
      onPointerLeave={() => { clearTimeout(hoverTimer.current); dismissParentOwnedSubmenu(); }}
    >
      <MenuList depth={depth}>
      {items.map((item) => {
        if (item.role === 'separator') {
          return <div key={item.key} className="og-menu-separator" aria-hidden="true" onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); clearTimeout(hoverTimer.current); const focused = document.activeElement; if (isFocusInSubmenu(ref.current, focused)) setOpenSub(null); else if (depth > 0 && !isFocusInSameLayer(ref.current, focused)) onCloseSelf(); else if (openSub !== null) setOpenSub(null); (document.activeElement as HTMLElement | null)?.blur(); }} onPointerEnter={() => { clearTimeout(hoverTimer.current); dismissParentOwnedSubmenu(); }} />;
        }
        const itemIndex = items.indexOf(item); const activeIndex = focusable.findIndex(focused => focused.key === item.key);
        const isActive = activeIndex === active;
        const checked = item.role === 'menuitemradio' || item.role === 'menuitemcheckbox'
          ? item.checked
          : undefined;
        return (
          <div
            key={item.key}
            ref={(node) => {
              if (node) optionRefs.current.set(item.key, node);
              else optionRefs.current.delete(item.key);
            }}
            role={item.role}
            tabIndex={-1}
            aria-haspopup={item.subMenu !== undefined ? 'menu' : undefined}
            aria-expanded={item.subMenu !== undefined
              ? openSub === items.indexOf(item)
              : undefined}
            className={[
              'og-menu-option',
              isActive && 'og-menu-option-focus',
              item.disabled && 'og-menu-option-disabled',
              Boolean(item.checked) && 'og-menu-option-checked',
              ...(item.cssClasses ?? []),
            ].filter(Boolean).join(' ')}
            aria-disabled={item.disabled || undefined}
            aria-checked={checked as boolean | 'mixed'}
            aria-label={item.ariaLabel}
            data-tooltip={item.tooltip}
            onFocus={(event) => { if (item.disabled && isFocusInSubmenu(ref.current, event.relatedTarget as Element | null)) setOpenSub(null); if (activeIndex !== active) keyboardNavigation.current = false; if (!item.disabled) setActive(activeIndex); else if (shouldInitializeActiveOnDisabledFocus(active, first)) setActive(first); else if (shouldRestoreActiveOnDisabledFocus(active, isFocusInSameLayer(ref.current, event.relatedTarget as Element | null), focusable[active]?.disabled === false) && focusable[active]) optionRefs.current.get(focusable[active].key)?.focus(); }}
            onMouseDown={(event) => { if (item.disabled) { clearTimeout(hoverTimer.current); if (openSub !== null) setOpenSub(null); } else if (shouldPreventDeferredItemFocus(openSub, itemIndex, item.disabled, item.custom?.action === undefined && item.subMenu !== undefined)) event.preventDefault(); }}
            onPointerEnter={(event) => {
              clearTimeout(hoverTimer.current);
              setOpenWithKeyboard(false);
              if (shouldDeferSiblingHover(openSub, itemIndex, item.disabled) || shouldDeferOpenParentHover(openSub, itemIndex, item.disabled, isFocusInSubmenu(ref.current, document.activeElement))) {
                hoverTimer.current = setTimeout(() => { if (openSub === itemIndex && !isFocusInSubmenu(ref.current, document.activeElement)) return; if (openSub !== itemIndex) setOpenSub(null); setActive(activeIndex); optionRefs.current.get(item.key)?.focus(); if (item.subMenu !== undefined) hoverTimer.current = setTimeout(() => openSubmenu(itemIndex, false), 220); }, 80);
                return;
              }
              if (!item.disabled) event.currentTarget.focus();
              if (item.disabled) {
                dismissParentOwnedSubmenu();
                return;
              }
              setActive(activeIndex);
              openEvent.current = undefined;
              if (item.subMenu !== undefined) hoverTimer.current = setTimeout(() => openSubmenu(itemIndex, false), 300);
              else setOpenSub(null);
            }}
            onPointerLeave={() => clearTimeout(hoverTimer.current)}
            onClick={event => activate(item, true, event.nativeEvent)}
          >
            {item.custom?.icon && <span className="og-menu-option-icon" aria-hidden="true">{item.custom.icon}</span>}
            <span className="og-menu-option-text">{item.text}</span>
            {item.shortcut && <span className="og-menu-option-shortcut">{item.shortcut}</span>}
            {Boolean(item.subMenu?.length) && <span className="og-menu-option-subicon" aria-hidden="true">▶</span>}
          </div>
        );
      })}
      </MenuList>
      {subItem?.subMenu !== undefined && optionRefs.current.get(subItem.key) && (
        <MenuLayer
          key={`${subItem.key}:${subRun}`}
          items={subItem.subMenu}
          parentRect={optionRefs.current.get(subItem.key)!.getBoundingClientRect()}
          depth={depth + 1}
          onCloseSelf={closeSubmenu}
          onCloseAll={onCloseAll}
          onActivate={onActivate}
          register={register}
          focusOnMount={openWithKeyboard}
          onSubMenuMount={onSubMenuMount}
          subMenuSource={optionRefs.current.get(subItem.key)}
          subMenuEvent={openEvent.current}
        />
      )}
    </div>
  );
}

export interface OgMenuPopupProps {
  request: OgMenuRequest;
  parent: HTMLElement;
  close(): void;
  onOutsideClose(reopenId?: string, restore?: boolean): void;
  getCloseSurfaces?: (() => readonly HTMLElement[]) | undefined;
}

// Positions against the request anchor, portals into the popup parent and owns
// the outside-pointerdown close gesture. Every menu layer registers its node
// so submenu popups count as inside surface, and an outside gesture only
// dismisses inside a managed surface (grid root or popup parent).
export function OgMenuPopup({ request, parent, close, onOutsideClose, getCloseSurfaces }: OgMenuPopupProps) {
  const nodes = useRef(new Set<HTMLElement>());
  const rootNodeRef = useRef<HTMLElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);

  // postProcessPopup waits for the connected menu DOM so host callbacks can
  // inspect or mutate the live popup element.
  useLayoutEffect(() => {
    if (rootNodeRef.current) request.onPopupMount?.(rootNodeRef.current);
  }, [request]);

  useEffect(() => {
    ensurePopupStyles();
    // Button/API opens swallow the same-button click after outside dismissal;
    // context-menu opens instead match REF's close-and-reopen click. The click
    // listener survives popup unmount, but a drag without a matching click
    // removes it on the next task so later gestures are never swallowed.
    const blockMenuButtonClick = (pointerId: number): void => {
      const removeClick = (): void => document.removeEventListener('click', finish, true);
      const cleanup = (): void => {
        removeClick();
        document.removeEventListener('pointerup', finish, true);
        document.removeEventListener('pointercancel', finish, true);
      };
      const finish = (event: Event): void => {
        const eventPointerId = (event as PointerEvent).pointerId;
        if (event.type !== 'click' && eventPointerId !== pointerId) return;
        const ownButton = isOwnHeaderButton(request.anchor, getCloseSurfaces?.() ?? [], request.columnId, event.target);
        if (event.type === 'pointerup') {
          document.removeEventListener('pointerup', finish, true);
          document.removeEventListener('pointercancel', finish, true);
          if (ownButton) setTimeout(removeClick, 0);
          else removeClick();
          return;
        }
        if (event.type === 'click') {
          if (eventPointerId !== undefined && eventPointerId !== pointerId) return;
          if (!ownButton && eventPointerId === undefined) return;
        }
        cleanup();
        if (event.type === 'click' && ownButton) {
          event.stopPropagation();
          event.preventDefault();
        }
      };
      document.addEventListener('pointerup', finish, true);
      document.addEventListener('pointercancel', finish, true);
      document.addEventListener('click', finish, true);
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node;
      for (const node of nodes.current) {
        if (node.contains(target)) return;
      }
      for (const surface of [parent, document.body, ...(getCloseSurfaces?.() ?? [])]) {
        if (surface.contains(target)) {
          const button = target instanceof Element ? target.closest('.og-header-menu-button') : null;
          const ownButton = event.button === 0 && button !== null && isOwnHeaderButton(
            request.anchor, getCloseSurfaces?.() ?? [], request.columnId, target,
          );
          const reopenId = ownButton && request.eventSource === null ? request.columnId : undefined;
          blockMenuButtonClick(event.pointerId);
          onOutsideClose(reopenId, ownButton && request.eventSource !== null);
          return;
        }
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      nodes.current.clear();
    };
  }, [onOutsideClose, getCloseSurfaces, parent, request.anchor]);

  const placement = useMemo(() => anchorPlacement(request.anchor.getBoundingClientRect()), [request.anchor]);
  useFixedViewportPosition(layerRef, placement.left, placement.top, true, 0, true);

  const register = useCallback((node: HTMLElement | null, previous?: HTMLElement | null): void => {
    if (node) { nodes.current.add(node); node.style.maxHeight = `${getComputedStyle(parent).position === 'static' ? window.innerHeight : parent.clientHeight}px`; } else if (previous) nodes.current.delete(previous);
  }, [parent]);

  return createPortal(
    <div className="og-popup-layer" ref={layerRef} style={placement}>
      <MenuLayer
        items={request.items}
        depth={0}
        onCloseSelf={close}
        onCloseAll={close}
        onActivate={item => request.onActivate(item)}
        onSubMenuMount={request.onSubMenuMount}
        register={register}
        onRootNode={node => { rootNodeRef.current = node; }}
      />
    </div>,
    parent,
  );
}
