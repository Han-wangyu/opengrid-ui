import { expect, it } from 'vitest';
import { evaluateFormula, FormulaError } from './evaluate';
import { cellCoordinates, cellNameAt, formulaDependencies, parseFormula, rangeCells } from './parser';
import { createFormulaSheet } from './sheet';

it('parses spreadsheet references, numeric literals and precedence', () => {
  const ast = parseFormula('=SUM($A$1:B2, 1.5e2, -2)^2&" items"');
  expect([...formulaDependencies(ast)]).toEqual(['A1', 'B1', 'A2', 'B2']);
  expect(evaluateFormula(ast, () => 1)).toBe('23104 items');
  expect(evaluateFormula(parseFormula('=-2^2'), () => null)).toBe(-4);
  expect(evaluateFormula(parseFormula('=2^3^2'), () => null)).toBe(512);
  expect(evaluateFormula(parseFormula('=(1 + +.1) / 2'), () => null)).toBeCloseTo(0.55);
  expect(evaluateFormula(parseFormula('=CONCAT("a""b",FALSE)'), () => null)).toBe('a"bfalse');
  const unavailable = new FormulaError('#N/A');
  expect(evaluateFormula(parseFormula('=A1'), () => { throw unavailable; })).toBe(unavailable);
  expect(evaluateFormula(parseFormula('=A1'), () => { throw new Error('Read failed'); })).toMatchObject({ code: '#REF!' });
  expect(cellCoordinates('$XFD$1048576')).toEqual({ column: 16384, row: 1048576 });
  expect(cellNameAt(27, 1)).toBe('AA1');
  expect(rangeCells('b2', 'a1')).toEqual([['A1', 'B1'], ['A2', 'B2']]);
  expect(() => rangeCells('A1', 'XFD1048576')).toThrow('range exceeds');
  expect(() => cellCoordinates('XFE1')).toThrow('out of range');
  expect(() => parseFormula('=1#2')).toThrow('Invalid formula token');
  expect(() => parseFormula('=SUM(3')).toThrow('Expected )');
  expect(() => parseFormula('=1 2')).toThrow('Unexpected token');
  expect(() => parseFormula('=(')).toThrow('Expected an expression');
});

it('recalculates only affected dependencies and replaces old dependency edges', () => {
  const sheet = createFormulaSheet({
    a1: 2, a2: 10, b1: '=SUM(A1:A2)', b2: '=B1*2', c1: '=COUNT(A1:A3)', c2: '=AVERAGE(A1:A2)',
    d1: '=MIN(A1:A2)', d2: '=MAX(A1:A2)', e1: '=ROUND(-1.235,2)', e2: '=IF(A1>1,"yes","no")',
  });
  expect([sheet.get('B1'), sheet.get('B2'), sheet.get('C1'), sheet.get('C2')]).toEqual([12, 24, 2, 6]);
  expect([sheet.get('D1'), sheet.get('D2'), sheet.get('E1'), sheet.get('E2')]).toEqual([2, 10, -1.24, 'yes']);
  const updates = sheet.apply({ A2: 30 });
  expect([...updates.keys()].sort()).toEqual(['A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2']);
  expect(sheet.get('B2')).toBe(64);
  sheet.apply({ B1: '=C1' });
  expect([...sheet.apply({ A3: 5 }).keys()]).toEqual(['A3', 'C1', 'B1', 'B2']);
  expect(sheet.get('B2')).toBe(6);
  expect(sheet.get('Z99')).toBeNull();
  expect(sheet.raw('b1')).toBe('=C1');
});

it('provides typed errors and lazy conditions', () => {
  const sheet = createFormulaSheet({
    A1: 'north', B1: 10, A2: 'south', B2: 20,
    C1: '=VLOOKUP("south", A1:B2, 2, FALSE)', C2: '=VLOOKUP("x",A1:B2,2)', C3: '=VLOOKUP("x",A1:B2,8)',
    D1: '=A100/0', D2: '=IF(FALSE,D1,TRUE)', D3: '=IF(FALSE,9)', E1: '=E2', E2: '=E1',
    F1: '=1+@', F2: '=MISSING(1)', F3: '=ROUND(1,99)', F4: '=A1+2',
    F5: '=AVERAGE(Z1:Z10)', F6: '=SUM()', F7: '=MIN()', F8: '=MAX()',
    F9: '=IF()', F10: '=VLOOKUP("north",A1:B2,2,TRUE)',
  });
  const get = (cell: string) => { const value = sheet.get(cell); return value instanceof FormulaError ? value.code : value; };
  expect(['C1','C2','C3','D1','D2','D3','E1','F1','F2','F3','F4','F5','F6','F7','F8','F9','F10'].map(get))
    .toEqual([20,'#N/A','#REF!','#DIV/0!',true,false,'#CYCLE!','#PARSE!','#NAME?','#NUM!','#VALUE!','#DIV/0!',0,0,0,'#VALUE!','#VALUE!']);
  sheet.apply({ E2: 42 });
  expect(get('E1')).toBe(42);
});

it('recalculates an out-of-order 20,000-cell chain and recovers after a conditional cycle', () => {
  const depth = 20_000;
  const last = `A${depth}`;
  const seed: Record<string, number | string | boolean> = {};
  for (let row = depth; row > 2; row--) seed[`A${row}`] = `=A${row - 1}+1`;
  Object.assign(seed, { A2: `=IF(B1,${last},A1+1)`, A1: 1, B1: false, D1: 9, E1: '=D1+3' });
  const sheet = createFormulaSheet(seed);
  expect(sheet.get(last)).toBe(depth);
  const edited = sheet.apply({ A1: 7 });
  expect(edited.size).toBe(depth);
  expect(edited.get('A10000')).toBe(10_006);
  expect(edited.get(last)).toBe(depth + 6);
  expect(edited.has('E1')).toBe(false);
  const cyclic = sheet.apply({ B1: true });
  expect(cyclic.get(last)).toBeInstanceOf(FormulaError);
  expect(cyclic.get(last)).toMatchObject({ code: '#CYCLE!' });
  expect(sheet.apply({ B1: false }).get(last)).toBe(depth + 6);
  expect(sheet.get('E1')).toBe(12);
});
