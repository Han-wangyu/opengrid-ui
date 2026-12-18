// Runtime-injected stylesheet for find-match highlighting. Hosts that load
// only the JS bundles (no static grid.css import) still get highlighting
// because the consuming layer injects this text into the document head.
// Every color reads an --og-* theme variable with the default as fallback.
export const FIND_STYLE_CSS = `
.og-find-cell{display:block;overflow:hidden;text-overflow:ellipsis}
.og-find-match{background:var(--og-find-match-background-color,#ff0);color:var(--og-find-match-color,inherit);padding-bottom:.2em;-webkit-text-decoration:var(--og-find-match-text-decoration,none);text-decoration:var(--og-find-match-text-decoration,none);text-underline-offset:1px}
.og-find-active-match{background:var(--og-find-active-match-background-color,#ffa500);color:var(--og-find-active-match-color,inherit);-webkit-text-decoration:var(--og-find-active-match-text-decoration,none);text-decoration:var(--og-find-active-match-text-decoration,none)}
`;
