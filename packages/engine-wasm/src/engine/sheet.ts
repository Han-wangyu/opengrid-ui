import type { CellValue } from '@opengrid-ui/core/engine';
import { formulaSteps, FormulaError } from './evaluate';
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

  function readAvailable(id: string): FormulaValue | undefined {
    const cached = results.get(id);
    if (cached !== undefined) return cached;
    const entry = entries.get(id);
    return entry?.formula ? undefined : entry?.error ?? entry?.value ?? null;
  }

  function evaluate(id: string): FormulaValue {
    const available = readAvailable(id);
    if (available !== undefined) return available;

    function pending(cell: string) {
      return { id: cell, steps: formulaSteps(entries.get(cell)!.formula!, readAvailable) };
    }
    const stack = [pending(id)];
    const active = new Set([id]);
    let value: FormulaValue = null;
    while (stack.length) {
      const frame = stack[stack.length - 1]!;
      const step = frame.steps.next(value);
      if (step.done) {
        value = step.value;
        results.set(frame.id, value);
        active.delete(frame.id);
        stack.pop();
        continue;
      }

      // A yielded reference is an uncached formula requested by the current frame.
      const dependency = step.value;
      if (active.has(dependency)) value = new FormulaError('#CYCLE!');
      else {
        active.add(dependency);
        stack.push(pending(dependency));
      }
    }
    return value;
  }

  function get(id: string): FormulaValue {
    const value = normalizeCell(id);
    cellCoordinates(value);
    return evaluate(value);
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
    const changed = new Map<string, FormulaValue>();
    for (const id of dirty) changed.set(id, evaluate(id));
    return changed;
  }

  if (initial) apply(initial);
  return { get, apply, raw: (id: string) => entries.get(normalizeCell(id))?.value ?? null };
}
