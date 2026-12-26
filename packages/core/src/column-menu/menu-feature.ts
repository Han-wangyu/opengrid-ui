import { flushSync } from 'react-dom';
import type { HeaderMenuSeam } from '../react/types';
import { measureColumnWidths } from './canvas-measure';
import { guardMenuAnchor } from './menu-anchor-guard';
import type { OgColumnRef } from './column-facade';
import { type OgColumnSeeder, type OgLeafSeed } from './column-seed';
import {
  buildMenuRequest,
  type OgMenuDialect,
} from './menu-assembly';
import type { OgEventSink } from './menu-events';
import {
  OgPopupController,
  type OgChooserRequest,
  type OgPopupRequest,
} from './popup-controller';
import {
  headerSelector,
  resolveChooserParams,
  resolvePopupEventSource, resolvePopupRestoreTarget,
  toNativeMouseEvent,
} from './popup-open-utils';
import type { OgColumnStateStore } from './column-state-store';
import { createChooserTreeState, resolveChooserModel } from './chooser-tree-state';

export type PopupKind = 'menu' | 'chooser';

export interface OgPopupOptions {
  popupParent?: HTMLElement;
  // Host default keeps the button visible; hiding it on mouse-leave opts out.
  buttonAlwaysVisible: boolean;
  headerContextMenuSuppressed: boolean;
  scrollLockWhenOpen: boolean;
  autoSizePadding: number;
  skipHeaderOnAutoSize: boolean;
}

export interface OgPostProcessInput {
  kind: PopupKind | 'subMenu';
  column: OgColumnRef | null;
  // The connected root popup element (role=menu / role=dialog), supplied after
  // mount so host callbacks can mutate the live DOM.
  element: HTMLElement;
  // Menu button or context-header label for chooser handoff; null for a
  // contextmenu menu, and the focused element or body for direct chooser APIs.
  eventSource: HTMLElement | null;
  // Present only for the contextmenu open path; the native pointer event.
  mouseEvent?: MouseEvent;
}

export interface OgMenuFeatureParams {
  store: OgColumnStateStore;
  seeder: OgColumnSeeder;
  readDefs(): unknown;
  readOptions(): OgPopupOptions;
  menuDialect: OgMenuDialect;
  sink: OgEventSink;
  postProcess?(input: OgPostProcessInput): void;
}

// Hosts the popup controller and orchestrates the popup APIs, the header
// gesture seam, chooser visibility toggles, scroll locking and popup events.
export class OgColumnMenuFeature {
  readonly popup = new OgPopupController();

  readonly headerSeam: HeaderMenuSeam;

  private rootEl: HTMLElement | null = null;

  private openKind: PopupKind | null = null;

  private stopChooserSync: (() => void) | null = null; private deferredMenu: number | null = null;

  private popupMountDepth = 0; private chooserMountActive = false; private chooserClosePending = false;
  private announced = new Map<PopupKind, OgColumnRef | null>(); private menuCleanup: (() => void) | null = null; private menuAction = false; private closingKind: PopupKind | null = null;
  constructor(private readonly params: OgMenuFeatureParams) {
    this.headerSeam = {
      buttonState: id => {
        const seed = this.params.store.getSeed(id);
        if (!seed) return undefined;
        const request = this.popup.getRequest();
        return {
          suppressed: seed.menuButtonSuppressed,
          alwaysVisible: this.params.readOptions().buttonAlwaysVisible,
          open: request?.kind === 'menu' && request.columnId === id,
        };
      },
      onOpen: (id, anchor, restoreTarget) => {
        const request = this.popup.getRequest(); const wasOpen = this.openKind === 'menu';
        if (wasOpen) this.dismissPopup();
        if (wasOpen && request?.kind === 'menu' && request.columnId === id && request.eventSource !== null) return;
        this.openMenu(id, anchor, restoreTarget);
      },
      autoSize: id => { if (this.params.store.getSeed(id)?.autoSize) this.params.store.autoSize([id], this.params.readOptions().skipHeaderOnAutoSize); },
      onContextMenu: (id, event, restoreTarget) => {
        const seed = this.params.store.getSeed(id);
        if (!seed) return;
        const column = this.params.store.getRef(id);
        const suppressed = seed.contextMenuSuppressed
          || this.params.readOptions().headerContextMenuSuppressed;
        if (!suppressed) {
          event.preventDefault();
          const replaced = this.openKind === 'menu' ? this.announced.get('menu') ?? null : undefined;
          this.openMenu(id, restoreTarget, restoreTarget, event, undefined, replaced);
        }
        this.params.sink.emit('header-context', { id, event, column });
      },
    };
  }

