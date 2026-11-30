import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createKsplatLoader } from "../src/ksplat.js";
const fixture = (name: string) =>
  readFileSync(new URL("./fixtures/ksplat/" + name, import.meta.url));
const source = (level: number) =>
  new Uint8Array(fixture("level-" + level + ".ksplat"));
const load = (b: Uint8Array<ArrayBuffer>) =>
  createKsplatLoader().load(new Response(b), "cloud.ksplat");

it.each([0, 1, 2])(
  "reproduces r187 attributes from GaussianSplats3D compression level %i",
  async (level) => {
    const a = await load(source(level));
    const reference = JSON.parse(
      fixture("level-" + level + ".json").toString(),
    );
    expect(Array.from(a.positions, (value) => value + 0)).toEqual(
      reference.position,
    );
    expect([...a.covariances]).toEqual(reference.covariance);
    expect([...a.colors]).toEqual(reference.color);
    expect(a.harmonicDegree).toBe(2);
    for (let i = 0; i < 5; i++) {
      expect([...a.harmonics.subarray(i * 24, i * 24 + 24)]).toEqual([
        ...reference.sphericalHarmonics1[i],
        ...reference.sphericalHarmonics2[i],
      ]);
    }
  },
);

it("honors reserved records in mixed-degree sections and transposes all three bands", async () => {
  const start = 4096 + 3 * 1024,
    b = new Uint8Array(start + 88 + 44 + 45 * 4),
    v = new DataView(b.buffer);
  const u32 = (at: number, x: number) => v.setUint32(at, x, true),
    f32 = (at: number, x: number) => v.setFloat32(at, x, true);
  b[1] = 1;
  u32(4, 3);
  u32(8, 2);
  u32(12, 3);
  u32(16, 2);
  u32(4096, 1);
  u32(4100, 2);
  u32(5120, 1);
  u32(5124, 1);
  v.setUint16(5160, 3, true);
  f32(start, 42);
  f32(start + 44, 777);
  f32(start + 88, 13);
  for (let i = 0; i < 45; i++) f32(start + 88 + 44 + i * 4, (i - 20) / 64);
  const a = await load(b);
  expect([...a.positions]).toEqual([42, 0, 0, 13, 0, 0]);
  expect(a.harmonicDegree).toBe(3);
  expect([...a.harmonics.subarray(0, 45)]).toEqual(Array(45).fill(128));
  const pairs = [
    [0, 3],
    [9, 5],
    [24, 7],
  ];
  const expected = pairs.flatMap(([base, width]) =>
    Array.from(
      { length: width * 3 },
      (_, i) => 128 + 2 * (base + (i % 3) * width + Math.floor(i / 3) - 20),
    ),
  );
  expect([...a.harmonics.subarray(45)]).toEqual(expected);
});

it("validates layouts, count and byte limits before decoding", async () => {
  const bytes = source(1);
  for (const [at, value] of [
    [4, 100000],
    [8, 100000],
    [12, 1],
    [16, 4],
    [20, 3],
    [4096, 100],
    [4096 + 40, 4],
    [4096 + 8, 0],
    [4096 + 12, 0],
    [4096 + 20, 4],
    [4096 + 32, 1234],
    [6144, 0],
    [6144, 4],
  ]) {
    const b = bytes.slice();
    new DataView(b.buffer).setUint32(at, value, true);
    await expect(load(b)).rejects.toThrow(/KSPLAT/);
  }
  const old = bytes.slice();
  old[1] = 0;
  await expect(load(old)).rejects.toThrow();
  await expect(load(bytes.slice(0, 48))).rejects.toThrow();
  await expect(load(bytes.slice(0, -1))).rejects.toThrow();
  for (const options of [{ maximumBytes: 4096 }, { maximumDecodedBytes: 200 }])
    await expect(
      createKsplatLoader(options).load(new Response(bytes), "cloud"),
    ).rejects.toThrow();
});

it("rejects invalid coefficients, ellipsoids and bucket metrics", async () => {
  for (const [level, offset, value] of [
    [0, 36, NaN],
    [2, 40, -555],
    [1, 4096 + 16, -1],
    [1, 4096 + 16, Infinity],
    [0, 6144, NaN],
    [0, 6144 + 24, NaN],
    [0, 6144 + 12, 3e38],
    [0, 6144 + 44, Infinity],
  ]) {
    const b = source(level);
    new DataView(b.buffer).setFloat32(offset, value, true);
    await expect(load(b)).rejects.toThrow(/KSPLAT/);
  }
});
