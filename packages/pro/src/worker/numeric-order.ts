const lowWord = new Uint8Array(Uint32Array.of(1).buffer)[0] === 1 ? 0 : 1;
const highWord = 1 - lowWord;
const signBit = 0x8000_0000;

export function numericOrder(values: Float64Array, descending: boolean): Uint32Array | undefined {
  const words = new Uint32Array(values.buffer, values.byteOffset, values.length * 2);
  const lowerKeys = new Uint32Array(values.length);
  const upperKeys = new Uint32Array(values.length);
  let lowerVariation = 0;
  let upperVariation = 0;
  const direction = descending ? -1 : 0;
  let order = new Uint32Array(values.length);
  for (let slot = 0; slot < values.length; slot++) {
    const value = values[slot]!;
    if (Number.isNaN(value)) return;
    const offset = slot * 2;
    const high = value === 0 ? 0 : words[offset + highWord]!;
    const negative = high >> 31;
    // Float bits order by magnitude. Flip the positive sign bit and complement negative bits.
    lowerKeys[slot] = words[offset + lowWord]! ^ negative ^ direction;
    upperKeys[slot] = high ^ (negative | signBit) ^ direction;
    lowerVariation |= lowerKeys[slot]! ^ lowerKeys[0]!;
    upperVariation |= upperKeys[slot]! ^ upperKeys[0]!;
    order[slot] = slot;
  }

  if (!lowerVariation && !upperVariation) return order;
  const counts = new Uint32Array(256);
  let spare = new Uint32Array(order.length);
  for (const [keys, variation] of [[lowerKeys, lowerVariation], [upperKeys, upperVariation]] as const) {
    for (let shift = 0; shift < 32; shift += 8) {
      if (((variation >>> shift) & 255) === 0) continue;
      counts.fill(0);
      for (let index = 0; index < order.length; index++) {
        const bucket = (keys[index]! >>> shift) & 255;
        counts[bucket] = counts[bucket]! + 1;
      }
      let position = 0;
      for (let bucket = 0; bucket < counts.length; bucket++) {
        const size = counts[bucket]!;
        counts[bucket] = position;
        position += size;
      }
      for (let index = 0; index < order.length; index++) {
        const slot = order[index]!;
        const bucket = (keys[slot]! >>> shift) & 255;
        spare[counts[bucket]!] = slot;
        counts[bucket] = counts[bucket]! + 1;
      }
      [order, spare] = [spare, order];
    }
  }
  return order;
}
