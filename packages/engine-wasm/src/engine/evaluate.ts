import type { CellValue } from '@opengrid-ui/core/engine';
import { rangeCells } from './parser';
import type { Ast } from './parser';

export type FormulaErrorCode = '#PARSE!' | '#REF!' | '#CYCLE!' | '#DIV/0!' | '#VALUE!' | '#N/A' | '#NAME?' | '#NUM!';
export class FormulaError extends Error {
  constructor(readonly code: FormulaErrorCode) { super(code); }
}

export type FormulaValue = CellValue | FormulaError;
type FormulaInput = FormulaValue | FormulaValue[][];
type Read = (id: string) => FormulaValue;
type ReadAvailable = (id: string) => FormulaValue | undefined;
type Steps<T> = Generator<string, T, FormulaValue>;
const fault = (code: FormulaErrorCode): never => { throw new FormulaError(code); };
const scalar = (value: FormulaInput): CellValue => {
  if (value instanceof FormulaError) throw value;
  if (Array.isArray(value)) return fault('#VALUE!');
  return value;
};
const numeric = (value: FormulaInput): number => {
  const result = Number(scalar(value));
  if (!Number.isFinite(result)) return fault('#VALUE!');
  return result;
};
const render = (value: FormulaInput): string => String(scalar(value) ?? '');

function calculation(operator: string, left: FormulaInput, right: FormulaInput): CellValue {
  if (operator === '&') return render(left) + render(right);
  if (operator === '=' || operator === '<>') return (scalar(left) === scalar(right)) === (operator === '=');
  if (['<', '<=', '>', '>='].includes(operator)) {
    const a = scalar(left);
    const b = scalar(right);
    const diff = typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''));
    if (operator === '<') return diff < 0;
    if (operator === '<=') return diff <= 0;
    if (operator === '>') return diff > 0;
    return diff >= 0;
  }
  const a = numeric(left);
  const b = numeric(right);
  let result: number;
  switch (operator) {
    case '+': result = a + b; break;
    case '-': result = a - b; break;
    case '*': result = a * b; break;
    case '/': if (b === 0) return fault('#DIV/0!'); result = a / b; break;
    case '^': result = a ** b; break;
    default: return fault('#PARSE!');
  }
  return Number.isFinite(result) ? result : fault('#NUM!');
}

function flat(args: FormulaInput[]): CellValue[] {
  return args.flatMap(arg => Array.isArray(arg) ? arg.flat().map(scalar) : [scalar(arg)]);
}

function call(name: string, args: FormulaInput[]): FormulaValue {
  if (name === 'CONCAT') return flat(args).map(value => value ?? '').join('');
  if (name === 'ROUND') {
    const [value = null, digits = 0] = args;
    const number = numeric(value);
    const precision = Math.trunc(numeric(digits));
    if (precision < -15 || precision > 15) return fault('#NUM!');
    const multiplier = 10 ** precision;
    return Math.sign(number) * Math.round(Math.abs(number) * multiplier) / multiplier;
  }
  if (name === 'VLOOKUP') {
    const [needle = null, table, column = 1, approximate = false] = args;
    if (!Array.isArray(table) || scalar(approximate)) return fault('#VALUE!');
    const index = numeric(column) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= (table[0]?.length ?? 0)) return fault('#REF!');
    const match = table.find(row => scalar(row[0] ?? null) === scalar(needle));
    return match ? scalar(match[index] ?? null) : fault('#N/A');
  }
  if (!['SUM', 'AVG', 'AVERAGE', 'MIN', 'MAX', 'COUNT'].includes(name)) return fault('#NAME?');
  const values = flat(args).filter((value): value is number => typeof value === 'number');
  if (name === 'COUNT') return values.length;
  if (name === 'MIN') return values.length ? values.reduce((a, b) => Math.min(a, b)) : 0;
  if (name === 'MAX') return values.length ? values.reduce((a, b) => Math.max(a, b)) : 0;
  const sum = values.reduce((total, value) => total + value, 0);
  if (name === 'SUM') return sum;
  return values.length ? sum / values.length : fault('#DIV/0!');
}

function* evaluate(node: Ast, read: ReadAvailable): Steps<FormulaInput> {
  switch (node.kind) {
    case 'literal': return node.value;
    case 'ref': {
      const value = read(node.id);
      return value === undefined ? yield node.id : value;
    }
    case 'range': {
      const values: FormulaValue[][] = [];
      for (const row of rangeCells(node.start, node.end)) {
        const cells: FormulaValue[] = [];
        for (const id of row) {
          const value = read(id);
          cells.push(value === undefined ? yield id : value);
        }
        values.push(cells);
      }
      return values;
    }
    case 'unary': return (node.operator === '-' ? -1 : 1) * numeric(yield* evaluate(node.node, read));
    case 'binary': return calculation(node.operator, yield* evaluate(node.left, read), yield* evaluate(node.right, read));
    case 'call': {
      if (node.name === 'IF') {
        const [condition, yes, no] = node.args;
        if (!condition || !yes) return fault('#VALUE!');
        if (scalar(yield* evaluate(condition, read))) return yield* evaluate(yes, read);
        return no ? yield* evaluate(no, read) : false;
      }
      const args: FormulaInput[] = [];
      for (const arg of node.args) args.push(yield* evaluate(arg, read));
      return call(node.name, args);
    }
  }
}

export function* formulaSteps(ast: Ast, read: ReadAvailable): Steps<FormulaValue> {
  try { return scalar(yield* evaluate(ast, read)); }
  catch (error) { return error instanceof FormulaError ? error : new FormulaError('#REF!'); }
}

export function evaluateFormula(ast: Ast, read: Read): FormulaValue {
  const steps = formulaSteps(ast, read);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
