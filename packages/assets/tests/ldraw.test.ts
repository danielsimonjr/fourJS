import { expect, it } from "vitest";
import { createLdrawLoader, type LdrawOptions } from "../src/ldraw.js";

const read = (text: string, options?: LdrawOptions) =>
  createLdrawLoader(options).load(new Response(text), "model.mpd");
const ref = (name: string, code = "16") =>
  "1 " + code + " 0 0 0 1 0 0 0 1 0 0 0 1 " + name;
const quad = "4 16 0 0 0 1 0 0 1 1 0 0 1 0";

it("resolves embedded models, inherited colours, optional lines and construction steps", async () => {
  const model = await read(
    [
      "0 FILE root.ldr",
      "0 Assembly",
      "0 STEP",
      ref("PART.dat", "71"),
      "0 FILE part.dat",
      "0 !LDRAW_ORG Part",
      "0 BFC CERTIFY CCW",
      quad,
      "2 24 0 0 0 1 0 0",
      "5 24 0 0 0 1 0 0 0 1 1 0 1 -1",
      "0 NOFILE",
      "ignored outside a FILE",
    ].join("\n"),
    {
      colors:
        "0 !COLOUR Custom CODE 71 VALUE #FF0000 EDGE #0000FF ALPHA 127 LUMINANCE 14 CHROME",
    },
  );
  expect(model.files).toEqual(["root.ldr", "part.dat"]);
  const part = model.root.children[0];
  expect(part.step).toBe(1);
  expect(part.batches.map((b) => b.mode)).toEqual([
    "triangles",
    "lines",
    "conditional",
  ]);
  expect(part.batches[0].positions.length).toBe(18);
  expect(part.batches[0].color).toMatchObject({
    name: "Custom",
    color: [1, 0, 0, 127 / 255],
    edge: [0, 0, 1, 127 / 255],
    finish: "CHROME",
    luminance: 14,
  });
  expect(Array.from(part.batches[2].controls!)).toEqual([0, 1, 1, 0, 1, -1]);
});
it("preserves the r187 mirrored primitive quad diagonal and reverses CW faces", async () => {
  const source = [
    "0 BFC CERTIFY CCW",
    "1 16 0 0 0 -1 0 0 0 1 0 0 0 1 p.dat",
    "0 FILE p.dat",
    "0 !LDRAW_ORG Primitive",
    "0 BFC CERTIFY CW",
    quad,
  ].join("\n");
  const part = (await read(source)).root.children[0];
  expect(Array.from(part.batches[0].positions.slice(0, 9))).toEqual([
    1, 1, 0, 0, 0, 0, 1, 0, 0,
  ]);
  expect(part.matrix[0]).toBe(-1);
});
it("resolves external parts once and preserves direct colors and uncertified back faces", async () => {
  const calls: string[] = [];
  const { root } = await read(
    [ref("PIN.DAT", "0x200FF00"), ref("pin.dat")].join("\n"),
    {
      readPart: (p) => {
        calls.push(p);
        return Promise.resolve(
          p === "parts/pin.dat" ? new TextEncoder().encode(quad) : undefined,
        );
      },
      smoothNormals: false,
    },
  );
  expect(calls).toEqual(["pin.dat", "parts/pin.dat"]);
  expect(root.children[0].batches[0].positions.length).toBe(36);
  expect(root.children[0].batches[0].color.color).toEqual([0, 1, 0, 1]);
});
it("rejects invalid records, part paths, cycles, colors and resource limits", async () => {
  for (const src of [
    ref("../part"),
    ref("/x"),
    ref("model.mpd"),
    ref("missing"),
    "6 16",
    "2 16 0 1",
    "2 16 0 1 2 3 4 Infinity",
    "0 !COLOUR X",
    "0 !COLOUR X CODE 4",
    "0 !COLOUR X CODE 4 VALUE #000000 EDGE #FFFFFF ALPHA -1",
    "0 FILE a\n0 FILE A\n",
    "0 !COLOUR X CODE 4 VALUE blue EDGE #FFFFFF\n3 4 0 0 0 1 0 0 0 1 0",
  ])
    await expect(read(src)).rejects.toThrow();
  await expect(read(quad, { maximumBytes: 10 })).rejects.toThrow();
  await expect(read(quad, { maximumDecodedBytes: 100 })).rejects.toThrow();
});

it("resolves edge material references through the palette, including opacity", async () => {
  const colors =
    "0 !COLOUR Ice CODE 70 VALUE #FFFFFF EDGE #00FF00 ALPHA 64\n0 !COLOUR Metal CODE 71 VALUE #112233 EDGE 70 METAL";
  const src = "2 71 0 0 0 1 1 1";
  expect((await read(src, { colors })).root.batches[0].color.edge).toEqual([
    0,
    1,
    0,
    64 / 255,
  ]);
  await expect(
    read(src, { colors: colors.replace("EDGE 70", "EDGE 71") }),
  ).rejects.toThrow(/reference/);
});

it("smooths gently joined faces, preserves hard edges, and honors BFC culling and inversion", async () => {
  const triangle = "3 16 0 0 0 1 0 0 0 1 0",
    tilted = "3 16 0 0 0 1 0 0 0 1 0.5";
  const shapes = [triangle, tilted].join("\n");
  const smooth = (await read("0 BFC CERTIFY CLIP CCW\n" + shapes)).root
    .batches[0];
  expect(smooth.normals![1]).toBeLessThan(-0.1);
  expect(smooth.normals![2]).toBeGreaterThan(0.9);
  const flat = (
    await read("0 BFC NOCERTIFY NOCLIP\n2 24 0 0 0 1 0 0\n" + shapes)
  ).root.batches[1];
  expect(flat.positions.length).toBe(36);
  expect(flat.normals![1]).toBe(0);
  const inverted = await read(
    [
      "0 ROTSTEP",
      "0 BFC INVERTNEXT",
      ref("fold.dat"),
      "0 FILE fold.dat",
      "0 !LDRAW_ORG",
      "0 BFC CERTIFY",
      triangle,
    ].join("\n"),
  );
  expect(inverted.root.children[0].step).toBe(1);
  expect(inverted.root.children[0].batches[0].normals![2]).toBe(-1);
});

it("keeps a mesh behind 128 embedded part references", async () => {
  const parts = Array.from(
    { length: 129 },
    (_, i) =>
      "0 FILE " + i + ".ldr\n" + (i === 128 ? quad : ref(i + 1 + ".ldr")),
  );
  let { root } = await read(parts.join("\n"));
  for (let i = 0; i < 128; i++) root = root.children[0];
  expect(root.batches.map((b) => b.mode)).toEqual(["triangles"]);
});
