import type { CellValue } from '@opengrid-ui/core/engine';

export type Ast =
  | { kind: 'literal'; value: CellValue }
  | { kind: 'ref'; id: string }
  | { kind: 'range'; start: string; end: string }
  | { kind: 'unary'; operator: '+' | '-'; node: Ast }
  | { kind: 'binary'; operator: string; left: Ast; right: Ast }
  | { kind: 'call'; name: string; args: Ast[] };

const cellName = /^\$?[a-z]+\$?[1-9][0-9]*$/i;
const operatorPrecedence: Readonly<Record<string, number>> = {
  '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1,
  '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 6,
};

export function normalizeCell(id: string) {
  if (!cellName.test(id)) throw new Error(`Invalid cell reference ${id}`);
  return id.replace(/\$/g, '').toUpperCase();
}

export function cellCoordinates(id: string) {
  const name = normalizeCell(id);
  const parts = /^([A-Z]+)([0-9]+)$/.exec(name)!;
  let column = 0;
  for (const letter of parts[1]!) column = column * 26 + letter.charCodeAt(0) - 64;
  const row = Number(parts[2]);
  if (row > 1_048_576 || column > 16_384) throw new Error(`Cell reference out of range ${id}`);
  return { column, row };
}

export function cellNameAt(column: number, row: number) {
  let name = '';
  for (let rest = column; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    name = String.fromCharCode(65 + (rest - 1) % 26) + name;
  }
  return name + String(row);
}

export function rangeCells(start: string, end: string): string[][] {
  const a = cellCoordinates(start);
  const b = cellCoordinates(end);
  const left = Math.min(a.column, b.column);
  const right = Math.max(a.column, b.column);
  const top = Math.min(a.row, b.row);
  const bottom = Math.max(a.row, b.row);
  if ((bottom - top + 1) * (right - left + 1) > 1_000_000) throw new Error('Formula range exceeds one million cells');
  return Array.from({ length: bottom - top + 1 }, (_, row) =>
    Array.from({ length: right - left + 1 }, (_, column) => cellNameAt(column + left, row + top)),
  );
}

export function parseFormula(formula: string): Ast {
  const text = formula.startsWith('=') ? formula.slice(1) : formula;
  const tokens = /\s*(?:(\d+(?:\.\d*)?|\.\d+)([eE][+-]?\d+)?|("(?:[^"]|"")*")|(\$?[a-z][a-z0-9_.$]*)|(<=|>=|<>|[-+*/^&=<>:,()]))/iy;
  const parts: string[] = [];
  for (let cursor = 0; cursor < text.length;) {
    if (text.slice(cursor).trim() === '') break;
    tokens.lastIndex = cursor;
    const match = tokens.exec(text);
    if (!match) throw new Error(`Invalid formula token at ${cursor + 1}`);
    const [, integer, exponent, quoted, name, symbol] = match;
    parts.push(integer ? integer + (exponent ?? '') : quoted ?? name ?? symbol!);
    cursor = tokens.lastIndex;
  }
  let index = 0;
  const current = () => parts[index];
  const take = () => parts[index++];
  function consume(expected: string) {
    if (take() !== expected) throw new Error(`Expected ${expected}`);
  }
  function prefix(): Ast {
    const token = take();
    if (!token) throw new Error('Expected an expression');
    if (token === '+' || token === '-') return { kind: 'unary', operator: token, node: expression(5) };
    if (token === '(') {
      const value = expression(0);
      consume(')');
      return value;
    }
    if (token.startsWith('"')) return { kind: 'literal', value: token.slice(1, -1).replace(/""/g, '"') };
    if (/^[\d.]/.test(token)) return { kind: 'literal', value: Number(token) };
    const name = token.toUpperCase();
    if (name === 'TRUE' || name === 'FALSE') return { kind: 'literal', value: name === 'TRUE' };
    if (current() === '(' && /^[A-Z_][A-Z0-9_.]*$/.test(name)) {
      take();
      const args: Ast[] = [];
      if (current() !== ')') {
        do {
          args.push(expression(0));
          if (current() !== ',') break;
          take();
        } while (true);
      }
      consume(')');
      return { kind: 'call', name, args };
    }
    const id = normalizeCell(name);
    if (current() === ':') {
      take();
      return { kind: 'range', start: id, end: normalizeCell(take() ?? '') };
    }
    return { kind: 'ref', id };
  }
  function expression(min: number): Ast {
    let node = prefix();
    while (current() && (operatorPrecedence[current()!] ?? -1) >= min) {
      const operator = take()!;
      const precedence = operatorPrecedence[operator]!;
      node = { kind: 'binary', operator, left: node, right: expression(precedence + (operator === '^' ? 0 : 1)) };
    }
    return node;
  }
  const root = expression(0);
  if (index !== parts.length) throw new Error(`Unexpected token ${current()}`);
  return root;
}

export function formulaDependencies(ast: Ast): Set<string> {
  const result = new Set<string>();
  function visit(node: Ast) {
    switch (node.kind) {
      case 'ref': result.add(node.id); return;
      case 'range': rangeCells(node.start, node.end).forEach(row => row.forEach(id => result.add(id))); return;
      case 'unary': visit(node.node); return;
      case 'binary': visit(node.left); visit(node.right); return;
      case 'call': node.args.forEach(visit); return;
      case 'literal': return;
    }
  }
  visit(ast);
  return result;
}