  attachRoot(element: HTMLElement | null): void { this.rootEl = element; }

  getStore(): OgColumnStateStore { return this.params.store; }

  getPopupParent(): HTMLElement | undefined { return this.params.readOptions().popupParent; }

  // Chooser centering container: an explicit popupParent, else the rendered
  // grid surface inside the display:contents root wrapper, else body.
  getPositionParent = (): HTMLElement => {
    const explicit = this.params.readOptions().popupParent; if (explicit) return explicit;
    const grid = this.rootEl?.querySelector<HTMLElement>('.og-grid');
    return grid ?? this.rootEl ?? document.body;  };

  showMenu(key: unknown, attempt = 0): void { this.cancelDeferredMenu();
    const id = this.params.seeder.resolveKey(key);
    if (id === undefined || !this.params.store.has(id) || this.params.store.getHidden().has(id)) return;
    // Group placeholders with the same attribute are not the focusable leaf header.
    const header = this.rootEl?.querySelector(`${headerSelector(id)}[role="columnheader"]`) as HTMLElement | null;
    if (!header) { if (this.rootEl && attempt < 3) this.deferredMenu = requestAnimationFrame(() => { this.deferredMenu = null; this.showMenu(id, attempt + 1); }); return; }
    // Programmatic menu opens report the header button without a DOM event.
    const menuButton = header.querySelector<HTMLElement>('.og-header-menu-button'); this.openMenu(id, header, header, undefined, menuButton);
  }

  private cancelDeferredMenu(): void { if (this.deferredMenu !== null) cancelAnimationFrame(this.deferredMenu); this.deferredMenu = null; }

  hideMenu(): void { if (this.openKind === 'menu') this.dismissPopup(); }

  hideChooser(): void { if (this.openKind === 'chooser' && !this.chooserMountActive) { if (this.popupMountDepth > 0) this.chooserClosePending = true; else this.dismissPopup(); } }

  // UI gestures close through here so openKind, scroll lock and events stay consistent.
  dismissPopup = (reopenId?: string, keepDeferred = false): void => { if (!keepDeferred) this.cancelDeferredMenu();
    if (!this.openKind) return;
    const kind = this.openKind; const sequence = this.popup.getOpenSequence();
    this.openKind = null; this.chooserClosePending = false;
    this.stopChooserSync?.(); this.stopChooserSync = null;
    this.teardownMenuGuards();
    this.closingKind = kind; flushSync(() => this.popup.close());
    this.closingKind = null; if (this.popup.getOpenSequence() === sequence) this.emitVisible(false, kind);
    if (reopenId !== undefined) this.showMenu(reopenId);
  };

  // Live grid/popup-parent surfaces supplement the opening parent and body.
  // Clicks outside all of them, notably below body, stay open like v37.
  getCloseSurfaces(): HTMLElement[] {
    const surfaces: HTMLElement[] = [];
    if (this.rootEl) surfaces.push(this.rootEl);
    surfaces.push(this.params.readOptions().popupParent ?? document.body);
    return surfaces;
  }

