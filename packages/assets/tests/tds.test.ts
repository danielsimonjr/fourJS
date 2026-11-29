import { expect, it } from "vitest";
import { createTdsLoader } from "../src/index.js";
const word = (n: number) => [n & 255, (n >>> 8) & 255];
const dword = (n: number) => [...word(n), ...word(n >>> 16)];
function f(value: number) {
  const b = new DataView(new ArrayBuffer(4));
  b.setFloat32(0, value, true);
  return [...new Uint8Array(b.buffer)];
}
const str = (s: string) => [...Array.from(s, (c) => c.charCodeAt(0)), 0];
const chunk = (id: number, ...items: number[][]) => {
  const data = items.flat();
  return [...word(id), ...dword(data.length + 6), ...data];
};
const part = (...data: number[][]) =>
  chunk(0x4000, str("object"), chunk(0x4100, ...data));
const file = (...parts: number[][]) => chunk(0x4d4d, chunk(0x3d3d, ...parts));
const points = chunk(0x4110, word(3), [0, 0, 0, 1, 0, 0, 0, 1, 0].flatMap(f));
const face = [...word(0), ...word(1), ...word(2), ...word(7)];
const read = (bytes: number[], options = {}) =>
  createTdsLoader(options).load(
    new Response(new Uint8Array(bytes)),
    "model.3ds",
  );
it("reads indexed geometry and per-face materials independent of chunk order", async () => {
  const faces = chunk(
    0x4120,
    word(3),
    face,
    face,
    face,
    chunk(0x4130, str("red"), word(2), word(1), word(2)),
    chunk(0x4150, dword(0), dword(7), dword(0x80000000)),
  );
  const uv = chunk(0x4140, word(3), [0, 0, 1, 0, 0, 1].flatMap(f));
  const frame = [1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 2, 1];
  const asset = await read(
    file(
      chunk(0x100, f(2)),
      part(faces, chunk(0x4160, frame.flatMap(f)), uv, points),
    ),
  );
  const m = asset.meshes[0];
  expect(asset.masterScale).toBe(2);
  expect(m.positions).toEqual(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]));
  expect(m.uvs).toEqual(new Float32Array([0, 0, 1, 0, 0, 1]));
  expect(m.groups).toEqual([
    { start: 0, count: 3, material: "" },
    { start: 3, count: 6, material: "red" },
  ]);
  expect(m.smoothingGroups).toEqual(new Uint32Array([0, 7, 0x80000000]));
  expect(Array.from(m.localFrame!)).toEqual(frame);
});
it("loads material layers, linear colors and texture coordinate transforms", async () => {
  const tex = [
    chunk(0xa300, str("map.png")),
    chunk(0xa354, f(2)),
    chunk(0xa356, f(3)),
    chunk(0xa358, f(-1)),
    chunk(0xa35a, f(1)),
  ];
  const m = (
    await read(
      file(
        chunk(
          0xafff,
          chunk(0xa000, str("red")),
          chunk(0xa010, chunk(0x11, [255, 0, 0])),
          chunk(0xa020, chunk(0x12, [0, 255, 0])),
          chunk(0xa030, chunk(0x13, [0.25, 0.5, 1].flatMap(f))),
          chunk(0xa040, chunk(0x30, word(60))),
          chunk(0xa050, chunk(0x31, f(0.25))),
          chunk(0xa081),
          chunk(0xa083),
          chunk(0xa085),
          chunk(0xa087, f(2)),
          ...[0xa200, 0xa210, 0xa204, 0xa230].map((id) => chunk(id, ...tex)),
        ),
      ),
    )
  ).materials[0];
  expect(m).toMatchObject({
    name: "red",
    ambient: [1, 0, 0],
    diffuse: [0, 1, 0],
    specular: [0.25, 0.5, 1],
    opacity: 0.75,
    shininess: 60,
    doubleSided: true,
    additive: true,
    wireframe: true,
    wireWidth: 2,
  });
  for (const map of Object.values(m.maps))
    expect(map).toEqual({ name: "map.png", offset: [-1, 1], scale: [2, 3] });
});
it("rejects corrupt lengths, invalid references and excessive allocations", async () => {
  for (const bytes of [
    [],
    [0, 0, 0, 0, 0, 0],
    chunk(1),
    file(part(points, points)),
    file(part(chunk(0x4140, word(1), f(0), f(0)))),
    file(part(chunk(0x4120, word(1), face))),
    file(
      part(
        chunk(0x4120, word(1), face, chunk(0x4130, str("x"), word(1), word(1))),
      ),
    ),
    file(part(chunk(0x4110, word(1), f(NaN), f(0), f(0)))),
    file(part(chunk(0x4110, word(3)))),
  ])
    await expect(read(bytes)).rejects.toThrow();
  await expect(
    read(file(part(points)), { maximumDecodedBytes: 8 }),
  ).rejects.toThrow();
  await expect(read(file(), { maximumBytes: 8 })).rejects.toThrow();
});
