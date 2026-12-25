// Runtime-injected stylesheet for the column menu and column chooser.
// Hosts that load only JS bundles get the popups without a static CSS import.
// Every color reads an --og-* theme variable with the default as fallback.
export const POPUP_STYLE_CSS = `
.og-popup-layer{position:fixed;z-index:1000;top:0;left:0}
.og-column-menu{position:absolute;box-sizing:border-box;min-width:180px;max-width:320px;background:var(--og-menu-background-color,#fff);border:1px solid var(--og-menu-border-color,#d0d5dd);border-radius:6px;box-shadow:0 4px 16px rgba(16,24,40,.12);padding:4px 0;outline:none;overflow-y:auto}
.og-menu-option{display:flex;position:relative;align-items:center;gap:8px;height:32px;padding:0 12px;cursor:pointer;white-space:nowrap;font-size:13px;color:var(--og-menu-option-color,#344054);user-select:none}
.og-menu-option[data-tooltip]::after{content:attr(data-tooltip);position:absolute;top:calc(100% + 4px);left:8px;z-index:1100;padding:5px 8px;border-radius:4px;background:var(--og-menu-option-color,#344054);color:var(--og-menu-background-color,#fff);font-size:12px;line-height:18px;pointer-events:none;opacity:0;visibility:hidden;transition:opacity .12s,visibility 0s linear .12s}
.og-menu-option[data-tooltip]:hover::after,.og-menu-option[data-tooltip]:focus-visible::after{opacity:1;visibility:visible;transition:opacity .12s linear 2s,visibility 0s linear 2s}
.og-menu-option-focus{background:var(--og-menu-option-hover-background-color,#f2f4f7)}
.og-menu-option-disabled{color:var(--og-menu-option-disabled-color,#98a2b3);cursor:default}
.og-menu-option-checked::before{content:"✓";width:12px;color:var(--og-menu-accent-color,#1570ef)}
.og-menu-option[aria-checked="mixed"]::before{content:"–";width:12px;color:var(--og-menu-accent-color,#1570ef)}
.og-menu-option-text{flex:1}
.og-menu-option-icon{width:16px;flex:none;text-align:center}
.og-menu-option-shortcut{color:var(--og-menu-option-disabled-color,#98a2b3);font-size:12px}
.og-menu-option-subicon{color:var(--og-menu-option-disabled-color,#98a2b3)}
.og-menu-separator{height:1px;margin:4px 8px;background:var(--og-menu-separator-color,#eaecf0)}
.og-chooser-dialog{position:absolute;box-sizing:border-box;width:300px;height:300px;background:var(--og-chooser-background-color,#fff);border:1px solid var(--og-menu-border-color,#d0d5dd);border-radius:8px;box-shadow:0 8px 28px rgba(16,24,40,.18);display:flex;flex-direction:column;overflow:hidden}
.og-chooser-title-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 8px 8px 12px;border-bottom:1px solid var(--og-menu-separator-color,#eaecf0)}
.og-chooser-title{font-size:13px;font-weight:600;color:var(--og-menu-option-color,#344054);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.og-chooser-close{border:none;background:transparent;border-radius:4px;height:24px;width:24px;cursor:pointer;font-size:12px;color:var(--og-menu-option-color,#344054);flex:none}
.og-chooser-close:hover{background:var(--og-menu-option-hover-background-color,#f2f4f7)}
.og-chooser-header{display:flex;align-items:center;gap:6px;padding:8px;border-bottom:1px solid var(--og-menu-separator-color,#eaecf0)}
.og-chooser-header[hidden],.og-chooser-widget[hidden]{display:none}
.og-chooser-widget{display:flex;align-items:center}
.og-chooser-search-widget{flex:1;min-width:0}
.og-chooser-expand{border:1px solid var(--og-menu-border-color,#d0d5dd);background:var(--og-menu-background-color,#fff);border-radius:4px;height:24px;width:24px;cursor:pointer;font-size:12px}
.og-chooser-search-wrap{position:relative;flex:1;min-width:0;display:flex;align-items:center}
.og-chooser-search{flex:1;min-width:0;height:24px;border:1px solid var(--og-menu-border-color,#d0d5dd);border-radius:4px;padding:0 24px 0 8px;font-size:12px}
.og-chooser-clear{position:absolute;right:2px;border:none;background:transparent;border-radius:4px;height:20px;width:20px;cursor:pointer;font-size:10px;color:var(--og-menu-option-disabled-color,#98a2b3);padding:0}
.og-chooser-clear:hover{color:var(--og-menu-option-color,#344054)}
.og-chooser-tree{flex:1;overflow:auto;outline:none;padding:4px 0}
.og-chooser-row{display:flex;align-items:center;gap:6px;height:24px;padding-right:8px;font-size:12px;color:var(--og-menu-option-color,#344054);cursor:pointer;user-select:none}
.og-chooser-row-focus{background:var(--og-menu-option-hover-background-color,#f2f4f7)}
.og-chooser-row-label{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.og-chooser-row input[type=checkbox]{margin:0}
.og-chooser-empty{padding:16px;text-align:center;color:var(--og-menu-option-disabled-color,#98a2b3);font-size:12px}
`;

const STYLE_SELECTOR = 'style[data-opengrid="column-menu-popup"]';

export function ensurePopupStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.head.querySelector(STYLE_SELECTOR)) return;
  const style = document.createElement('style');
  style.setAttribute('data-opengrid', 'column-menu-popup');
  style.textContent = POPUP_STYLE_CSS;
  document.head.appendChild(style);
}
