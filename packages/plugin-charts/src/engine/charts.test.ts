import { expect, it, vi } from 'vitest';
import { attachChart, chartMenuItem, chartRange } from './bridge';
import { conditionalStyle } from './conditional';
import { numericExtent, sparklineGeometry } from './series';

it('produces stable sparkline geometry with gaps, negatives and empty input', () => {
  expect(numericExtent([null, NaN])).toBeNull();
  expect(numericExtent([-1, 5])).toEqual({ min: -1, max: 5 });
  const stats = sparklineGeometry([1, null, 2, -3], 60, 20, 'area');
  expect(stats.line.match(/M/g)).toHaveLength(2);
  expect(stats.area.match(/Z/g)).toHaveLength(2);
  expect(stats.bars.map(bar => bar.negative)).toEqual([false, false, true]);
  expect(sparklineGeometry([3], 60, 20, 'line').line).toBe('M30,10 L30,10');
  expect(sparklineGeometry([0], 60, 20, 'bar').bars[0]?.height).toBe(0);
  expect(sparklineGeometry([], 60, 20, 'bar')).toEqual({ line: '', area: '', bars: [] });
});

it('uses a common zero position for signed data bars and leaves zero or missing values blank', () => {
  const rule = { kind: 'bar' as const, min: -80, max: 120, color: 'green', negativeColor: 'red' };
  const painted = (from: number, to: number, color: string) => ({
    background: `linear-gradient(to right, transparent ${from}%, ${color} ${from}%, ${color} ${to}%, transparent ${to}%)`,
  });
  expect(conditionalStyle(-40, rule)).toEqual(painted(20, 40, 'red'));
  expect(conditionalStyle(60, rule)).toEqual(painted(40, 70, 'green'));
  expect(conditionalStyle(-900, rule)).toEqual(painted(0, 40, 'red'));
  expect(conditionalStyle(900, rule)).toEqual(painted(40, 100, 'green'));
  expect(conditionalStyle(-20, { kind: 'bar', min: -100, max: -20, color: 'green' })).toEqual(painted(80, 100, 'green'));
  expect(conditionalStyle(30, { kind: 'bar', min: 10, max: 50, color: 'green' })).toEqual(painted(0, 50, 'green'));
  for (const value of [0, -0, null, undefined, NaN, Infinity]) expect(conditionalStyle(value, rule)).toEqual({});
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

it('labels a chart with the selected data rows around an expanded detail', async () => {
  const onChart = vi.fn();
  const item = chartMenuItem({ label: 'Chart selection', onChart });
  await item.action({ row: 0, column: 0 }, [], {
    readSelection: async () => ({
      range: { top: 0, bottom: 2, left: 0, right: 0 }, columnIds: ['score'],
      rowIndices: [0, 2], values: [[14], [28]],
    }),
  });
  expect(onChart).toHaveBeenCalledWith({ label: 'Chart selection', categories: ['1', '3'],
    series: [{ name: 'score', values: [14, 28] }],
  });
});
