import type { CellValue } from '@opengrid-ui/core/engine';
import { evaluateFormula, FormulaError } from './evaluate';
import type { FormulaValue } from './evaluate';
import { cellCoordinates, formulaDependencies, normalizeCell, parseFormula } from './parser';
import type { Ast } from './parser';

interface Entry { value: CellValue; formula?: Ast; error?: FormulaError; dependencies: Set<string> }

export function createFormulaSheet(initial?: Readonly<Record<string, CellValue>>) {
  const entries = new Map<string, Entry>();
  const reverse = new Map<string, Set<string>>();
  const results = new Map<string, FormulaValue>();

  function compile(value: CellValue): Entry {
    if (typeof value !== 'string' || !value.startsWith('=')) return { value, dependencies: new Set() };
    try {
      const formula = parseFormula(value);
      const dependencies = formulaDependencies(formula);
      dependencies.forEach(cellCoordinates);
      return { value, formula, dependencies };
    } catch {
      return { value, error: new FormulaError('#PARSE!'), dependencies: new Set() };
    }
  }

  function evaluate(id: string, visited: Set<string>): FormulaValue {
    if (visited.has(id)) return new FormulaError('#CYCLE!');
    const cached = results.get(id);
    if (cached !== undefined) return cached;
    const entry = entries.get(id);
    if (!entry) return null;
    visited.add(id);
    const value = entry.error ?? (entry.formula ? evaluateFormula(entry.formula, dependency => evaluate(dependency, visited)) : entry.value);
    visited.delete(id);
    results.set(id, value);
    return value;
  }

  function get(id: string): FormulaValue {
    const value = normalizeCell(id);
    cellCoordinates(value);
    return evaluate(value, new Set());
  }

  function apply(changes: Readonly<Record<string, CellValue>>): ReadonlyMap<string, FormulaValue> {
    const additions = Object.entries(changes).map(([key, value]) => {
      const id = normalizeCell(key);
      cellCoordinates(id);
      return { id, entry: compile(value) };
    });
    for (const { id, entry } of additions) {
      for (const dependency of entries.get(id)?.dependencies ?? []) {
        const consumedBy = reverse.get(dependency);
        consumedBy?.delete(id);
        if (consumedBy?.size === 0) reverse.delete(dependency);
      }
      for (const dependency of entry.dependencies) {
        let consumedBy = reverse.get(dependency);
        if (!consumedBy) reverse.set(dependency, consumedBy = new Set());
        consumedBy.add(id);
      }
      entries.set(id, entry);
    }
    const dirty = new Set(additions.map(change => change.id));
    for (const id of dirty) {
      results.delete(id);
      reverse.get(id)?.forEach(dependent => dirty.add(dependent));
    }
    return new Map([...dirty].map(id => [id, evaluate(id, new Set())]));
  }

  if (initial) apply(initial);
  return { get, apply, raw: (id: string) => entries.get(normalizeCell(id))?.value ?? null };
}
