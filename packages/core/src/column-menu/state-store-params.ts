import type { OgColumnSeeder } from './column-seed';
import type { OgEventSink } from './menu-events';

export interface OgStateStoreParams {
  readDefs(): unknown;
  gridSortingOrder?(): Array<'asc' | 'desc' | null> | undefined;
  seeder: OgColumnSeeder;
  sink: OgEventSink;
  // DOM content measurement for auto-size; callers inject a deterministic
  // stub in unit tests and leave it undefined where no canvas exists.
  measure?: (ids: readonly string[], skipHeader: boolean) => Record<string, number> | undefined;
}
