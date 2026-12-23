/** Expand a TIFF strip with an exact output limit, including TIFF's early-change LZW codes. */
export async function unpackTiffStrip(
  input: Uint8Array,
  compression: number,
  length: number,
): Promise<Uint8Array> {
  if (compression === 1) {
    if (input.length < length) throw new RangeError("Truncated TIFF strip.");
    return input.subarray(0, length);
  }
  const output = new Uint8Array(length);
  let at = 0;
  if (compression === 32773) {
    for (let i = 0; i < input.length && at < length;) {
      const code = input[i++];
      if (code === 128) continue;
      const count = code < 128 ? code + 1 : 257 - code;
      if (count > length - at || i + (code < 128 ? count : 1) > input.length)
        throw new RangeError("Invalid TIFF PackBits run.");
      if (code < 128) {
        output.set(input.subarray(i, i + count), at);
        i += count;
      } else output.fill(input[i++], at, at + count);
      at += count;
    }
  } else if (compression === 5) {
    const prefix = new Uint16Array(4096),
      suffix = new Uint8Array(4096),
      stack = new Uint8Array(4096);
    let bits = 9,
      next = 258,
      previous = -1,
      first = 0,
      bit = 0;
    while (bit + bits <= input.length * 8) {
      let code = 0;
      for (let j = 0; j < bits; j++, bit++)
        code =
          code * 2 + ((input[Math.floor(bit / 8)] >>> (7 - (bit % 8))) & 1);
      if (code === 256) {
        bits = 9;
        next = 258;
        previous = -1;
        continue;
      }
      if (code === 257) break;
      let entry = code,
        used = 0;
      if (entry === next && previous >= 0) {
        stack[used++] = first;
        entry = previous;
      }
      if (entry >= next)
        throw new RangeError("Invalid TIFF LZW dictionary code.");
      while (entry >= 258) {
        stack[used++] = suffix[entry];
        entry = prefix[entry];
      }
      first = entry;
      stack[used++] = first;
      if (used > length - at) throw new RangeError("Oversized TIFF LZW strip.");
      while (used) output[at++] = stack[--used];
      if (previous >= 0 && next < 4096) {
        prefix[next] = previous;
        suffix[next++] = first;
        if (bits < 12 && next === (1 << bits) - 1) bits++;
      }
      previous = code;
    }
  } else if (compression === 8 || compression === 32946) {
    const reader = new Response(input.slice().buffer)
      .body!.pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value.length > length - at)
          throw new RangeError("Oversized TIFF deflate strip.");
        output.set(value, at);
        at += value.length;
      }
    } catch (error) {
      await reader.cancel(error).catch(() => {});
      if (error instanceof RangeError) throw error;
      throw new RangeError("Invalid TIFF deflate strip.", { cause: error });
    } finally {
      reader.releaseLock();
    }
  } else throw new RangeError("Unsupported TIFF compression.");
  if (at !== length) throw new RangeError("Incomplete TIFF strip.");
  return output;
}
