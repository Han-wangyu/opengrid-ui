export type RGB = readonly [number, number, number];
export interface DataBarRule {
  kind: 'bar'; min: number; max: number; color: string;
}
export interface ColorScaleRule {
  kind: 'scale'; min: number; max: number; low: RGB; high: RGB; mid?: RGB;
}
export interface HighlightRule {
  kind: 'highlight'; when(value: number): boolean; background: string; color?: string;
}
export type ConditionalRule = DataBarRule | ColorScaleRule | HighlightRule;

export function conditionalStyle(value: number, rule: ConditionalRule): { background?: string; color?: string } {
  if (!Number.isFinite(value)) return {};
  if (rule.kind === 'highlight') {
    return rule.when(value) ? { background: rule.background, ...(rule.color && { color: rule.color }) } : {};
  }
  const position = rule.max === rule.min ? .5 : Math.max(0, Math.min(1, (value - rule.min) / (rule.max - rule.min)));
  if (rule.kind === 'bar') return { background: `linear-gradient(to right, ${rule.color} ${position * 100}%, transparent ${position * 100}%)` };
  const from = rule.mid && position >= .5 ? rule.mid : rule.low;
  const to = rule.mid && position < .5 ? rule.mid : rule.high;
  const t = rule.mid ? position < .5 ? position * 2 : (position - .5) * 2 : position;
  return { background: `rgb(${from.map((channel, index) => Math.round(channel + (to[index]! - channel) * t)).join(', ')})` };
}
