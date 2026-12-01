import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createPcdLoader, type PcdLoaderOptions } from "../src/index.js";

const load = (body: string | ArrayBuffer, options?: PcdLoaderOptions) =>
  createPcdLoader(options).load(new Response(body), "scan.pcd");
const xyz = "FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\n";
const doc = (schema: string, format: string, points = 2) =>
  schema + "WIDTH " + points + "\nHEIGHT 1\nDATA " + format + "\n";
const ascii = doc(xyz, "ascii") + "-2 1 .5\n0 1 2\n";
const buffer = (bytes: Buffer) => Uint8Array.from(bytes).buffer;

it("matches every point and linear color in the r187 simple.pcd reference", async () => {
  const cloud = await load(
    buffer(readFileSync(new URL("./fixtures/pcd/simple.pcd", import.meta.url))),
  );
  const digest = createHash("sha256");
  for (const [index, stream] of [cloud.positions, cloud.colors!].entries()) {
    const bytes = Buffer.alloc(cloud.width * 3 * 4);
    for (let j = 0; j < cloud.width * 3; j++)
      bytes.writeFloatLE(
        stream[index === 1 ? Math.floor(j / 3) * 4 + (j % 3) : j],
        j * 4,
      );
    digest.update(bytes);
  }
  expect(digest.digest("hex")).toBe(
    "21a6f45f87f4a29c1585489b7c82ab85afea942ed600b71496b19205f5f51e23",
  );
});

const schema =
  "FIELDS x custom y z normal_x normal_y normal_z rgba intensity label\nSIZE 8 1 2 1 1 2 4 4 8 4\nTYPE F U I I I I F U F U\nCOUNT 1 3 1 1 1 1 1 1 1 1\n";
const columns = [
  [-2.5, 3.25],
  [8, 9, 10, 11, 12, 13],
  [-42, 17],
  [-3, 1],
  [1, 0],
  [0, -1],
  [0, 0],
  [0x800080ff, 0xffee3300],
  [10.125, 0.25],
  [4294967295, 7],
];
const fields = [
  [8, 1],
  [1, 3],
  [2, 1],
  [1, 1],
  [1, 1],
  [2, 1],
  [4, 1],
  [4, 1],
  [8, 1],
  [4, 1],
];

function packets(raw: Buffer) {
  const blocks = [];
  for (let i = 0; i < raw.length; i += 32) {
    const block = raw.subarray(i, i + 32);
    blocks.push(Buffer.from([block.length - 1]), block);
  }
  return Buffer.concat(blocks);
}
function packed(body: Buffer, rawLength: number) {
  const sizes = Buffer.alloc(8);
  sizes.writeUInt32LE(body.length);
  sizes.writeUInt32LE(rawLength, 4);
  return Buffer.concat([sizes, body]);
}
function binary(compressed: boolean, littleEndian = true) {
  const rows: Buffer[][] = [[], []];
  const byField = columns.map((column, j) => {
    const [size, n] = fields[j],
      buf = Buffer.alloc(2 * size * n);
    column.forEach((v, i) => {
      const at = i * size;
      if (j === 0 || j === 8) buf.writeDoubleLE(v, at);
      else if (j === 1) buf.writeUInt8(v, at);
      else if (j === 2 || j === 5) buf.writeInt16LE(v, at);
      else if (j === 3 || j === 4) buf.writeInt8(v, at);
      else if (j === 6) buf.writeFloatLE(v, at);
      else buf.writeUInt32LE(v, at);
      if (!littleEndian) buf.subarray(at, at + size).reverse();
    });
    for (let i = 0; i < 2; i++)
      rows[i].push(buf.subarray(i * size * n, (i + 1) * size * n));
    return buf;
  });
  const raw = Buffer.concat(compressed ? byField : rows.flat());
  const data = compressed ? packed(packets(raw), raw.length) : raw;
  return buffer(
    Buffer.concat([
      Buffer.from(doc(schema, compressed ? "binary_compressed" : "binary")),
      data,
      Buffer.alloc(5),
    ]),
  );
}

it.each([false, true])(
  "reads big-endian binary fields (compressed=%s)",
  async (compressed) => {
    const expected = await load(binary(compressed));
    expect(
      await load(binary(compressed, false), { littleEndian: false }),
    ).toEqual(expected);
  },
);

it.each(["ascii", "binary", "binary_compressed"])(
  "reads typed coordinates, unknown multi-component fields, normals, intensity, linearized RGBA and unsigned labels in %s",
  async (format) => {
    const text =
      doc(schema, "ascii") +
      "-2.5 8 9 10 -42 -3 1 0 0 2147516671 10.125 4294967295 # first\n\n3.25 11 12 13 17 1 0 -1 0 4293800704 .25 7";
    const cloud = await load(
      format === "ascii" ? text : binary(format === "binary_compressed"),
    );
    expect(cloud.mode).toBe("points");
    expect([cloud.width, cloud.height]).toEqual([2, 1]);
    expect([...cloud.positions]).toEqual([-2.5, -42, -3, 3.25, 17, 1]);
    expect([...cloud.normals!]).toEqual([1, 0, 0, 0, -1, 0]);
    expect([...cloud.intensity!]).toEqual([10.125, 0.25]);
    expect(cloud.labels).toEqual(new Uint32Array([4294967295, 7]));
    expect(cloud.colors![1]).toBeCloseTo(0.21586);
    expect(cloud.colors![2]).toBe(1);
    expect(cloud.colors![3]).toBeCloseTo(128 / 255);
    expect(cloud.colors![7]).toBe(1);
  },
);

