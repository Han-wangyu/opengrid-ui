export type RGB = readonly [number, number, number];
export interface DataBarRule {
  kind: 'bar'; min: number; max: number; color: string; negativeColor?: string;
}
export interface ColorScaleRule {
  kind: 'scale'; min: number; max: number; low: RGB; high: RGB; mid?: RGB;
}
export interface HighlightRule {
  kind: 'highlight'; when(value: number): boolean; background: string; color?: string;
}
export type ConditionalRule = DataBarRule | ColorScaleRule | HighlightRule;

function fraction(value: number, min: number, max: number) {
  return max === min ? .5 : Math.max(0, Math.min(1, (value - min) / (max - min)));
}

function dataBar(value: number, rule: DataBarRule): { background?: string } {
  const max = Math.max(0, rule.max);
  const zero = rule.min < 0 ? fraction(0, rule.min, max) : 0;
  const position = fraction(value, rule.min, max);
  if (value === 0 || position === zero) return {};
  const start = Math.min(position, zero) * 100;
  const end = Math.max(position, zero) * 100;
  const color = value < 0 ? rule.negativeColor ?? rule.color : rule.color;
  return { background: `linear-gradient(to right, transparent ${start}%, ${color} ${start}%, ${color} ${end}%, transparent ${end}%)` };
}

export function conditionalStyle(value: number | null | undefined, rule: ConditionalRule): { background?: string; color?: string } {
  if (typeof value !== 'number' || !Number.isFinite(value)) return {};
  if (rule.kind === 'highlight') {
    return rule.when(value) ? { background: rule.background, ...(rule.color && { color: rule.color }) } : {};
  }
  if (rule.kind === 'bar') return dataBar(value, rule);
  const position = fraction(value, rule.min, rule.max);
  const from = rule.mid && position >= .5 ? rule.mid : rule.low;
  const to = rule.mid && position < .5 ? rule.mid : rule.high;
  const t = rule.mid ? position < .5 ? position * 2 : (position - .5) * 2 : position;
  return { background: `rgb(${from.map((channel, index) => Math.round(channel + (to[index]! - channel) * t)).join(', ')})` };
}
