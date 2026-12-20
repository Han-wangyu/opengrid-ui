export const DEFAULT_MAX_WIDTH = Number.MAX_SAFE_INTEGER;

// User drag widths live in a local map keyed by column id. A synthetic
// column (the row-numbers column) is recreated from defaults whenever its
// option is toggled back on, so a stale drag width must not survive its
// removal: v37 resets the re-added column to its fitted width.
export function pruneSyntheticColumnWidth(
  widths: Readonly<Record<string, number>>,
  present: boolean,
  syntheticId: string,
): Record<string, number> {
  // Own-property check: a prototype-chain name (e.g. 'toString') must not
  // trigger a pointless copy that breaks the identity-return bailout.
  if (present || !Object.prototype.hasOwnProperty.call(widths, syntheticId)) return widths;
  const next = { ...widths };
  delete next[syntheticId];
  return next;
}
