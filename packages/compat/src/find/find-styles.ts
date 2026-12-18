// The stylesheet text lives in @opengrid-ui/core so the CSS-specific
// vocabulary is billed against the core budget; this module keeps the
// document-head injection that gives both React mount paths and offline/UMD
// hosts highlighting without an extra stylesheet import. Injection is keyed on
// the element itself rather than a module flag, so grids mounted into a
// replaced document or a fresh iframe re-inject correctly and duplicate calls
// never create a second style tag.
import { FIND_STYLE_CSS } from '@opengrid-ui/core';

const FIND_STYLE_SELECTOR = 'style[data-opengrid="find"]';

export { FIND_STYLE_CSS };

export function ensureFindStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.head.querySelector(FIND_STYLE_SELECTOR)) return;
  const style = document.createElement('style');
  style.setAttribute('data-opengrid', 'find');
  style.textContent = FIND_STYLE_CSS;
  document.head.appendChild(style);
}
