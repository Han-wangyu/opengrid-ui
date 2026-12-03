import { expect, it } from 'vitest';
import { FormulaError } from '../engine/evaluate';
import { createFormulaSession } from './formula-session';

it('keeps the asynchronous formula API in order when there is no browser Worker', async () => {
  const sheet = createFormulaSession({ A1: 5, B1: '=A1*2', C1: '=B1/0' });
  const input = { A1: 7 };
  const change = sheet.apply(input);
  input.A1 = 100;
  expect(await sheet.get('B1')).toBe(14);
  const updated = await change;
  expect([...updated.keys()]).toEqual(['A1', 'B1', 'C1']);
  expect(updated.get('C1')).toBeInstanceOf(FormulaError);
  expect(await sheet.raw('b1')).toBe('=A1*2');
  await expect(sheet.apply({ invalid: 2 })).rejects.toThrow();
  expect(await sheet.get('B1')).toBe(14);
  const queued = sheet.get('B1');
  sheet.dispose();
  await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
});
