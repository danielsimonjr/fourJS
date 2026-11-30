import { expect, it } from "vitest";
import { createVrmlLoader } from "../src/index.js";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import { ModelBudget } from "../src/model-package.js";
import { readVrmlPixelImage } from "../src/vrml-pixels.js";
import type { DataTexture, Mesh, MeshPhongMaterial } from "three";

const source = (image: string) =>
  "#VRML V2.0 utf8\nShape { appearance Appearance { material Material { diffuseColor 0.5 0.6 0.7 transparency 0.4 } texture PixelTexture { " +
  image +
  " repeatS FALSE } } geometry Box {} }";
const load = (text: string) =>
  createVrmlLoader().load(new Response(text), "scene.wrl");
it("reads r187 SFImage texels for all four component counts in bottom-row-first order", async () => {
  for (const [n, hex] of [
    [1, "0x80"],
    [2, "0x8040"],
    [3, "0xff8000"],
    [4, "0xff800040"],
  ] as const) {
    const text = source("image 2 1 " + n + " " + hex + " " + hex);
    const ref = new VRMLLoader().parse(text, "").children[0] as Mesh;
    const mat = ref.material as MeshPhongMaterial,
      oracle = mat.map as DataTexture;
    const app = (await load(text)).nodes[0].appearance!,
      img = app.pixelImage!;
    const expected = Uint8Array.from(oracle.image.data as Uint8Array);
    // RGB and intensity carry no alpha. VRML specifies fully opaque input for both.
    if (n % 2) {
      expected[3] = expected[7] = 255;
    }
    expect(img.data).toEqual(expected);
    expect(img.components).toBe(n);
    expect(app.repeatS).toBe(false);
    expect(app.repeatT).toBe(true);
    mat.dispose();
    ref.geometry.dispose();
    oracle.dispose();
  }
  const image = (
    await load(source("image 2 2 4 4278190335 16711935 65535 0xffFF0080"))
  ).nodes[0].appearance!.pixelImage!;
  expect([...image.data]).toEqual([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 128,
  ]);
});
it("recognizes the empty default and refuses inconsistent dimensions, texel ranges and unsupported texture nodes", async () => {
  for (const field of ["", "image 0 0 0"])
    expect(
      (await load(source(field))).nodes[0].appearance?.pixelImage,
    ).toBeUndefined();
  for (const field of [
    "image 1 0 1",
    "image 1.5 1 1 0",
    "image 1 1 5 0",
    "image 1 1 2 -1",
    "image 1 1 3 0x1000000",
    "image 1 1 1 1.5",
    "image 100000000 100000000 4",
    "image 1 1 0 0",
    "image 1 1 2 0 0",
  ])
    await expect(load(source(field))).rejects.toThrow(/PixelTexture/);
  await expect(
    load(source("").replace("PixelTexture", "MovieTexture")),
  ).rejects.toThrow(/texture/);
});

it("charges exactly four decoded bytes per texel before allocating embedded images", () => {
  const node = {
    kind: "PixelTexture",
    name: "",
    fields: new Map([["image", [2, 1, 3, 0, 0xffffff]]]),
  };
  expect(() => readVrmlPixelImage(node, new ModelBudget(7, "vrml"))).toThrow(
    /maximumDecodedBytes/,
  );
  expect(
    readVrmlPixelImage(node, new ModelBudget(8, "vrml"))?.data.length,
  ).toBe(8);
});
