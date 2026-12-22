export function revealAlign(position: unknown): number | undefined {
  return position === 'middle' ? 0.5
    : position === 'bottom' || position === 'end' ? 1
      : position === 'top' || position === 'start' ? 0 : undefined;
}
