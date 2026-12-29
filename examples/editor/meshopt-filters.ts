// In-place postprocessing from Appendix B of KHR_meshopt_compression.
// Component offsets are relative to the view, which can start at any byte.
function invalid(): never {
  throw Error("Invalid meshopt attribute filter data.");
}

function signedRound(value: number) {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

function exponential(data: DataView) {
  for (let i = 0; i < data.byteLength; i += 4) {
    const packed = data.getInt32(i, true);
    const mantissa = (packed << 8) >> 8;
    const power = packed >> 24;
    // Some encoders use a smaller exponent as a sentinel for all-zero data.
    if (mantissa !== 0 && Math.abs(power) > 100) invalid();
    data.setFloat32(i, mantissa * 2 ** power, true);
  }
}

function rotations(data: DataView) {
  for (let i = 0; i < data.byteLength; i += 8) {
    const tag = data.getInt16(i + 6, true);
    const peak = tag | 3;
    const a = data.getInt16(i, true);
    const b = data.getInt16(i + 2, true);
    const c = data.getInt16(i + 4, true);
    if (
      peak < 7 ||
      (peak & (peak + 1)) !== 0 ||
      Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) > peak
    )
      invalid();
    // Stored components have a factor of sqrt(2) more precision. Complete
    // the positive component in those units before scaling to signed shorts.
    const squared = 2 * peak * peak;
    const missing = Math.sqrt(Math.max(0, squared - a * a - b * b - c * c));
    const scale = 32767 / Math.sqrt(squared);
    data.setInt16(i + 2 * (tag & 3), Math.round(missing * scale), true);
    data.setInt16(i + 2 * ((tag + 1) & 3), signedRound(a * scale), true);
    data.setInt16(i + 2 * ((tag + 2) & 3), signedRound(b * scale), true);
    data.setInt16(i + 2 * ((tag + 3) & 3), signedRound(c * scale), true);
  }
}

/** Restore filtered glTF attributes in place, including KHR color streams. */
export function filterAttributes(
  target: Uint8Array,
  count: number,
  stride: number,
  filter: string,
): void {
  const size = count * stride;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Number.isInteger(stride) ||
    stride < 4 ||
    stride > 256 ||
    stride % 4 !== 0 ||
    size > target.byteLength ||
    size > 64 * 1024 * 1024
  )
    invalid();
  const data = new DataView(target.buffer, target.byteOffset, size);
  if (filter === "EXPONENTIAL") return exponential(data);
  if (filter === "QUATERNION" && stride === 8) return rotations(data);
  if (
    (stride !== 4 && stride !== 8) ||
    (filter !== "OCTAHEDRAL" && filter !== "COLOR")
  )
    invalid();

  const width = stride / 4;
  const max = width === 1 ? 255 : 65535;
  const signed = (i: number) =>
    width === 1 ? data.getInt8(i) : data.getInt16(i, true);
  const unsigned = (i: number) =>
    width === 1 ? data.getUint8(i) : data.getUint16(i, true);
  function write(i: number, value: number) {
    if (width === 1) data.setUint8(i, value);
    else data.setUint16(i, value, true);
  }
  if (filter === "OCTAHEDRAL") {
    for (let i = 0; i < size; i += stride) {
      const peak = signed(i + 2 * width);
      let x = signed(i);
      let y = signed(i + width);
      if (
        peak < 1 ||
        (peak & (peak + 1)) !== 0 ||
        Math.max(Math.abs(x), Math.abs(y)) > peak
      )
        invalid();
      // Unfold the lower hemisphere in integer space. The fourth component
      // is opaque, e.g. a tangent handedness, and must remain intact.
      const z = peak - Math.abs(x) - Math.abs(y);
      if (z < 0) {
        x += Math.sign(x) * z;
        y += Math.sign(y) * z;
      }
      const scale = (max >> 1) / Math.sqrt(x * x + y * y + z * z);
      write(i, signedRound(x * scale));
      write(i + width, signedRound(y * scale));
      write(i + 2 * width, signedRound(z * scale));
    }
    return;
  }

  for (let i = 0; i < size; i += stride) {
    const alpha = unsigned(i + 3 * width);
    if (alpha < 2) invalid();
    const marker = 1 << (31 - Math.clz32(alpha));
    const peak = 2 * marker - 1;
    const luma = unsigned(i);
    const orange = signed(i + width);
    const green = signed(i + 2 * width);
    const red = luma - green + orange;
    const blue = luma - green - orange;
    const g = luma + green;
    if (
      Math.abs(orange) >= marker ||
      Math.abs(green) >= marker ||
      Math.min(red, g, blue) < 0 ||
      Math.max(red, g, blue) > peak
    )
      invalid();
    const scale = max / peak;
    // Extend the alpha value back to full precision by repeating its low bit.
    const opacity = 2 * (alpha - marker) + (alpha & 1);
    write(i, Math.round(red * scale));
    write(i + width, Math.round(g * scale));
    write(i + 2 * width, Math.round(blue * scale));
    write(i + 3 * width, Math.round(opacity * scale));
  }
}
