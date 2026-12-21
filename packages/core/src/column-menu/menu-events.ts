// Dialect-neutral event vocabulary for the column-menu feature. The
// compatibility layer maps these kinds onto its host event names and builds
// host-shaped payloads, so no host identifiers cross into the feature layer.
export type OgColumnEventKind =
  | 'visible'
  | 'pinned'
  | 'moved'
  | 'resized'
  | 'sort'
  | 'everything'
  | 'reset';

export type OgMenuEventKind = 'menu-visible' | 'header-context';

export interface OgEventSink {
  // Payload carries semantic detail (id, value, source) as a plain record;
  // the dialect enriches it with its own envelope at the boundary.
  emit(kind: OgColumnEventKind | OgMenuEventKind, payload: Record<string, unknown>): void;
}
