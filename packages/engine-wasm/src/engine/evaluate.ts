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

export function evaluateFormula(ast: Ast, read: Read): FormulaValue {
  function evaluate(node: Ast): FormulaInput {
    switch (node.kind) {
      case 'literal': return node.value;
      case 'ref': return read(node.id);
      case 'range': return rangeCells(node.start, node.end).map(row => row.map(read));
      case 'unary': return (node.operator === '-' ? -1 : 1) * numeric(evaluate(node.node));
      case 'binary': return calculation(node.operator, evaluate(node.left), evaluate(node.right));
      case 'call': {
        if (node.name === 'IF') {
          const [condition, yes, no] = node.args;
          if (!condition || !yes) return fault('#VALUE!');
          return scalar(evaluate(condition)) ? evaluate(yes) : no ? evaluate(no) : false;
        }
        return call(node.name, node.args.map(evaluate));
      }
    }
  }
  try { return scalar(evaluate(ast)); }
  catch (error) { return error instanceof FormulaError ? error : new FormulaError('#REF!'); }
}
