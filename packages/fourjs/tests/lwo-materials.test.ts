import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { createLwoLoader } from "@fourjs/assets";
import {
  MeshStandardMaterial,
  MeshPhongMaterial,
  Texture as ReferenceTexture,
  TextureLoader,
} from "three";
import { LWOLoader } from "three/addons/loaders/LWOLoader.js";
import { createNativeLwoLoader, instantiateLwo } from "../src/lwo.js";
const bytes = Uint8Array.from(
  readFileSync(
    new URL(
      "../../assets/tests/fixtures/lwo/demo-surfaces.lwo",
      import.meta.url,
    ),
  ),
);
const readImage = (path: string) => {
  const rough = path.includes("roughness"),
    metal = path.includes("metallic");
  return Promise.resolve({
    width: 1,
    height: 2,
    data: Uint8Array.of(
      1,
      rough ? 31 : 2,
      metal ? 53 : 3,
      255,
      4,
      rough ? 71 : 5,
      metal ? 97 : 6,
      255,
    ),
  });
};
it("matches r187 material factors and connected images on the independent LightWave Demo records", async () => {
  const referenceImages = vi
    .spyOn(TextureLoader.prototype, "load")
    .mockImplementation((path: string) => {
      const t = new ReferenceTexture();
      t.name = path;
      return t as ReturnType<TextureLoader["load"]>;
    });
  let refs;
  try {
    refs = new LWOLoader().parse(bytes.buffer, "", "Samples").materials;
  } finally {
    referenceImages.mockRestore();
  }
  const image = vi.fn(readImage);
  const scene = await createNativeLwoLoader({
    resourcePath: "assets/content/",
    readImage: image,
  }).load(new Response(bytes), "assets/content/Objects/LWO3/Demo.lwo");
  expect(image).toHaveBeenCalledTimes(10);
  for (const mesh of scene.meshes) {
    const m = mesh.material,
      ref = refs.find((r) => r.name === mesh.name);
    if (ref instanceof MeshPhongMaterial) {
      for (const t of [ref.map, ref.bumpMap, ref.specularMap].filter(
        (t) => t !== null,
      ))
        expect(image).toHaveBeenCalledWith(
          "assets/content/" + t.name,
          undefined,
        );
      expect(m.map).toBeDefined();
      expect(image).toHaveBeenCalledWith(
        "assets/content/Images/material-Phong-metal/167_NORM.JPG",
        undefined,
      );
      expect(m.normalMap).toBeDefined();
      continue;
    }
    if (!(ref instanceof MeshStandardMaterial))
      throw new Error("Missing reference material");
    ref.color
      .toArray()
      .forEach((v, i) => expect(m.baseColor[i]).toBeCloseTo(v));
    expect(m.baseColor[3]).toBeCloseTo(ref.opacity);
    expect(m.roughness).toBeCloseTo(ref.roughness);
    expect(m.metalness).toBeCloseTo(ref.metalness);
    ref.emissive
      .toArray()
      .forEach((v, i) =>
        expect(m.emissive[i]).toBeCloseTo(v * ref.emissiveIntensity),
      );
    if (ref.map) {
      for (const texture of [
        ref.map,
        ref.roughnessMap,
        ref.metalnessMap,
        ref.normalMap,
        ref.bumpMap,
      ])
        expect(image).toHaveBeenCalledWith(
          "assets/content/" + texture!.name,
          undefined,
        );
      expect(m.map?.colorSpace).toBe("srgb");
      expect(m.normalMap?.colorSpace).toBe("linear");
      expect(m.map?.data).toEqual(Uint8Array.of(4, 5, 6, 255, 1, 2, 3, 255));
      expect(m.metalRoughnessMap?.data).toEqual(
        Uint8Array.of(255, 71, 97, 255, 255, 31, 53, 255),
      );
      expect(m.normalMap?.wrapS).toBe("repeat");
    }
  }
  const texture = scene.meshes.find((mesh) => mesh.material.map)!.material.map!;
  scene.dispose();
  expect(texture.disposed).toBe(true);
});
it("preserves scalar fallback values without an image reader and enforces pixel storage bounds", async () => {
  const asset = await createLwoLoader().load(new Response(bytes), "demo.lwo");
  const scene = instantiateLwo(asset);
  expect(scene.meshes.every((m) => m.material.map === null)).toBe(true);
  scene.dispose();
  const path = asset
    .surfaceNodes!.get("LWPrincipledBSDFTextureExample")!
    .maps.get("Color")!.path;
  for (const [pixels, budget] of [
    [{ width: 0, height: 2, data: new Uint8Array() }, 100],
    [await readImage(path), 4],
  ] as const)
    expect(() =>
      instantiateLwo(asset, {
        images: new Map([[path, pixels]]),
        maximumTextureBytes: budget,
      }),
    ).toThrow();
});
