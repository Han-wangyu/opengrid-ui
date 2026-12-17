// Upstream ships find tokens as theme CSS variables (find.css). The compat
// package has no CSS pipeline of its own, so the equivalent rules are injected
// once into the document head: both React mount paths and offline/UMD hosts
// get highlighting without an extra stylesheet import. Every color reads an
// --og-* theme variable with the upstream default as fallback, and injection
// is keyed on the element itself rather than a module flag, so grids mounted
// into a replaced document or a fresh iframe re-inject correctly and duplicate
// calls never create a second style tag.

const FIND_STYLE_SELECTOR = 'style[data-opengrid="find"]';

// Mirrors the v37 find.css rules one-for-one, with --og-* variables standing
// in for the --ag-* theme tokens. Exported so node-environment tests can
// assert every var() fallback is syntactically valid (CSS parse failures are
// invisible to the DOM-less unit test runner otherwise).
export const FIND_STYLE_CSS = `
.og-find-cell{display:block;overflow:hidden;text-overflow:ellipsis}
.og-find-match{background-color:var(--og-find-match-background-color,#ffff00);color:var(--og-find-match-color,inherit);padding-bottom:.2em;-webkit-text-decoration:var(--og-find-match-text-decoration,none);text-decoration:var(--og-find-match-text-decoration,none);text-underline-offset:1px;border-radius:0}
.og-find-active-match{background-color:var(--og-find-active-match-background-color,#ffa500);color:var(--og-find-active-match-color,inherit);-webkit-text-decoration:var(--og-find-active-match-text-decoration,none);text-decoration:var(--og-find-active-match-text-decoration,none)}
mark.og-find-match{margin:0;font:inherit}
`;

export function ensureFindStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.head.querySelector(FIND_STYLE_SELECTOR)) return;
  const style = document.createElement('style');
  style.setAttribute('data-opengrid', 'find');
  style.textContent = FIND_STYLE_CSS;
  document.head.appendChild(style);
}
