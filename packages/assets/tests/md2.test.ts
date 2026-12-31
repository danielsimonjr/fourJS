import { expect, it } from "vitest";
import { createMd2Loader } from "../src/index.js";
function fixture() {
  const file = new ArrayBuffer(296),
    v = new DataView(file),
    b = new Uint8Array(file);
  [
    844121161, 8, 32, 32, 52, 1, 3, 4, 2, 0, 2, 68, 132, 148, 172, 276, 296,
  ].forEach((x, i) => v.setInt32(i * 4, x, true));
  b.set(new TextEncoder().encode("textures/skin.pcx"), 68);
  [0, 0, 32, 0, 0, 32, 16, 16].forEach((x, i) =>
    v.setInt16(132 + 2 * i, x, true),
  );
  [0, 1, 2, 0, 1, 2, 0, 2, 1, 3, 2, 1].forEach((x, i) =>
    v.setUint16(148 + 2 * i, x, true),
  );
  for (let frame = 0; frame < 2; frame++) {
    const at = 172 + frame * 52;
    [1, 2, 3, frame * 4, 0, 0].forEach((x, i) =>
      v.setFloat32(at + 4 * i, x, true),
    );
    b.set(new TextEncoder().encode("jump0" + frame), at + 24);
    b.set([0, 0, 0, 0, 2, 0, 0, 1, 0, 3, 4, 2], at + 40);
  }
  return file;
}
const load = (f: ArrayBuffer, opts = {}) =>
  createMd2Loader(opts).load(new Response(f), "jump.md2");
it("splits UV seams, keeps named frames and interpolates normals and Y-up positions", async () => {
  const m = await load(fixture());
  expect(m.frameNames).toEqual(["jump00", "jump01"]);
  expect(m.skins).toEqual(["textures/skin.pcx"]);
  expect(Array.from(m.indices)).toEqual([0, 1, 2, 3, 2, 1]);
  expect(Array.from(m.uvs)).toEqual([0, 1, 1, 1, 0, 0, 0.5, 0.5]);
  expect(Array.from(m.positions.slice(6, 9))).toEqual([0, 12, 6]);
  const p = m.positions.slice(),
    n = m.normals.slice();
  m.sample(0, 1, 0.25, p, n);
  expect(p[0]).toBe(1);
  expect(p[9]).toBe(1);
  expect(Math.hypot(...n.slice(0, 3))).toBeCloseTo(1);
  for (const args of [
    [-1, 0, 1],
    [0, 2, 0.5],
    [0, 0, NaN],
    [0.5, 0, 0],
  ] as const)
    expect(() => m.sample(args[0], args[1], args[2], p, n)).toThrow();
  expect(() => m.sample(0, 0, 0, new Float32Array(3), n)).toThrow();
  const joined = new Float32Array(p.length * 2);
  expect(() =>
    m.sample(
      0,
      1,
      0.5,
      joined.subarray(0, p.length),
      joined.subarray(1, 1 + p.length),
    ),
  ).toThrow();
  m.sample(0, 1, 0.5, joined.subarray(0, p.length), joined.subarray(p.length));
  expect(joined[0]).toBe(2);
});
it("validates all sections and packed samples before exposing any frame", async () => {
  for (const [offset, value] of [
    [0, 0],
    [4, 9],
    [64, 60],
    [20, -1],
    [16, 40],
    [44, 65],
    [52, 132],
    [56, 250],
  ]) {
    const f = fixture();
    new DataView(f).setInt32(offset, value, true);
    await expect(load(f)).rejects.toThrow();
  }
  for (const [offset, value] of [
    [148, 4],
    [154, 4],
    [215, 255],
    [267, 255],
  ]) {
    const f = fixture();
    new Uint8Array(f)[offset] = value;
    await expect(load(f)).rejects.toThrow();
  }
  for (const value of [Infinity, 3.4e38]) {
    const f = fixture();
    new DataView(f).setFloat32(172, value, true);
    await expect(load(f)).rejects.toThrow();
  }
  await expect(load(fixture(), { maximumBytes: 16 })).rejects.toThrow();
  for (const maximumDecodedBytes of [20, 290])
    await expect(load(fixture(), { maximumDecodedBytes })).rejects.toThrow();
});

it("enforces the same size limits in memory and through a response", () => {
  const file = fixture();
  expect(createMd2Loader().parse(file).frameNames).toEqual([
    "jump00",
    "jump01",
  ]);
  expect(() =>
    createMd2Loader({ maximumBytes: file.byteLength - 1 }).parse(file),
  ).toThrow(/length/);
});

it("samples from owned validated frames after mutation and transfer of the original buffer", () => {
  const file = fixture(),
    asset = createMd2Loader().parse(file);
  new Uint8Array(file)[172 + 40 + 3] = 255;
  const points = asset.positions.slice(),
    normals = asset.normals.slice();
  asset.sample(0, 0, 0, points, normals);
  expect(normals).toEqual(asset.normals);
  structuredClone(file, { transfer: [file] });
  asset.sample(0, 1, 0.5, points, normals);
  expect(points[0]).toBe(2);
});
