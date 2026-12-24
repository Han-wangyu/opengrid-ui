interface FocusContainer {
  contains(node: Node | null): boolean;
}

interface FocusRoot {
  querySelector(selectors: string): FocusContainer | null;
}

export function isFocusInSubmenu(root: FocusRoot | null, active: Element | null): boolean {
  return root?.querySelector('.og-column-menu')?.contains(active) ?? false;
}

export function shouldCloseSubmenuOnParentHover(openSub: number | null, focusInSubmenu: boolean): boolean {
  return openSub !== null && !focusInSubmenu;
}
