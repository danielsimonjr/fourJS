import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { exportKtx2 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

/** Read the KTX 2 header fields, format descriptor and level payloads. */
function read(file) {
  const bytes = Uint8Array.from(new Uint8Array(file)),
    view = new DataView(bytes.buffer);
  const word = (at) => view.getUint32(at, true);
  expect([...bytes.subarray(0, 12)]).toEqual([
    171, 75, 84, 88, 32, 50, 48, 187, 13, 10, 26, 10,
  ]);
  return {
    vkFormat: word(12),
    // Type size, dimensions, layers, faces, levels and supercompression.
    layout: Array.from({ length: 8 }, (_, i) => word(16 + 4 * i)),
    dataFormatDescriptor: bytes.slice(word(48), word(48) + word(52)),
    levels: Array.from({ length: word(40) }, (_, i) => {
      const [offset, length, uncompressed] = [0, 8, 16].map((at) =>
        Number(view.getBigUint64(80 + 24 * i + at, true)),
      );
      return { uncompressed, data: bytes.slice(offset, offset + length) };
    }),
  };
}

it("matches r187 format descriptors and level bytes across supported 2D data textures", async () => {
  for (const channels of [1, 2, 4]) {
    for (const ArrayType of [Uint8Array, Uint16Array, Float32Array]) {
      const data = ArrayType.from({ length: 4 * channels }, (_, i) => i);
      for (const colorSpace of ["linear", "none", "srgb"]) {
        if (ArrayType !== Uint8Array && colorSpace === "srgb") continue;
        const actual = read(
          exportKtx2({ width: 2, height: 2, channels, data, colorSpace }),
        );
        const reference = read(
          recording(`${channels} channel ${ArrayType.name} ${colorSpace} file`),
        );
        expect(actual.vkFormat).toBe(reference.vkFormat);
        expect(actual.layout).toEqual(reference.layout);
        expect(actual.dataFormatDescriptor).toEqual(
          reference.dataFormatDescriptor,
        );
        expect(actual.levels).toEqual(reference.levels);
      }
    }
  }
});

it("rejects component types and color spaces that cannot be represented by the writer", () => {
  const input = { width: 1, height: 1, channels: 1, data: new Uint8Array(1) };
  for (const data of [
    new Int8Array(1),
    new Uint32Array(1),
    new Float64Array(1),
    [1],
  ])
    expect(() => exportKtx2({ ...input, data })).toThrow(/texels/);
  expect(() => exportKtx2({ ...input, colorSpace: "display-p3" })).toThrow(
    /color space/,
  );
});

it("preserves typed texels created in another realm", () => {
  const file = exportKtx2({
    width: 1,
    height: 1,
    channels: 1,
    data: runInNewContext("Float32Array.of(3.5)"),
  });
  expect(read(file).vkFormat).toBe(100);
});