  showChooser(apiParams?: unknown, launcherId?: string): void { this.cancelDeferredMenu();
    const { store, seeder, readDefs } = this.params;
    // Chooser visible:true precedes the replaced menu's visible:false.
    const hadMenuOpen = this.openKind === 'menu' || this.closingKind === 'menu' || this.announced.has('menu');
    const activeRequest = this.popup.getRequest();
    const body = typeof document === 'undefined' ? null : document.body;
    // Repeated choosers must not capture their own search input as restore target.
    const restoreTarget = resolvePopupRestoreTarget(activeRequest);
    const directEventSource = resolvePopupEventSource(activeRequest);
    const handoffAnchor = launcherId !== undefined && hadMenuOpen && activeRequest?.kind === 'menu'
      ? activeRequest.eventSource
        ?? activeRequest.anchor.querySelector<HTMLElement>('.og-header-label, .og-sort')
        ?? activeRequest.anchor
      : undefined;
    const launcherSeed = launcherId !== undefined ? store.getSeed(launcherId) : undefined;
    const chooserParams = resolveChooserParams(apiParams, launcherSeed?.chooserParams);
    const model = resolveChooserModel(readDefs(), chooserParams.columnLayout, seeder, field => store.resolveField(field), chooserParams.suppressSyncLayoutWithGrid === true ? undefined : store.getOrder());
    const chooser = createChooserTreeState(model, chooserParams.contractColumnSelection === true,
      Array.isArray(chooserParams.columnLayout), store.getHidden());
    const column = launcherId !== undefined ? store.getRef(launcherId) : null;
    let chooserMounted = false; let handoffPending = hadMenuOpen;
    const request: OgChooserRequest = {
      kind: 'chooser',
      ...(restoreTarget ? { restoreTarget } : {}),
      tree: chooser.tree,
      selectAllTree: chooser.selectAllTree(store),
      groupLocks: chooser.groupLocks,
      groupOverrides: chooser.groupOverrides,
      hidden: new Set(store.getHidden()),
      expanded: chooser.expanded,
      hasDefinitionGroups: model.hasDefinitionGroups,
      params: chooserParams,
      onToggleLeaf: (id, visible) => chooser.toggleLeaf(store, id, visible),
      onToggleGroup: (groupId, search) => {
        chooser.toggleGroup(store, groupId, search);
        const current = this.popup.getRequest();
        if (current?.kind === 'chooser' && current.onToggleGroup === request.onToggleGroup) {
          this.popup.updateChooser({ groupOverrides: chooser.groupOverrides });
        }
      },
      onToggleAll: search => { chooser.toggleAll(store, search); this.popup.updateChooser({ groupOverrides: chooser.groupOverrides }); },
      onSearchChange: () => this.popup.updateChooser(chooser.refreshSearch(store)),
      onExpansionChange: next => {
        chooser.setExpanded(next);
        this.popup.updateChooser({ expanded: next, groupOverrides: chooser.groupOverrides });
      },
      onPopupMount: element => {
        if (chooserMounted) return;
        chooserMounted = true; this.popupMountDepth += 1; this.chooserMountActive = true; const sequence = this.popup.getOpenSequence();
        try {
          this.emitVisible(true, 'chooser', column);
          if (handoffPending) {
            handoffPending = false;
            this.emitVisible(false, 'menu');
          }
          this.params.postProcess?.({
            kind: 'chooser',
            column,
            element,
            // Handoff keeps the menu source; direct APIs use live focus or body.
            eventSource: handoffAnchor ?? directEventSource ?? body,
          });
        } finally {
          this.popupMountDepth -= 1; this.chooserMountActive = false;
          if (this.chooserClosePending) { this.chooserClosePending = false; queueMicrotask(() => { if (this.openKind === 'chooser' && this.popup.getOpenSequence() === sequence) this.dismissPopup(); }); }
        }
      },
    };
    if (this.openKind === 'chooser') this.emitVisible(false, 'chooser');
    this.openKind = 'chooser';
    this.stopChooserSync?.(); this.stopChooserSync = null;
    this.stopChooserSync = store.subscribe(() => {
      if (this.openKind !== 'chooser') return;
      const model = resolveChooserModel(readDefs(), Array.isArray(chooserParams.columnLayout) ? undefined : chooserParams.columnLayout, seeder, undefined, chooserParams.suppressSyncLayoutWithGrid === true ? undefined : store.getOrder());
      const treeChanged = chooser.sync(model.tree, model.hasDefinitionGroups, store.getHidden(), model.liveTree);
      this.popup.updateChooser({
        selectAllTree: chooser.selectAllTree(store),
        groupLocks: chooser.groupLocks,
        groupOverrides: chooser.groupOverrides,
        hidden: chooser.displayHidden(store.getHidden()),
        hasDefinitionGroups: chooser.hasDefinitionGroups,
        ...(treeChanged ? { tree: chooser.tree, expanded: chooser.expanded } : {}),
      });
    });
    this.teardownMenuGuards();
    this.commitPopup(request);
  }

  measure(ids: readonly string[], skipHeader: boolean): Record<string, number> | undefined {
    if (!this.rootEl) return undefined;
    return measureColumnWidths({
      root: this.rootEl,
      ids,
      getSeed: id => this.params.store.getSeed(id),
      padding: this.params.readOptions().autoSizePadding,
      skipHeader,
    });
  }

