import { expect, it } from 'vitest';
import { scrollMarks, summarizeScrollHeap } from './scroll-heap.mjs';

const mark = (name, ts) => ({ name, ts, pid: 1, tid: 2 });
const counter = (ts, jsHeapSizeUsed, pid = 1, tid = 2) => ({
  name: 'UpdateCounters', ts, pid, tid, args: { data: { jsHeapSizeUsed } },
});
const start = mark(scrollMarks.start, 10_000);
const end = mark(scrollMarks.end, 12_000);

it('finds the sampled peak within the measured renderer thread and interval', () => {
  expect(summarizeScrollHeap([
    counter(9_950, 500), counter(11_600, 64), end, counter(11_000, 600, 1, 3),
    counter(10_000, 40), start, counter(11_500, 80), counter(12_000, 48),
    counter(11_000, 400, 4, 2), counter(12_050, 900), counter(11_900, undefined),
  ])).toEqual({ sampleCount: 4, windowMs: 2, firstBytes: 40, peakBytes: 80, peakAtMs: 1.5, lastBytes: 48 });
});

it('fails without a complete window and renderer heap samples', () => {
  expect(() => summarizeScrollHeap([start, counter(11_000, 80)])).toThrow('complete scroll measurement window');
  expect(() => summarizeScrollHeap([start, { ...end, tid: 3 }])).toThrow('complete scroll measurement window');
  expect(() => summarizeScrollHeap([start, end, counter(9_999, 80), counter(11_000, 200, 1, 3)]))
    .toThrow('no renderer JS heap samples');
});
