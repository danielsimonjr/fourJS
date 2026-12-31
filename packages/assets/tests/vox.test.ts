import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createVoxLoader, type VoxLoaderOptions } from "../src/index.js";

const ints = (...values: number[]) => {
  const b = Buffer.alloc(4 * values.length);
  values.forEach((v, i) => b.writeInt32LE(v, 4 * i));
  return b;
};
const string = (s: string) => Buffer.concat([ints(s.length), Buffer.from(s)]);
const dict = (a: Record<string, string> = {}) =>
  Buffer.concat([
    ints(Object.keys(a).length),
    ...Object.entries(a).flatMap(([k, v]) => [string(k), string(v)]),
  ]);
const chunk = (type: string, data: Buffer, children = Buffer.alloc(0)) =>
  Buffer.concat([
    Buffer.from(type),
    ints(data.length, children.length),
    data,
    children,
  ]);
const file = (...chunks: Buffer[]) =>
  Buffer.concat([
    Buffer.from("VOX "),
    ints(150),
    chunk("MAIN", Buffer.alloc(0), Buffer.concat(chunks)),
  ]);
const size = chunk("SIZE", ints(2, 1, 1));
const vox = (...data: number[]) =>
  chunk("XYZI", Buffer.concat([ints(data.length / 4), Buffer.from(data)]));
const one = vox(0, 0, 0, 1),
  pair = vox(0, 0, 0, 1, 1, 0, 0, 1);
const shape = (id: number, model: number, props = {}) =>
  chunk("nSHP", Buffer.concat([ints(id), dict(), ints(1, model), dict(props)]));
const group = (id: number, ...children: number[]) =>
  chunk(
    "nGRP",
    Buffer.concat([ints(id), dict(), ints(children.length, ...children)]),
  );
const tr = (props: Record<string, string>) =>
  chunk(
    "nTRN",
    Buffer.concat([ints(0), dict(), ints(1, -1, -1, 1), dict(props)]),
  );
const load = (b: Buffer, opts?: VoxLoaderOptions) =>
  createVoxLoader(opts).load(new Response(Uint8Array.from(b).buffer), "f.vox");
const fixture = () =>
  readFileSync(new URL("./fixtures/vox/shared.vox", import.meta.url));

