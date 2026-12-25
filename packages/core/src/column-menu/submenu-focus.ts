interface FocusContainer {
  contains(node: Node | null): boolean;
}

interface FocusRoot {
  querySelector(selectors: string): FocusContainer | null;
}

interface FocusLayer extends FocusContainer {
  parentElement: { closest(selectors: string): FocusContainer | null } | null;
}

interface FocusTarget {
  closest?(selectors: string): FocusContainer | null;
}

export function isFocusInSubmenu(root: FocusRoot | null, active: Element | null): boolean {
  return root?.querySelector('.og-column-menu')?.contains(active) ?? false;
}

export function shouldCloseSubmenuOnParentHover(openSub: number | null, focusInSubmenu: boolean): boolean {
  return openSub !== null && !focusInSubmenu;
}

export function isFocusInGrandchildSubmenu(root: FocusRoot | null, active: Element | null): boolean {
  return root?.querySelector(':scope > .og-column-menu > .og-column-menu')?.contains(active) ?? false;
}

export function isFocusInSameLayer(root: FocusContainer | null, target: FocusTarget | null): boolean {
  return root !== null && target?.closest?.('.og-column-menu') === root;
}

export function shouldDeferSiblingHover(openSub: number | null, hovered: number, disabled: boolean): boolean {
  return !disabled && openSub !== null && openSub !== hovered;
}

export function shouldDeferOpenParentHover(openSub: number | null, hovered: number, disabled: boolean, focusInSubmenu: boolean): boolean {
  return !disabled && openSub === hovered && focusInSubmenu;
}

export function shouldPreventDeferredItemFocus(openSub: number | null, hovered: number, disabled: boolean, hasSubmenu: boolean): boolean {
  return !hasSubmenu && shouldDeferSiblingHover(openSub, hovered, disabled);
}

export function shouldInitializeActiveOnDisabledFocus(active: number, first: number): boolean {
  return active < 0 && first >= 0;
}

export function shouldRestoreActiveOnDisabledFocus(active: number, focusInSameLayer: boolean, activeEnabled: boolean): boolean {
  return active >= 0 && !focusInSameLayer && activeEnabled;
}

export function shouldRestoreParentFocus(root: FocusLayer | null, active: Node | null): boolean {
  return root?.contains(active) === true || root?.parentElement?.closest('.og-column-menu')?.contains(active) !== true;
}
