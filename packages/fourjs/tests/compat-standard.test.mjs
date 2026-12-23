import { Color } from "../src/compat/basic.js";
import { it, expect } from "vitest";
import {
  MeshStandardMaterial,
  MeshPhysicalMaterial,
} from "../src/compat/standard.js";
import { DoubleSide, MeshBasicMaterial } from "../src/compat/basic.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const recording = recorded(import.meta.url);

function compareJson(actual, ref, name) {
  const doc = actual.toJSON();
  expect(doc.uuid).toBe(actual.uuid);
  doc.uuid = ref.uuid;
  expect(ref).toMatchObject(doc);
  expect(doc.type).toBe(ref.type);
  expect(doc.color).toBe(ref.color);
  expect(doc.userData).toEqual(ref.userData);
  const read = readByThree(recording, name, doc);
  expect(read.type).toBe(ref.type);
  expect(read.color).toBe(ref.color);
  expect(read.userData).toEqual(ref.userData ?? {});
}

function rgb(actual, expected) {
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 7));
}
it("updates standard surface colors, emissive intensity and scalar controls on a retained native material", () => {
  const r187 = recording.inOrder("standard");
  const opts = {
    name: "Paint",
    color: 0xc5935e,
    side: DoubleSide,
    emissive: 0x667788,
    emissiveIntensity: 2,
    metalness: 0.33,
    roughness: 0.6,
    flatShading: true,
    alphaTest: 0.2,
    depthWrite: false,
    transparent: true,
    wireframe: true,
  };
  const actual = new MeshStandardMaterial(opts);
  const native = actual.native;
  for (const options of [
    {},
    { emissiveIntensity: 0, metalness: 0.52 },
    { emissiveIntensity: 1.4, flatShading: false },
  ]) {
    actual.setValues(options);
    actual.color.r = 0.25;
    actual.emissive.g = 0.3;
    compareJson(
      actual,
      r187("json"),
      `standard material, options ${JSON.stringify(options)}`,
    );
    rgb(native.baseColor, r187("color"));
    rgb(native.emissive, r187("emissive"));
    for (const key of ["roughness", "metalness", "flatShading", "depthWrite"])
      expect(native[key]).toBe(r187("key"));
    expect(native.alphaCutoff).toBe(r187("alphaTest"));
  }
  const clone = actual.clone();
  expect(clone.uuid).not.toBe(actual.uuid);
  actual.color.setHex(0);
  compareJson(clone, r187("json"), "cloned standard material");
  expect(actual.native).toBe(native);
  actual.dispose();
  expect(native.disposed).toBe(true);
  clone.dispose();
});

it("maps physical material properties to the native PBR state and preserves authored sheen tint", () => {
  const r187 = recording.inOrder("physical");
  const actual = new MeshPhysicalMaterial();
  compareJson(actual, r187("json"), "default physical material");
  const opts = {
    color: 0x556677,
    clearcoat: 0.3,
    clearcoatRoughness: 0.45,
    anisotropy: 0.2,
    anisotropyRotation: 0.33,
    transmission: 0.1,
    ior: 1.4,
    dispersion: 0.07,
    iridescence: 0.12,
    iridescenceIOR: 1.2,
    thickness: 0.25,
    attenuationColor: 0x998877,
    attenuationDistance: 4,
    specularIntensity: 0.74,
    specularColor: 0xbababa,
    sheen: 0.35,
    sheenColor: 0xaabbff,
    sheenRoughness: 0.27,
    retroreflectivity: 0.3,
    diffuseRoughness: 0.6,
  };
  actual.setValues(opts);
  for (const field of [
    "ior",
    "clearcoat",
    "anisotropy",
    "anisotropyRotation",
    "transmission",
    "dispersion",
    "iridescence",
    "thickness",
  ])
    expect(actual.native[field]).toBe(r187("field"));
  actual.reflectivity = 0.55;
  expect(actual.native.ior).toBe(r187("ior"));
  actual.sheenColor.b = 0.4;
  actual.attenuationColor.r = 0.6;
  actual.specularColor.g = 0.7;
  for (const value of [0, 0.75]) {
    actual.sheen = value;
    rgb(actual.native.sheenColor, r187("sheenColor"));
    compareJson(actual, r187("json"), `physical material, sheen ${value}`);
  }
  rgb(actual.native.attenuationColor, r187("attenuationColor"));
  rgb(actual.native.specularColor, r187("specularColor"));
  const clone = actual.clone();
  actual.specularColor.setHex(0);
  expect(clone.native).not.toBe(actual.native);
  compareJson(clone, r187("json"), "cloned physical material");
  actual.dispose();
  clone.dispose();
});

it("keeps a per-material UUID and copies serializable user data independently", () => {
  const r187 = recording.inOrder("basic");
  const source = new MeshBasicMaterial({
    name: "A",
    userData: { nested: { version: 1 } },
  });
  const copy = source.clone();
  source.userData.nested.version = 2;
  expect(copy.uuid).not.toBe(source.uuid);
  compareJson(copy, r187("json"), "cloned basic material");
  source.dispose();
  copy.dispose();
});

it("sets independent physical colors and derives the optical index from reflectivity", () => {
  const r187 = recording.inOrder("physical colors");
  const actual = new MeshPhysicalMaterial({ reflectivity: 0.35, sheen: 0.75 });
  expect(actual.ior).toBe(r187("ior"));
  for (const channel of [
    "emissive",
    "specularColor",
    "sheenColor",
    "attenuationColor",
  ]) {
    actual[channel] = new Color().set(0.125, 0.25, 0.5);
  }
  const copy = new MeshPhysicalMaterial();
  expect(copy.copy(actual)).toBe(copy);
  actual.emissive.setHex(0);
  compareJson(copy, r187("json"), "copied physical material");
  expect(copy.native.emissive).toEqual([0.125, 0.25, 0.5]);
  expect(copy.native.specularColor).toEqual([0.125, 0.25, 0.5]);
  expect(copy.native.attenuationColor).toEqual([0.125, 0.25, 0.5]);
  expect(() => new MeshPhysicalMaterial({ thickness: -2 })).toThrow();
  expect(() => new MeshStandardMaterial({ roughness: NaN })).toThrow();
  for (const item of [copy, actual]) item.dispose();
});
