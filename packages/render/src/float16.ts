export { encodeFloat16, decodeFloat16 } from "@fourjs/core";

/** Views binary16 byte storage as components, including unaligned byte slices. */
export function float16Words(bytes: Uint8Array): Uint16Array {
  const aligned = bytes.byteOffset % 2 === 0 ? bytes : Uint8Array.from(bytes);
  return new Uint16Array(
    aligned.buffer,
    aligned.byteOffset,
    aligned.byteLength / 2,
  );
}
