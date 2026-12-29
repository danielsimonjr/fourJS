import { expect, it } from "vitest";
import { meshoptDecoder } from "../../examples/editor/meshopt-decoder.js";
import { recordedPage } from "../../tools/reference/recorded-page.mjs";
import recording from "../fixtures/gltf/meshopt/recorded/codec.json" with { type: "json" };

interface View {
  count: number;
  stride: number;
  mode: string;
  filter: string;
  encoded: Uint8Array;
  decoded: Uint8Array;
}

const views = recordedPage(recording)<View[]>("views");

it("decodes every recorded glTF meshopt view, including both stream versions and all filters", () => {
  for (const { count, stride, mode, filter, encoded, decoded } of views) {
    const output = new Uint8Array(count * stride);
    const input = encoded.slice();
    meshoptDecoder.decodeGltfBuffer(output, count, stride, input, mode, filter);
    expect(output, mode + " / " + filter + " / " + stride).toEqual(decoded);
    expect(input).toEqual(encoded);
  }
});

it("refuses truncated or mislabeled compressed views", () => {
  for (const { count, stride, mode, filter, encoded } of views) {
    const output = new Uint8Array(count * stride);
    const read = (input: Uint8Array) =>
      meshoptDecoder.decodeGltfBuffer(
        output,
        count,
        stride,
        input,
        mode,
        filter,
      );
    expect(() => read(encoded.subarray(0, 2))).toThrow();
    const unknown = encoded.slice();
    unknown[0] = 0xff;
    expect(() => read(unknown)).toThrow();
  }
});

it("requires the reserved output size, a valid index mode, and a supported filter", () => {
  const { stride, mode, count, encoded, decoded } = views[0];
  const bytes = decoded.slice();
  const decode = meshoptDecoder.decodeGltfBuffer.bind(meshoptDecoder);
  expect(() => decode(bytes, count + 1, stride, encoded, mode)).toThrow();
  expect(() => decode(bytes, count, stride, encoded, "STRIP")).toThrow();
  expect(() => decode(bytes, 4, 6, encoded, mode)).toThrow();
  expect(() =>
    decode(bytes, count, stride, encoded, mode, "UNKNOWN"),
  ).toThrow();
  expect(() =>
    decode(bytes, 6, 4, encoded, "INDICES", "EXPONENTIAL"),
  ).toThrow();
});
