import { readFileSync } from "node:fs";
import { PCDLoader } from "three/addons/loaders/PCDLoader.js";
import { VTKLoader } from "three/addons/loaders/VTKLoader.js";
import { it, expect } from "vitest";
import { createPcdLoader, createVtkLoader } from "../src/index.js";

function padded(bytes) {
  const raw = new Uint8Array(bytes.length + 6).fill(255);
  raw.set(bytes, 3);
  return raw.subarray(3, raw.length - 3);
}

it("matches all upstream sample PCD coordinates and colors from an offset view", () => {
  const input = padded(
    readFileSync(new URL("./fixtures/pcd/simple.pcd", import.meta.url)),
  );
  const mesh = new PCDLoader().parse(input.slice().buffer).geometry;
  const asset = createPcdLoader().parse(input);
  expect(asset.positions).toEqual(mesh.getAttribute("position").array);
  expect(asset.colors.filter((_, i) => i % 4 !== 3)).toEqual(
    mesh.getAttribute("color").array,
  );
  expect(() =>
    createPcdLoader({ maximumBytes: input.length - 1 }).parse(input),
  ).toThrow();
});
it("matches r187 ASCII VTK triangulation and enforces file and geometry budgets", async () => {
  const input = padded(
    new TextEncoder().encode(
      "# vtk DataFile Version 3.0\nquad\nASCII\nDATASET POLYDATA\nPOINTS 4 float\n0 0 0  1 0 0  1 1 0  0 1 0\nPOLYGONS 1 5\n4 0 1 2 3\n".padEnd(
        260,
        " ",
      ),
    ),
  );
  const mesh = new VTKLoader().parse(input.slice().buffer);
  const actual = await createVtkLoader().parse(input);
  expect(actual.positions).toEqual(mesh.getAttribute("position").array);
  expect([...actual.indices]).toEqual([...mesh.getIndex().array]);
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