it("meshes adjacent cells into six outward-wound quads with no internal faces", async () => {
  const asset = await load(
    file(chunk("PACK", ints(1)), size, pair, chunk("NOTE", ints(0))),
  );
  const m = asset.models[0];
  expect(m.voxelCount).toBe(2);
  expect(m.indices).toHaveLength(36);
  expect(m.positions).toHaveLength(72);
  expect(m.transparent).toBe(false);
  expect([...asset.palette.slice(4, 8)]).toEqual([255, 255, 255, 255]);
  expect([...asset.palette.slice(-4)]).toEqual([17, 17, 17, 255]);
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = [m.indices[i], m.indices[i + 1], m.indices[i + 2]].map(
      (j) => m.positions.subarray(j * 3, j * 3 + 3),
    );
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const k = 3 * m.indices[i];
    expect(
      (ab[1] * ac[2] - ab[2] * ac[1]) * m.normals[k] +
        (ab[2] * ac[0] - ab[0] * ac[2]) * m.normals[k + 1] +
        (ab[0] * ac[1] - ab[1] * ac[0]) * m.normals[k + 2],
    ).toBeGreaterThan(0);
  }
  const diff = await load(file(size, vox(0, 0, 0, 1, 1, 0, 0, 2)));
  expect(diff.models[0].indices).toHaveLength(60);
});
it("honors global RGBA, shared shape references, hidden layers and selected frames", async () => {
  const asset = await load(fixture());
  const m = asset.models[0];
  expect(m.transparent).toBe(true);
  expect(m.colors[0]).toBeCloseTo(0.2158605);
  expect(m.colors[3]).toBeCloseTo(125 / 255);
  expect(asset.roots).toEqual([0]);
  expect(asset.nodes.find((n) => n.id === 4)?.hidden).toBe(true);
  expect(
    (await load(fixture(), { frame: 4 })).nodes
      .find((n) => n.id === 2)
      ?.matrix?.slice(12, 15),
  ).toEqual(new Float64Array([-5, 2, -0]));
  const selected = await load(
    file(
      size,
      one,
      chunk(
        "nSHP",
        Buffer.concat([
          ints(0),
          dict(),
          ints(2, 0),
          dict({ _f: "0" }),
          ints(0),
          dict({ _f: "9" }),
        ]),
      ),
    ),
  );
  expect(selected.nodes[0].models).toEqual([0]);
});
it("bounds chunks, storage and metadata and rejects inconsistent models and invalid scene topology", async () => {
  const valid = file(size, one);
  await expect(load(valid, { maximumBytes: 4 })).rejects.toThrow();
  await expect(load(valid, { maximumDecodedBytes: 1050 })).rejects.toThrow();
  expect(() => createVoxLoader({ frame: -1 })).toThrow();
  for (const b of [
    Buffer.alloc(4),
    file(),
    file(size),
    file(one),
    file(size, size),
    file(chunk("SIZE", ints(0, 1, 1)), one),
    file(chunk("SIZE", ints(300, 1, 1)), one),
    file(chunk("PACK", ints(2)), size, one),
    file(chunk("PACK", ints(1)), chunk("PACK", ints(1)), size, one),
    file(size, vox(4, 0, 0, 1)),
    file(size, vox(0, 0, 0, 0)),
    file(size, vox(0, 0, 0, 1, 0, 0, 0, 1)),
    file(size, chunk("XYZI", ints(1))),
    file(size, one, group(0, 1)),
    file(size, one, group(0, 1, 1), shape(1, 0)),
    file(size, one, group(0, 1), group(1, 0)),
    file(size, one, group(0), group(0)),
    file(size, one, shape(0, 1)),
    file(size, one, shape(0, 1, { _f: "10" })),
    file(size, one, shape(0, 0, { _f: "-1" })),
    file(size, one, tr({ _r: "3" }), shape(1, 0)),
    file(size, one, tr({ _r: "999" }), shape(1, 0)),
    file(size, one, tr({ _t: "1 x 3" }), shape(1, 0)),
    file(size, one, chunk("IMAP", Buffer.alloc(256))),
    file(size, one, chunk("RGBA", Buffer.alloc(4))),
    file(size, one, chunk("nGRP", ints(0, 5000))),
    file(size, one, chunk("nGRP", ints(-1))),
    file(size, one, chunk("NOTE", ints(0)).subarray(0, 8)),
    valid.subarray(0, -1),
  ])
    await expect(load(b)).rejects.toThrow();
});

it("retains packed voxel records when requested and validates edited chunks and synchronous limits", async () => {
  const { createVoxChunkLoader, rebuildVoxChunk } =
    await import("../src/index.js");
  const sample = Uint8Array.from(fixture()).buffer;
  const loader = createVoxChunkLoader();
  const asset = loader.parse(sample);
  const { size: dimensions, voxels, positions } = asset.models[0];
  expect(positions).toEqual(
    rebuildVoxChunk(dimensions, voxels, asset.palette).positions,
  );
  expect(rebuildVoxChunk(dimensions, voxels)).toEqual(
    new Uint8Array([255, 255]),
  );
  expect(
    (await loader.load(new Response(sample), "shared.vox")).models[0].voxels,
  ).toEqual(voxels);
  expect(() =>
    createVoxChunkLoader({ maximumBytes: sample.byteLength - 1 }).parse(sample),
  ).toThrow(/size/);
  expect(() => rebuildVoxChunk(dimensions, voxels, new Uint8Array(20))).toThrow(
    /palette/,
  );
  expect(() => rebuildVoxChunk(dimensions, new Uint8Array([1]))).toThrow(
    /model/,
  );
});

it("isolates XYZI edits from the source and other parses and charges their byte budget", async () => {
  const { createVoxChunkLoader } = await import("../src/index.js");
  const buffer = Uint8Array.from(fixture()).buffer;
  const loader = createVoxChunkLoader();
  const first = loader.parse(buffer).models[0],
    second = loader.parse(buffer).models[0];
  expect(first.voxels.buffer.byteLength).toBe(first.voxels.byteLength);
  first.voxels[3] = 22;
  expect(second.voxels[3]).toBe(1);
  expect(new Uint8Array(buffer)).toEqual(Uint8Array.from(fixture()));
  expect(() =>
    createVoxChunkLoader({ maximumDecodedBytes: 1 }).parse(buffer),
  ).toThrow();
});
