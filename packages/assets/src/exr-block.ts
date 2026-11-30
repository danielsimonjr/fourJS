import { FourError } from "@fourjs/core";

/** Rejects a malformed or unsupported EXR block with the loader error code. */
export function rejectExr(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "exr" },
  });
}
/** Inflates exactly the requested number of bytes. */
export async function inflateBlock(
  packed: Uint8Array,
  expected: number,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined")
    rejectExr("Compressed OpenEXR requires DecompressionStream.");
  const reader = new Response(Uint8Array.from(packed).buffer)
    .body!.pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  const decoded = new Uint8Array(expected);
  let at = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length > expected - at)
        rejectExr("Oversized OpenEXR inflated block.");
      decoded.set(chunk.value, at);
      at += chunk.value.length;
    }
  } catch (error) {
    await reader.cancel(error).catch(() => {});
    rejectExr("Invalid compressed OpenEXR block.");
  } finally {
    reader.releaseLock();
  }
  if (at !== expected) rejectExr("Truncated OpenEXR inflated block.");
  return decoded;
}
/** Reverses OpenEXR’s byte predictor and even/odd shuffle. */
export function unfilter(decoded: Uint8Array) {
  const expected = decoded.length;
  for (let i = 1; i < decoded.length; i++)
    decoded[i] = (decoded[i - 1] + decoded[i] - 128) & 255;
  const raw = new Uint8Array(expected),
    odd = Math.ceil(expected / 2);
  for (let i = 0; i < expected; i++)
    raw[i] = decoded[(i >> 1) + (i % 2 ? odd : 0)];
  return raw;
}

/** Expands OpenEXR’s signed byte-run packets to an exact length. */
export function decodeRle(packed: Uint8Array, expected: number) {
  const filtered = new Uint8Array(expected);
  let src = 0,
    dst = 0;
  while (src < packed.length) {
    const header = packed[src++];
    const literal = header >= 128;
    const count = literal ? 256 - header : header + 1;
    if (count > expected - dst || (literal ? count : 1) > packed.length - src)
      rejectExr("Invalid OpenEXR RLE packet length.");
    if (literal) {
      filtered.set(packed.subarray(src, src + count), dst);
      src += count;
    } else filtered.fill(packed[src++], dst, dst + count);
    dst += count;
  }
  if (dst !== expected) rejectExr("Truncated OpenEXR RLE scanline.");
  return filtered;
}
