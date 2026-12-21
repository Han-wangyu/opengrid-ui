import { isRecord, type OgLeafSeed } from './column-seed';

// Lazy field map: ordinary moves keep it; bulk state and definition commits clear it.
export class OgColumnFieldLookup {
  private fields: Map<string, string> | undefined;

  constructor(
    private readonly order: () => readonly string[],
    private readonly seed: (id: string) => OgLeafSeed | undefined,
  ) {}

  resolve(field: string): string | undefined {
    if (!this.fields) {
      this.fields = new Map<string, string>();
      for (const id of this.order()) {
        const def = this.seed(id)?.def;
        const candidate = isRecord(def) ? def.field : undefined;
        if (typeof candidate === 'string' && candidate && !this.fields.has(candidate)) {
          this.fields.set(candidate, id);
        }
      }
    }
    return this.fields.get(field);
  }

  clear(): void {
    this.fields = undefined;
  }
}
