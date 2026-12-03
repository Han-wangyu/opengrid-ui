import assert from 'node:assert/strict';

export const scrollMarks = { start: 'og-scroll-measurement-start', end: 'og-scroll-measurement-end' };

export function summarizeScrollHeap(events) {
  const start = events.find(event => event.name === scrollMarks.start);
  const end = events.find(event => event.name === scrollMarks.end);
  assert(start && end && start.pid === end.pid && start.tid === end.tid && start.ts < end.ts,
    'The trace is missing a complete scroll measurement window');

  const samples = events.filter(event =>
    event.name === 'UpdateCounters' && event.pid === start.pid && event.tid === start.tid
    && event.ts >= start.ts && event.ts <= end.ts && Number.isFinite(event.args?.data?.jsHeapSizeUsed),
  ).map(event => ({ timestamp: event.ts, bytes: event.args.data.jsHeapSizeUsed }))
    .sort((left, right) => left.timestamp - right.timestamp);
  assert(samples.length, 'The trace has no renderer JS heap samples during scrolling');

  const peak = samples.reduce((highest, sample) => sample.bytes > highest.bytes ? sample : highest);
  return {
    sampleCount: samples.length,
    windowMs: (end.ts - start.ts) / 1_000,
    firstBytes: samples[0].bytes,
    peakBytes: peak.bytes,
    peakAtMs: (peak.timestamp - start.ts) / 1_000,
    lastBytes: samples.at(-1).bytes,
  };
}
