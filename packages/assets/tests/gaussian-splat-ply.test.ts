import { describe, expect, it } from "vitest";
import { createGaussianSplatPlyLoader } from "../src/gaussian-splat-ply.js";

const names = [
  "x",
  "y",
  "z",
  "scale_0",
  "scale_1",
  "scale_2",
  "rot_0",
  "rot_1",
  "rot_2",
  "rot_3",
  "opacity",
  "f_dc_0",
  "f_dc_1",
  "f_dc_2",
];
const values = [
  1,
  -2,
  3,
  Math.log(2),
  Math.log(3),
  Math.log(5),
  1,
  2,
  3,
  -4,
  Math.log(3),
  -2,
  0,
  1,
];
function fixture(rest: number, format = "ascii") {
  // Reverse property declaration order to exercise lookup by name.
  const properties = [
    ...names,
    ...Array.from({ length: rest }, (_, i) => "f_rest_" + i),
  ].reverse();
  const row = [
    ...values,
    ...Array.from({ length: rest }, (_, i) => (i - 22) / 32),
  ].reverse();
  const header = [
    "ply",
    "format " + format + " 1.0",
    "element metadata 1",
    "property list uchar uchar tags",
    "element vertex 2",
    ...properties.map((k) => "property float " + k),
    "end_header",
    "",
  ].join("\n");
  if (format === "ascii")
    return new TextEncoder().encode(
      header + "2 7 8\n" + row.join(" ") + "\n" + row.join(" ") + "\n",
    );
  const head = new TextEncoder().encode(header);
  const bytes = new Uint8Array(head.length + 3 + 8 * row.length);
  bytes.set(head);
  bytes.set([2, 7, 8], head.length);
  const view = new DataView(bytes.buffer);
  [...row, ...row].forEach((v, i) =>
    view.setFloat32(
      head.length + 3 + i * 4,
      v,
      format === "binary_little_endian",
    ),
  );
  return bytes;
}
const load = (payload: Uint8Array<ArrayBuffer> | string) =>
  createGaussianSplatPlyLoader().load(new Response(payload), "cloud.ply");
describe("standard Gaussian PLY", () => {
  for (const format of ["ascii", "binary_little_endian", "binary_big_endian"])
    it(
      "matches r187 GaussianSplatPLYLoader covariance, colors and SH bands in " +
        format,
      async () => {
        const cloud = await load(fixture(45, format));
        expect([...cloud.positions]).toEqual([1, -2, 3, 1, -2, 3]);
        expect([...cloud.colors]).toEqual([0, 128, 199, 191, 0, 128, 199, 191]);
        // Golden values generated independently with three@0.187.0, including off-diagonals.
        const covariance = [
          8.555556297302246,
          5.42222261428833,
          -413605 / 131072,
          22.84889030456543,
          -1.5022222995758057,
          6.595555782318115,
        ];
        expect([...cloud.covariances]).toEqual([...covariance, ...covariance]);
        expect(cloud.sphericalHarmonicsDegree).toBe(3);
        const bandBytes = [
          40, 100, 160, 44, 104, 164, 48, 108, 168, 52, 112, 172, 56, 116, 176,
          60, 120, 180, 64, 124, 184, 68, 128, 188, 72, 132, 192, 76, 136, 196,
          80, 140, 200, 84, 144, 204, 88, 148, 208, 92, 152, 212, 96, 156, 216,
        ];
        for (const start of [0, 48]) {
          expect([...cloud.sphericalHarmonics.slice(start, start + 3)]).toEqual(
            [-2, 0, 1],
          );
          expect(
            [...cloud.sphericalHarmonics.slice(start + 3, start + 48)].map(
              (v) => 128 + 128 * v,
            ),
          ).toEqual(bandBytes);
        }
      },
    );
  it("ignores normals, unused lists and scalar metadata and accepts an empty vertex stream", async () => {
    const src = new TextDecoder().decode(fixture(0));
    const [header, body] = src.split("end_header\n");
    const extended = header.replace(
      "element vertex 2",
      "property float ignored\nelement vertex 2\nproperty float nx\nproperty list uchar float custom",
    );
    const [metadata, ...rows] = body.trim().split("\n");
    const cloud = await load(
      extended +
        "end_header\n" +
        metadata +
        " 1\n" +
        rows.map((row) => "0 1 2 " + row).join("\n"),
    );
    expect([...cloud.positions]).toEqual([1, -2, 3, 1, -2, 3]);
    const empty = await load(
      header.replace("element vertex 2", "element vertex 0") +
        "end_header\n" +
        metadata,
    );
    expect(empty.sphericalHarmonics).toHaveLength(0);
  });
  it("recognizes each lower SH degree", async () => {
    for (const [degree, count] of [0, 9, 24].entries()) {
      const cloud = await load(fixture(count));
      expect(cloud.sphericalHarmonicsDegree).toBe(degree);
      expect(cloud.sphericalHarmonics).toHaveLength(2 * (count + 3));
    }
  });
  it("rejects incomplete and malformed schemas, invalid decoded shape and oversized payloads", async () => {
    const text = new TextDecoder().decode(fixture(9));
    for (const [a, b] of [
      ["element vertex", "element sample"],
      ["f_rest_0", "unused"],
      ["f_rest_8", "f_rest_9"],
      ["property float x", "property list uchar float x"],
      ["2 7 8", "230 7 8"],
      ["property list uchar uchar tags", "property list char uchar tags"],
      ["property float x\n", "property float other\n"],
    ]) {
      const payload = text.replace(a, b);
      await expect(
        load(
          a.includes("list uchar uchar")
            ? payload.replace("2 7 8", "-1 7 8")
            : payload,
        ),
      ).rejects.toThrow();
    }
    await expect(
      load(text.replace(String(Math.log(5)), "999")),
    ).rejects.toThrow();
    for (const options of [{ maximumBytes: 1 }, { maximumDecodedBytes: 1 }]) {
      await expect(
        createGaussianSplatPlyLoader(options).load(new Response(text), "cloud"),
      ).rejects.toThrow();
    }
  });
});
