import { expect, it } from "vitest";
import { Texture } from "@fourjs/render";
import { StandardMaterial } from "@fourjs/materials";
import { materialTextureWriter } from "../src/glb-material-textures.js";
import { usdMaterialWriter } from "../src/usdz-material.js";

const image = (data, extra = {}) =>
  new Texture({
    width: data.length / 4,
    height: 1,
    data: Uint8Array.from(data),
    filter: "nearest",
    ...extra,
  });
it("packs live factor channels once, preserves 1x1 sources, and releases only the owned view", () => {
  const rough = image([1, 12, 2, 255, 3, 34, 4, 255]);
  const metal = image([5, 6, 78, 255], { filter: "linear" });
  const material = new StandardMaterial({
    roughnessMap: rough,
    metalnessMap: metal,
  });
  try {
    const combined = material.metalRoughnessMap;
    expect([...combined.data]).toEqual([0, 12, 78, 255, 0, 34, 78, 255]);
    expect(combined.data).toBe(combined.data);
    const previous = combined.data;
    rough.data[5] = 102;
    rough.markDirty();
    expect(combined.data).toBe(previous);
    expect(combined.data[5]).toBe(102);
    const bad = image([1, 2, 3, 255, 4, 5, 6, 255], { wrap: "repeat" });
    try {
      expect(() => material.setMetalRoughnessMaps(rough, bad)).toThrow(
        /sampler/,
      );
      expect(material.metalRoughnessMap).toBe(combined);
    } finally {
      bad.dispose();
    }
    material.metalnessMap = null;
    expect(combined.disposed).toBe(true);
    expect(material.metalRoughnessMap).toBe(rough);
  } finally {
    material.dispose();
  }
  expect(rough.disposed || metal.disposed).toBe(false);
  rough.dispose();
  metal.dispose();
});

it("preserves identity for a missing channel in glTF and independent USDZ UV bindings", () => {
  const rough = image([33, 48, 72, 255, 0, 24, 16, 255]),
    metal = image([2, 7, 24, 255, 4, 9, 72, 255]);
  const material = new StandardMaterial({
    roughnessMap: rough,
    roughness: 0.5,
    metalness: 0.75,
  });
  try {
    const write = materialTextureWriter();
    expect([...write(material).metallicRoughnessTexture.image.data]).toEqual([
      33, 48, 255, 255, 0, 24, 255, 255,
    ]);
    material.setMetalRoughnessMaps(null, metal);
    material.setTextureTransform("metalnessMap", { texCoord: 1 });
    const one = write(material).metallicRoughnessTexture;
    expect(one.texCoord).toBe(1);
    expect([...one.image.data]).toEqual([2, 255, 24, 255, 4, 255, 72, 255]);
    material.roughnessMap = rough;
    expect(() => write(material)).toThrow(/one UV/);
    const files = [];
    const usd = usdMaterialWriter(files)(material, "/Materials/Split").join(
      "\n",
    );
    expect(files).toHaveLength(2);
    expect(usd).toContain(
      "float inputs:roughness.connect = </Materials/Split/Roughness.outputs:g>",
    );
    expect(usd).toContain(
      "float inputs:metallic.connect = </Materials/Split/Metalness.outputs:b>",
    );
    expect(usd).toContain("/Read_st.outputs:result>");
    expect(usd).toContain("/Read_st1.outputs:result>");
    material.setTextureTransform("metalnessMap", null);
    expect([...write(material).metallicRoughnessTexture.image.data]).toEqual([
      0, 48, 24, 255, 0, 24, 72, 255,
    ]);
  } finally {
    material.dispose();
    rough.dispose();
    metal.dispose();
  }
});

it("samples missing channels as zero and recovers when a resized source matches again", () => {
  const rough = new Texture({
    width: 2,
    height: 1,
    format: "rg8unorm",
    data: Uint8Array.of(9, 21, 11, 33),
  });
  const metal = new Texture({
    width: 2,
    height: 1,
    format: "r8unorm",
    data: Uint8Array.of(99, 121),
  });
  const material = new StandardMaterial({
    roughnessMap: rough,
    metalnessMap: metal,
  });
  try {
    const combined = material.metalRoughnessMap;
    expect([...combined.data]).toEqual([0, 21, 0, 255, 0, 33, 0, 255]);
    const source = metal.source;
    metal.source = { ...source, width: 3, data: Uint8Array.of(1, 2, 3) };
    expect(combined.disposed).toBe(true);
    expect(combined.data).toBeNull();
    metal.source = source;
    expect(combined.disposed).toBe(false);
    expect([...combined.data]).toEqual([0, 21, 0, 255, 0, 33, 0, 255]);
    material.setMetalRoughnessMaps(rough, rough);
    expect(material.metalRoughnessMap).toBe(rough);
  } finally {
    material.dispose();
    rough.dispose();
    metal.dispose();
  }
});