  private openMenu(
    id: string,
    anchor: HTMLElement,
    restoreTarget: HTMLElement,
    event?: unknown,
    eventSource?: HTMLElement | null,
    replacedColumn?: OgColumnRef | null,
  ): void { this.cancelDeferredMenu();
    const { store, menuDialect, readOptions } = this.params;
    const column = store.getRef(id);
    if (!column) return;
    const request = buildMenuRequest(id, anchor, restoreTarget, {
      store,
      dialect: menuDialect,
      skipHeaderOnAutoSize: readOptions().skipHeaderOnAutoSize,
      openChooser: launcherId => this.showChooser(undefined, launcherId),
    });
    if (!request) { if (anchor !== restoreTarget) restoreTarget.focus(); if (replacedColumn !== undefined && this.openKind === 'menu') this.dismissPopup(); return; }
    const activate = request.onActivate; request.onActivate = item => { this.menuAction = true; try { activate(item); } finally { this.menuAction = false; } };
    const mouseEvent = toNativeMouseEvent(event); const popupEventSource = mouseEvent ? null : (eventSource ?? anchor);
    request.eventSource = popupEventSource;
    request.onSubMenuMount = (element, source, nativeEvent) => { this.popupMountDepth += 1; try { this.params.postProcess?.({ kind: 'subMenu', column, element, eventSource: source, ...(nativeEvent ? { mouseEvent: nativeEvent } : {}) }); } finally { this.popupMountDepth -= 1; } };
    // Fires after the menu DOM is connected: the contextmenu path carries the
    // native pointer event and no event source; button/API opens carry the
    // header menu button instead, matching the host envelope.
    let menuMounted = false;
    request.onPopupMount = element => {
      if (menuMounted) return;
      menuMounted = true;
      this.popupMountDepth += 1;
      try {
        this.params.postProcess?.({
          kind: 'menu',
          column,
          element,
          eventSource: popupEventSource,
          ...(mouseEvent ? { mouseEvent } : {}),
        });
        // postProcessPopup may have hidden or replaced this request; a stale
        // mount must not announce visible:true after its visible:false.
        if (this.popup.getRequest() === request) {
          this.emitVisible(true, 'menu', column);
          if (replacedColumn !== undefined && this.popup.getRequest() === request) {
            this.params.sink.emit('menu-visible', { visible: false, switchingTab: false, key: 'menu', column: replacedColumn });
          }
        } else if (this.popup.getRequest()?.kind === 'menu' && replacedColumn !== undefined && this.announced.get('menu') === replacedColumn) this.emitVisible(false, 'menu');
      } finally {
        this.popupMountDepth -= 1;
      }
    };
    if (this.openKind === 'chooser') { this.emitVisible(false, 'chooser'); if (this.announced.has('menu')) this.emitVisible(false, 'menu'); }
    this.stopChooserSync?.(); this.stopChooserSync = null; if (this.menuAction && this.openKind === 'menu') this.emitVisible(false, 'menu');
    this.openKind = 'menu';
    this.setupMenuGuards(request.restoreTarget);
    this.commitPopup(request);
  }

  private commitPopup(request: OgPopupRequest): void { this.chooserClosePending = false;
    // Calling flushSync from inside another popup's layout-effect mount is a
    // React lifecycle violation. The nested controller update is picked up by
    // the current commit; only top-level API opens need a synchronous flush.
    if (this.popupMountDepth > 0) this.popup.open(request);
    else flushSync(() => this.popup.open(request));
  }

  private emitVisible(visible: boolean, key: PopupKind, column: OgColumnRef | null = null): void {
    if (visible && this.closingKind) { const closing = this.closingKind; this.closingKind = null; this.emitVisible(false, closing); }
    const active = this.announced.get(key);
    if (visible) this.announced.set(key, column);
    else if (this.announced.delete(key)) column = active ?? null;
    else return;
    this.params.sink.emit('menu-visible', { visible, switchingTab: false, key, column });
  }

  private setupMenuGuards(anchor: HTMLElement): void {
    this.teardownMenuGuards();
    if (this.rootEl) {
      this.menuCleanup = guardMenuAnchor(this.rootEl, anchor,
        this.params.readOptions().scrollLockWhenOpen, () => {
          const request = this.popup.getRequest(); const store = this.params.store;
          if (request?.kind === 'menu' && store.has(request.columnId)
            && !store.getHidden().has(request.columnId)) this.dismissPopup(undefined, true);
        }, () => this.params.store.visibleOrder().indexOf(anchor.getAttribute('data-og-col-id') ?? ''));
    }
  }

  private teardownMenuGuards(): void {
    this.menuCleanup?.();
    this.menuCleanup = null;
  }
}
