import type { Ktx2Level, Ktx2Supercompression } from "./ktx2.js";
/** Reads a bounded decompressed level into one exact allocation. */
async function unpackLevel(
  bytes: Uint8Array,
  format: string,
  expected: number,
) {
  const stream = new Response(Uint8Array.from(bytes).buffer).body!.pipeThrough(
    new DecompressionStream(
      format as ConstructorParameters<typeof DecompressionStream>[0],
    ),
  );
  const reader = stream.getReader(),
    output = new Uint8Array(expected);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > expected - offset) {
        await reader.cancel();
        throw new RangeError(
          "KTX2 inflated level exceeds its declared length.",
        );
      }
      output.set(value, offset);
      offset += value.length;
    }
  } catch (error) {
    if (error instanceof RangeError) throw error;
    try {
      await reader.cancel(error);
    } catch {
      // The stream has already failed; the decode error below is the one to report.
    }
    throw new RangeError("Invalid KTX2 compressed level.", { cause: error });
  } finally {
    reader.releaseLock();
  }
  if (offset !== expected)
    throw new RangeError("Truncated KTX2 inflated level.");
  return output;
}

/** Reads the native level or expands its compressed stream to the validated exact footprint. */
export async function readKtx2Level(
  encoded: ArrayBuffer,
  entry: Ktx2Level,
  scheme: Ktx2Supercompression,
  expected: number,
  decompressZstd?: (
    source: Uint8Array,
    expected: number,
  ) => Uint8Array | Promise<Uint8Array>,
): Promise<Uint8Array> {
  const compressed = scheme !== "none";
  let raw: Uint8Array = new Uint8Array(
    encoded,
    entry.byteOffset,
    entry.byteLength,
  );
  if (compressed)
    raw =
      scheme === "zstd" && decompressZstd
        ? await decompressZstd(raw, expected)
        : await unpackLevel(
            raw,
            scheme === "zstd" ? "zstd" : "deflate",
            expected,
          );
  if (raw.byteLength !== expected)
    throw new RangeError("Invalid KTX2 inflated level length.");
  return raw;
}
