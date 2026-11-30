import type { UniformRandomSource } from "./random-spatial.js";

/** Creates an independent deterministic Mulberry32 stream. */
export function createMulberry32(seed = 1234567): UniformRandomSource {
  return {
    nextFloat01() {
      seed = (seed + 0x6d2b79f5) | 0;
      let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** Samples a version-four UUID using four uniform values from the caller's stream. */
export function sampleUuid(source: UniformRandomSource): string {
  const bytes = new Uint8Array(16);
  const words = new DataView(bytes.buffer);
  for (let offset = 0; offset < bytes.length; offset += 4) {
    words.setUint32(offset, source.nextFloat01() * 0xffffffff, true);
  }
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
