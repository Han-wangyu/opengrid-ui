import type {
  OgChooserNode,
  OgChooserRow,
  OgGroupLockSnapshots,
  OgGroupOverrides,
} from '../engine/column-chooser';
import type { OgResolvedMenuItem } from '../engine/column-menu';

export interface OgChooserParams {
  suppressColumnFilter?: boolean;
  suppressColumnSelectAll?: boolean;
  suppressColumnExpandAll?: boolean;
  contractColumnSelection?: boolean;
  suppressSyncLayoutWithGrid?: boolean;
  columnLayout?: unknown;
}

export interface OgMenuRequest {
  kind: 'menu';
  // Anchor for positioning; restoreTarget receives focus after close and is
  // usually the header cell rather than the clicked button span.
  anchor: HTMLElement;
  restoreTarget: HTMLElement;
  // postProcessPopup eventSource: null for a contextmenu open, otherwise the
  // header menu button. Persisted across the menu->chooser handoff.
  eventSource?: HTMLElement | null | undefined;
  columnId: string;
  items: readonly OgResolvedMenuItem[];
  // Invoked on activation of an item whose token/def does not auto-close.
  onActivate(item: OgResolvedMenuItem): void;
  // Fires from a layout effect after the menu DOM is connected, carrying the
  // root menu element, so post-process callbacks can mutate the live popup.
  onPopupMount?(element: HTMLElement): void;
  onSubMenuMount?(element: HTMLElement, source: HTMLElement, mouseEvent?: MouseEvent): void;
}

export interface OgChooserRequest {
  kind: 'chooser';
  restoreTarget?: HTMLElement;
  tree: readonly OgChooserNode[];
  selectAllTree: readonly OgChooserNode[];
  groupLocks: OgGroupLockSnapshots;
  groupOverrides: OgGroupOverrides;
  hidden: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  hasDefinitionGroups: boolean;
  params: OgChooserParams;
  // The layer never mutates state itself: every toggle routes here and the
  // caller reopens/updates the request with the next immutable sets.
  onToggleLeaf(id: string, visible: boolean): void;
  onToggleGroup(groupId: string, search: string): void;
  onToggleAll(search: string): void;
  onSearchChange(): void;
  onExpansionChange(expanded: Set<string>): void;
  // Fires from a layout effect after the dialog DOM is connected, carrying the
  // root dialog element for post-process DOM mutation.
  onPopupMount?(element: HTMLElement): void;
}

export type OgPopupRequest = OgMenuRequest | OgChooserRequest;

// Imperative UI-state store. Framework-agnostic in shape (no React import):
// the presenter subscribes like a tiny external store, and compatibility
// seams drive it through grid API methods. Opening while another popup is
// active replaces it without an intervening null state, mirroring the
// reference's replacement event semantics.
export class OgPopupController {
  private requestValue: OgPopupRequest | null = null;

  private readonly listeners = new Set<() => void>();

  private version = 0;

  private openSequence = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  getOpenSequence = (): number => this.openSequence;

  getRequest = (): OgPopupRequest | null => this.requestValue;

  open(request: OgPopupRequest): void {
    this.openSequence += 1;
    this.requestValue = request;
    this.bump();
  }

  close = (): void => {
    if (!this.requestValue) return;
    this.requestValue = null;
    this.bump();
  };

  // Chooser-only state replacement that keeps the dialog open and avoids
  // close/open churn while the caller applies a visibility or expansion set.
  updateChooser(patch: Partial<Pick<OgChooserRequest,
    'tree' | 'selectAllTree' | 'groupLocks' | 'groupOverrides' |
    'hidden' | 'expanded' | 'hasDefinitionGroups'>>): void {
    if (this.requestValue?.kind !== 'chooser') return;
    this.requestValue = { ...this.requestValue, ...patch };
    this.bump();
  }

  private bump(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

export type { OgChooserRow };
