import React, { useEffect } from 'react';

// Header-button-only styles. The popup/chooser stylesheet lives behind the
// @opengrid-ui/core/column-menu subpath so grids without a column menu do not
// pay for it in the main bundle.
const HEADER_BUTTON_STYLE_CSS = `
.og-header-menu-button{position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;width:16px;height:20px;margin-left:auto;flex-shrink:0;padding:0;border:0;background:transparent;cursor:pointer;color:var(--og-menu-button-color,#667085);opacity:0;vertical-align:middle}
.og-header-cell:hover .og-header-menu-button,.og-header-menu-button:focus-visible,.og-header-menu-button[data-og-menu-open="true"]{opacity:1}
.og-header-menu-button[data-og-menu-hidden="true"]{opacity:0;pointer-events:none}
`;

const STYLE_SELECTOR = 'style[data-opengrid="header-menu-button"]';

function ensureHeaderButtonStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.head.querySelector(STYLE_SELECTOR)) return;
  const style = document.createElement('style');
  style.setAttribute('data-opengrid', 'header-menu-button');
  style.textContent = HEADER_BUTTON_STYLE_CSS;
  document.head.appendChild(style);
}

export interface OgHeaderMenuButtonProps {
  // suppressMenuHide defaults to true upstream: the button stays visible.
  alwaysVisible: boolean;
  // suppressHeaderMenuButton removes the element entirely; the menu stays
  // reachable through the API and the header context-menu gesture.
  suppressed: boolean;
  open: boolean;
  onOpen(anchor: HTMLElement): void;
  onPointerDown?: ((event: React.PointerEvent<HTMLSpanElement>) => void) | undefined;
}

// Mirrors the observed button contract: a decorative span (aria-hidden,
// tabindex -1) rather than a native button; keyboard access runs through the
// header cell's context-menu/menu key path handled by the compatibility seam.
export function OgHeaderMenuButton({ alwaysVisible, suppressed, open, onOpen, onPointerDown }: OgHeaderMenuButtonProps) {
  useEffect(() => {
    ensureHeaderButtonStyles();
  }, []);
  if (suppressed) return null;
  return (
    <span
      aria-hidden="true"
      tabIndex={-1}
      className="og-header-menu-button"
      data-og-menu-open={open || undefined}
      style={alwaysVisible ? { opacity: 1 } : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        onPointerDown?.(event);
      }}
      onPointerUp={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        onOpen(event.currentTarget);
      }}
    >
      <span aria-hidden="true">☰</span>
    </span>
  );
}
