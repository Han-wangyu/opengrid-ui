import type {
  OgColumnEventKind,
  OgEventSink,
  OgMenuEventKind,
} from '@opengrid-ui/core/column-menu';
import type { CompatGridApi, CompatGridOptions, EmitGridEvent } from '../types';
import { wrapColumnRef } from './column-ref-v37';

type EventKind = OgColumnEventKind | OgMenuEventKind;

const EVENT_NAMES: Record<EventKind, string> = {
  visible: 'columnVisible',
  pinned: 'columnPinned',
  moved: 'columnMoved',
  resized: 'columnResized',
  sort: 'sortChanged',
  everything: 'columnEverythingChanged',
  reset: 'columnsReset',
  'menu-visible': 'columnMenuVisibleChanged',
  'header-context': 'columnHeaderContextMenu',
};

// Host vocabulary for the popup-key field: v37 visible events name the
// surfaces columnMenu/columnChooser, while the core feature keeps neutral
// menu/chooser kinds.
const MENU_VISIBLE_KEYS: Record<string, string> = {
  menu: 'columnMenu',
  chooser: 'columnChooser',
};

export interface CompatEventSinkParams {
  api: CompatGridApi;
  options(): CompatGridOptions;
  emit: EmitGridEvent;
  emitOption: (type: string, payload: Record<string, unknown>) => void;
}

// Translates dialect-neutral feature events into host event names and
// host-shaped payloads (column facade, columnId, envelope) on both the api
// bus and the onXxx option channel.
export function createColumnEventSink(params: CompatEventSinkParams): OgEventSink {
  return {
    emit(kind, payload) {
      const type = EVENT_NAMES[kind];
      const translated: Record<string, unknown> = { ...payload };
      const wrapColumn = (value: unknown): unknown => {
        if (!value || typeof value !== 'object' || !('getId' in value)) return value;
        return wrapColumnRef(value as Parameters<typeof wrapColumnRef>[0]);
      };
      if ((kind === 'visible' || kind === 'pinned' || kind === 'resized' || kind === 'sort'
        || kind === 'moved') && Array.isArray(payload.columns)) {
        const columns = payload.columns.map(wrapColumn);
        translated.columns = columns;
        if (kind === 'sort') delete translated.column;
        else translated.column = columns.length === 1 ? columns[0] : null;
        translated.source = payload.source === 'chooser' ? 'columnMenu' : payload.source;
        if (kind === 'pinned') translated.pinned = payload.pin;
        delete translated.id;
        delete translated.columnId;
        delete translated.pin;
        if (kind === 'resized') {
          delete translated.width;
          if (!('flexColumns' in translated)) translated.flexColumns = null;
        }
      } else {
        if ('column' in payload) translated.column = wrapColumn(payload.column);
        if (typeof payload.id === 'string') translated.columnId = payload.id;
      }
      if (kind === 'everything' && payload.source === 'chooser') translated.source = 'columnMenu';
      if (kind === 'menu-visible'
        && typeof translated.key === 'string'
        && MENU_VISIBLE_KEYS[translated.key] !== undefined) {
        translated.key = MENU_VISIBLE_KEYS[translated.key];
      }
      const full = {
        type,
        api: params.api,
        context: params.options().context,
        ...translated,
      };
      params.emit(type, full);
      params.emitOption(type, full);
    },
  };
}
