import { expect, it } from "vitest";
import { createSplatLoader } from "../src/gaussian-splat.js";
function record(rotation: number[]) {
  const b = new Uint8Array(32),
    v = new DataView(b.buffer);
  [1, -3, 2, 2, 3, 4].forEach((f, i) => v.setFloat32(i * 4, f, true));
  b.set([10, 20, 30, 40, ...rotation], 24);
  return b;
}
it("rotates anisotropic scales and preserves center, opacity and the zero quaternion fallback", async () => {
  for (const [rotation, diagonal] of [
    [
      [192, 128, 128, 192],
      [9, 4, 16],
    ],
    [
      [128, 128, 128, 128],
      [4, 9, 16],
    ],
  ]) {
    const a = await createSplatLoader().load(
      new Response(record(rotation)),
      "a.splat",
    );
    expect([...a.positions]).toEqual([1, -3, 2]);
    expect([...a.colors]).toEqual([10, 20, 30, 40]);
    expect([a.covariances[0], a.covariances[3], a.covariances[5]]).toEqual(
      diagonal,
    );
    expect(Math.abs(a.covariances[1])).toBeLessThan(1e-6);
  }
});
it("bounds both raw and decoded buffers and rejects nonfinite records", async () => {
  const b = record([128, 128, 128, 128]);
  for (const options of [{ maximumBytes: 31 }, { maximumDecodedBytes: 39 }])
    await expect(
      createSplatLoader(options).load(new Response(b), "a"),
    ).rejects.toThrow();
  await expect(
    createSplatLoader().load(new Response(b.slice(1)), "a"),
  ).rejects.toThrow();
  new DataView(b.buffer).setFloat32(12, NaN, true);
  await expect(
    createSplatLoader().load(new Response(b), "a"),
  ).rejects.toThrow();
});
