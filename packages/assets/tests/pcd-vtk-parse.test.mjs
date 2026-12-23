import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { createPcdLoader, createVtkLoader } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function padded(bytes) {
  const raw = new Uint8Array(bytes.length + 6).fill(255);
  raw.set(bytes, 3);
  return raw.subarray(3, raw.length - 3);
}

it("matches all upstream sample PCD coordinates and colors from an offset view", () => {
  const r187 = recording.inOrder("all upstream sample PCD coordinates");

  const input = padded(
    readFileSync(new URL("./fixtures/pcd/simple.pcd", import.meta.url)),
  );
  const asset = createPcdLoader().parse(input);
  expect(asset.positions).toEqual(r187("positions"));
  expect(asset.colors.filter((_, i) => i % 4 !== 3)).toEqual(r187("colors"));
  expect(() =>
    createPcdLoader({ maximumBytes: input.length - 1 }).parse(input),
  ).toThrow();
});
it("matches r187 ASCII VTK triangulation and enforces file and geometry budgets", async () => {
  const r187 = recording.inOrder("ASCII VTK triangulation and enforces file");

  const input = padded(
    new TextEncoder().encode(
      "# vtk DataFile Version 3.0\nquad\nASCII\nDATASET POLYDATA\nPOINTS 4 float\n0 0 0  1 0 0  1 1 0  0 1 0\nPOLYGONS 1 5\n4 0 1 2 3\n".padEnd(
        260,
        " ",
      ),
    ),
  );
  const actual = await createVtkLoader().parse(input);
  expect(actual.positions).toEqual(r187("positions"));
  expect([...actual.indices]).toEqual(r187("indices"));
  await expect(
    createVtkLoader({ maximumBytes: input.length - 1 }).parse(input),
  ).rejects.toThrow();
  await expect(
    createVtkLoader({ maximumDecodedBytes: 8 }).parse(input),
  ).rejects.toThrow();
});
it("decodes only the selected XML bytes of a VTP view", async () => {
  const input = padded(
    readFileSync(new URL("./fixtures/vtk/cube_binary.vtp", import.meta.url)),
  );
  let seen;
  const result = await createVtkLoader({
    decodeText(buffer) {
      seen = buffer.byteLength;
      return new TextDecoder().decode(buffer);
    },
  }).parse(Buffer.from(input.buffer, input.byteOffset, input.byteLength));
  expect(seen).toBe(input.length);
  expect(result.positions.length).toBe(72);
});
