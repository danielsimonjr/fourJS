import { expect, it } from "vitest";
import * as T from "three/webgpu";
import { float } from "three/tsl";
import { Texture } from "@fourjs/render";
import { parseThreeObject, writeThreeObject } from "../src/index.js";

function roundTrip(source) {
  const scene = new T.Scene();
  const geometry = new T.BoxGeometry();
  scene.add(new T.Mesh(geometry, source));
  const asset = parseThreeObject(scene.toJSON());
  const material = asset.materials.get(source.uuid).material;
  return {
    material,
    read() {
      return new T.ObjectLoader().parse(
        JSON.parse(JSON.stringify(writeThreeObject(asset.root))),
      ).children[0];
    },
    dispose() {
      geometry.dispose();
      source.dispose();
      asset.dispose();
    },
  };
}

it.each([
  ["MeshPhysicalMaterial", T.MeshPhysicalMaterial],
  ["MeshPhysicalNodeMaterial", T.MeshPhysicalNodeMaterial],
])(
  "writes current %s physical factors to a loadable r187 physical record",
  (_, Type) => {
    const source = new Type({
      flatShading: true,
      alphaHash: true,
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
      specularColor: 0x107f40,
      transmission: 0.5,
      thickness: 0.8,
      attenuationDistance: 3,
      attenuationColor: 0xc07823,
      dispersion: 0.2,
      sheen: 0.4,
      sheenColor: 0x744683,
      sheenRoughness: 0.3,
      emissive: 0xff7733,
      emissiveIntensity: 2.5,
    });
    // r187 serializes the plain material's reflectivity but omits the node
    // material's numeric IOR. An explicit constant carries it through JSON.
    if (source.isMeshPhysicalNodeMaterial) source.iorNode = float(source.ior);
    const asset = roundTrip(source);
    asset.material.clearcoat = 0.81;
    const mesh = asset.read();
    try {
      const m = mesh.material;
      expect(m).toBeInstanceOf(T.MeshPhysicalMaterial);
      expect(m.clearcoat).toBe(asset.material.clearcoat);
      expect(m.flatShading).toBe(source.flatShading);
      expect(m.alphaHash).toBe(source.alphaHash);
      for (const field of [
        "clearcoatRoughness",
        "diffuseRoughness",
        "retroreflectivity",
        "metalness",
        "roughness",
        "anisotropy",
        "anisotropyRotation",
        "iridescence",
        "iridescenceIOR",
        "iridescenceThicknessMinimum",
        "iridescenceThicknessMaximum",
        "ior",
        "specularIntensity",
        "transmission",
        "thickness",
        "attenuationDistance",
        "dispersion",
        "sheen",
        "sheenRoughness",
        "emissiveIntensity",
      ])
        expect(m[field], field).toBeCloseTo(source[field], 7);
      for (const field of [
        "specularColor",
        "attenuationColor",
        "sheenColor",
        "emissive",
      ])
        expect(m[field].getHex(), field).toBe(source[field].getHex());
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
      asset.dispose();
    }
  },
);

it("preserves default physical and standard families and promotes a changed metallic surface", () => {
  for (const Type of [T.MeshPhysicalMaterial, T.MeshStandardMaterial]) {
    const asset = roundTrip(new Type());
    const first = asset.read();
    asset.material.transmission = 0.2;
    const second = asset.read();
    try {
      expect(first.material.type).toBe(Type.name);
      expect(second.material).toBeInstanceOf(T.MeshPhysicalMaterial);
      expect(second.material.transmission).toBe(0.2);
      expect(second.material.attenuationDistance).toBe(Infinity);
    } finally {
      for (const mesh of [first, second]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      asset.dispose();
    }
  }
});

it("requires an explicit texture record instead of losing a physical map", () => {
  const asset = roundTrip(new T.MeshPhysicalMaterial());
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
  const source = new T.MeshPhysicalNodeMaterial({
    ior: 1.6,
    sheenColor: 0x2c6743,
    sheen: 0,
  });
  const reference = new T.NodeMaterialLoader()
    .setNodes({})
    .setNodeMaterials({ MeshPhysicalNodeMaterial: T.MeshPhysicalNodeMaterial })
    .parse(source.toJSON());
  const asset = roundTrip(source);
  const mesh = asset.read();
  try {
    expect(mesh.material.ior).toBeCloseTo(reference.ior, 7);
    expect(mesh.material.sheen).toBe(reference.sheen);
    expect(mesh.material.sheenColor.getHex()).toBe(
      reference.sheenColor.getHex(),
    );
  } finally {
    mesh.material.dispose();
    mesh.geometry.dispose();
    reference.dispose();
    asset.dispose();
  }
});