it("reads valid overlapping and extended LZF references and enforces the aggregate decoded budget", async () => {
  const hdr = Buffer.from(doc(xyz, "binary_compressed", 4));
  const compressed = buffer(
    Buffer.concat([hdr, packed(Buffer.from([0, 0, 224, 38, 0]), 48)]),
  );
  expect(
    (await load(compressed, { maximumDecodedBytes: 96 })).positions,
  ).toEqual(new Float32Array(12));
  await expect(load(compressed, { maximumDecodedBytes: 95 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
  await expect(load(ascii, { maximumBytes: 4 })).rejects.toThrow(
    /maximumBytes/,
  );
});
it("retains organized dimensions, accepts absent WIDTH and preserves signed 64-bit input labels in signed native storage", async () => {
  const text =
    "FIELDS x y z label\nSIZE 4 4 4 8\nTYPE F F F I\nPOINTS 2\nDATA ascii\n1 2 3 -2\n4 5 6 -7";
  const first = await load(text);
  expect(first.labels).toEqual(new Int32Array([-2, -7]));
  const organized = await load(
    text.replace("POINTS 2", "POINTS 2\nWIDTH 1\nHEIGHT 2"),
  );
  expect([organized.width, organized.height]).toEqual([1, 2]);
  const b = Buffer.alloc(20);
  b.writeBigInt64LE(-4n, 12);
  const result = await load(
    buffer(
      Buffer.concat([
        Buffer.from(
          text
            .slice(0, text.indexOf("POINTS"))
            .concat("POINTS 1\nDATA binary\n"),
        ),
        b,
      ]),
    ),
  );
  expect(result.labels![0]).toBe(-4);
});
it.each([
  ascii.replace("TYPE F F F", "TYPE F F"),
  ascii.replace("TYPE F F F", "TYPE ? F F"),
  ascii.replace("4 4 4", "3 4 4"),
  ascii.replace("x y z", "x y y"),
  ascii.replace("x y z", "x q z"),
  ascii.replace("DATA ascii", "DATA unknown"),
  ascii.replace("DATA ascii", "WIDTH 2\nDATA ascii"),
  ascii.replace("WIDTH 2", "POINTS 3\nWIDTH 2"),
  ascii.replace("HEIGHT 1", "HEIGHT 0"),
  ascii.replace("WIDTH 2", "WIDTH 1.5"),
  ascii.replace("DATA ascii", "COUNT 2 1 1\nDATA ascii"),
  ascii.replace("DATA ascii", "COUNT 0 1 1\nDATA ascii"),
  ascii.replace("DATA ascii", "COUNT 1 1\nDATA ascii"),
  ascii.replace("-2 1 .5", "-2 .5"),
  ascii.replace("-2 1 .5", "-2 1 .5 42"),
  ascii.replace("-2", "inf"),
  ascii.replace("-2", "1e99"),
  ascii + "4 2 1",
  doc(xyz.replace("x y z", "x y normal_x"), "ascii"),
  doc(
    xyz
      .replace("x y z", "x y z normal_x")
      .replace("4 4 4", "4 4 4 4")
      .replace("F F F", "F F F F"),
    "ascii",
  ),
  doc(
    xyz
      .replace("x y z", "x y z rgb")
      .replace("4 4 4", "4 4 4 8")
      .replace("F F F", "F F F F"),
    "ascii",
  ),
  doc(
    xyz
      .replace("x y z", "x y z label")
      .replace("4 4 4", "4 4 4 4")
      .replace("F F F", "F F F F"),
    "ascii",
  ),
  ascii.replace("TYPE F F F", "TYPE I F F").replace("-2", "2147483648"),
  "#".repeat(9000) + "\n",
  doc(xyz, "binary_compressed", 1000000000),
  doc(xyz, "binary"),
  doc(xyz, "binary_compressed"),
])("rejects invalid PCD field layout or incomplete data %#", async (text) => {
  await expect(load(text)).rejects.toThrow();
});
it.each([
  [31],
  [0],
  [32],
  [32, 0],
  [224],
  [224, 0],
  [255, 255, 255],
  [0, 0],
  [0, 10, 224, 255, 0],
])("rejects invalid LZF packet %#", async (...input) => {
  const data = Buffer.from(input);
  await expect(
    load(
      buffer(
        Buffer.concat([
          Buffer.from(doc(xyz, "binary_compressed", 1)),
          packed(data, 12),
        ]),
      ),
    ),
  ).rejects.toThrow();
});
it("rejects inconsistent compressed sizes and nonzero trailing binary content", async () => {
  const hdr = Buffer.from(doc(xyz, "binary_compressed", 1));
  await expect(
    load(buffer(Buffer.concat([hdr, packed(Buffer.alloc(0), 8)]))),
  ).rejects.toThrow(/size/);
  await expect(
    load(
      buffer(
        Buffer.concat([
          Buffer.from(doc(xyz, "binary", 1)),
          Buffer.alloc(12),
          Buffer.from([9]),
        ]),
      ),
    ),
  ).rejects.toThrow(/padding/);
});
