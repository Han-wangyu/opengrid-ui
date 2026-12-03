import { expect, it, vi } from 'vitest';
import { attachChart, chartRange } from './bridge';
import { conditionalStyle } from './conditional';
import { numericExtent, sparklineGeometry } from './series';

it('produces stable sparkline geometry with gaps, negatives and empty input', () => {
  expect(numericExtent([null, NaN])).toBeNull();
  expect(numericExtent([-1, 5])).toEqual({ min: -1, max: 5 });
  const stats = sparklineGeometry([1, null, 2, -3], 60, 20, 'area');
  expect(stats.line.match(/M/g)).toHaveLength(2);
  expect(stats.area.match(/Z/g)).toHaveLength(2);
  expect(stats.bars.map(bar => bar.negative)).toEqual([false, false, true]);
  expect(sparklineGeometry([3], 60, 20, 'line').line).toBe('M30,10');
  expect(sparklineGeometry([], 60, 20, 'bar')).toEqual({ line: '', area: '', bars: [] });
});

it('scales colors and data bars and invokes a custom chart bridge', async () => {
  expect(conditionalStyle(NaN, { kind: 'bar', min: 0, max: 100, color: 'red' })).toEqual({});
  expect(conditionalStyle(55, { kind: 'bar', min: 0, max: 100, color: 'red' }).background).toContain('55.');
  expect(conditionalStyle(45, { kind: 'bar', min: 0, max: 90, color: 'red' }).background).toContain('50%');
  expect(conditionalStyle(2, { kind: 'highlight', when: value => value > 1, background: 'blue', color: 'white' }))
    .toEqual({ background: 'blue', color: 'white' });
  expect(conditionalStyle(0, { kind: 'highlight', when: value => value > 1, background: 'blue' })).toEqual({});
  const scale = { kind: 'scale' as const, min: 0, max: 100, low: [0, 0, 0] as const, high: [200, 200, 200] as const };
  expect(conditionalStyle(50, scale).background).toBe('rgb(100, 100, 100)');
  expect(conditionalStyle(25, { ...scale, mid: [50, 50, 50] }).background).toBe('rgb(25, 25, 25)');
  expect(conditionalStyle(75, { ...scale, mid: [50, 50, 50] }).background).toBe('rgb(125, 125, 125)');
  expect(conditionalStyle(0, { ...scale, min: 0, max: 0 }).background).toBe('rgb(100, 100, 100)');
  const input = {
    label: 'Revenue', range: { top: 0, bottom: 1, left: 0, right: 2 }, columns: ['Month', 'Sales', 'Costs'],
    read: async () => [['Jan', 20, 10], ['Feb', 25, null]],
  };
  const data = await chartRange({ ...input, categoryColumn: 0 });
  expect(data).toEqual({ label: 'Revenue', categories: ['Jan', 'Feb'], series: [
    { name: 'Sales', values: [20, 25] }, { name: 'Costs', values: [10, null] },
  ] });
  expect((await chartRange(input)).categories).toEqual(['1', '2']);
  const release = vi.fn();
  const mount = vi.fn(() => release);
  const target = {} as HTMLElement;
  attachChart(target, { mount }, data)();
  expect(mount).toHaveBeenCalledWith(target, data);
  expect(release).toHaveBeenCalled();
});
