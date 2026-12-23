import { expect, it } from "vitest";
import { Texture } from "@fourjs/render";
import { parseThreeObject, writeThreeObject } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const FACTORS = {
  clearcoat: 0.6,
  clearcoatRoughness: 0.1,
  diffuseRoughness: 0.3,
  retroreflectivity: 0.2,
  metalness: 0.12,
  roughness: 0.45,
  anisotropy: 0.4,
  anisotropyRotation: 0.5,
  iridescence: 0.4,
  iridescenceIOR: 1.45,
  iridescenceThicknessMinimum: 50,
  iridescenceThicknessMaximum: 270,
  ior: 1.6,
  specularIntensity: 0.76,
  transmission: 0.5,
  thickness: 0.8,
  attenuationDistance: 3,
  dispersion: 0.2,
  sheen: 0.4,
  sheenRoughness: 0.3,
  emissiveIntensity: 2.5,
};
const COLORS = {
  specularColor: 0x107f40,
  attenuationColor: 0xc07823,
  sheenColor: 0x744683,
  emissive: 0xff7733,
};
// Import a scene r187 serialized with one box in the named material. `read`
// checks the exported material record against the recorded one, and returns the
// material r187 ObjectLoader made from it.
function open(name) {
  const scene = reference(name + " scene");
  const asset = parseThreeObject(scene);
  return {
    material: asset.materials.get(scene.materials[0].uuid).material,
    read(label = "export") {
      const written = JSON.parse(JSON.stringify(writeThreeObject(asset.root)));
      const { uuid, ...material } = written.materials[0];
      const { record, loaded } = reference(name + " " + label);
      expect(material).toEqual(record);
      return loaded;
    },
    dispose() {
      asset.dispose();
    },
  };
}

it.each(["MeshPhysicalMaterial", "MeshPhysicalNodeMaterial"])(
  "writes current %s physical factors to a loadable r187 physical record",
  (type) => {
    const asset = open(type);
    try {
      asset.material.clearcoat = 0.81;
      const loaded = asset.read();
      expect(loaded.type).toBe("MeshPhysicalMaterial");
      expect(loaded.clearcoat).toBe(asset.material.clearcoat);
      expect(loaded.flatShading).toBe(true);
      expect(loaded.alphaHash).toBe(true);
      for (const [field, value] of Object.entries(FACTORS))
        if (field !== "clearcoat")
          expect(loaded[field], field).toBeCloseTo(value, 7);
      expect(loaded).toMatchObject(COLORS);
    } finally {
      asset.dispose();
    }
  },
);

it("preserves default physical and standard families and promotes a changed metallic surface", () => {
  for (const type of ["MeshPhysicalMaterial", "MeshStandardMaterial"]) {
    const asset = open("default " + type);
    try {
      expect(asset.read().type).toBe(type);
      asset.material.transmission = 0.2;
      const second = asset.read("transmissive export");
      expect(second.type).toBe("MeshPhysicalMaterial");
      expect(second.transmission).toBe(0.2);
      expect(second.attenuationDistance).toBe(Infinity);
    } finally {
      asset.dispose();
    }
  }
});

it("requires an explicit texture record instead of losing a physical map", () => {
  const asset = open("default MeshPhysicalMaterial");
  const map = new Texture({ width: 1, height: 1 });
  try {
    asset.material.clearcoatMap = map;
    expect(() => asset.read()).toThrow(/mapped materials/);
  } finally {
    asset.dispose();
    map.dispose();
  }
});

it("follows r187 when the producer omits numeric node IOR and keeps an inactive sheen tint", () => {
  const asset = open("node material without IOR");
  // The same record loaded by r187 NodeMaterialLoader.
  const loaded = reference("NodeMaterialLoader");
  try {
    const material = asset.read();
    expect(material.ior).toBeCloseTo(loaded.ior, 7);
    expect(material.sheen).toBe(loaded.sheen);
    expect(material.sheenColor).toBe(loaded.sheenColor);
  } finally {
    asset.dispose();
  }
});
