import { Color } from "../src/compat/basic.js";
import * as T from "three";
import { it, expect } from "vitest";
import {
  MeshStandardMaterial,
  MeshPhysicalMaterial,
} from "../src/compat/standard.js";
import { MeshBasicMaterial } from "../src/compat/basic.js";

function compareJson(actual, ref) {
  const doc = actual.toJSON();
  expect(doc.uuid).toBe(actual.uuid);
  doc.uuid = ref.uuid;
  expect(ref.toJSON()).toMatchObject(doc);
  const roundTrip = new T.MaterialLoader().parse(doc);
  expect(roundTrip.type).toBe(ref.type);
  expect(roundTrip.color.getHex()).toBe(ref.color.getHex());
  expect(roundTrip.userData).toEqual(ref.userData);
  roundTrip.dispose();
}

function rgb(actual, expected) {
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 7));
}
it("updates standard surface colors, emissive intensity and scalar controls on a retained native material", () => {
  const opts = {
    name: "Paint",
    color: 0xc5935e,
    side: T.DoubleSide,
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
  const ref = new T.MeshStandardMaterial(opts);
  const native = actual.native;
  for (const options of [
    {},
    { emissiveIntensity: 0, metalness: 0.52 },
    { emissiveIntensity: 1.4, flatShading: false },
  ]) {
    actual.setValues(options);
    ref.setValues(options);
    actual.color.r = ref.color.r = 0.25;
    actual.emissive.g = ref.emissive.g = 0.3;
    compareJson(actual, ref);
    rgb(native.baseColor, ref.color.toArray());
    rgb(
      native.emissive,
      ref.emissive.toArray().map((v) => v * ref.emissiveIntensity),
    );
    for (const key of ["roughness", "metalness", "flatShading", "depthWrite"])
      expect(native[key]).toBe(ref[key]);
    expect(native.alphaCutoff).toBe(ref.alphaTest);
  }
  const clone = actual.clone();
  expect(clone.uuid).not.toBe(actual.uuid);
  actual.color.setHex(0);
  compareJson(clone, ref);
  expect(actual.native).toBe(native);
  actual.dispose();
  expect(native.disposed).toBe(true);
  clone.dispose();
  ref.dispose();
});

it("maps physical material properties to the native PBR state and preserves authored sheen tint", () => {
  const actual = new MeshPhysicalMaterial();
  const ref = new T.MeshPhysicalMaterial();
  compareJson(actual, ref);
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
  ref.setValues(opts);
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
    expect(actual.native[field]).toBe(ref[field]);
  actual.reflectivity = ref.reflectivity = 0.55;
  expect(actual.native.ior).toBe(ref.ior);
  actual.sheenColor.b = ref.sheenColor.b = 0.4;
  actual.attenuationColor.r = ref.attenuationColor.r = 0.6;
  actual.specularColor.g = ref.specularColor.g = 0.7;
  for (const value of [0, 0.75]) {
    actual.sheen = ref.sheen = value;
    rgb(
      actual.native.sheenColor,
      ref.sheenColor.toArray().map((c) => c * value),
    );
    compareJson(actual, ref);
  }
  rgb(actual.native.attenuationColor, ref.attenuationColor.toArray());
  rgb(actual.native.specularColor, ref.specularColor.toArray());
  const clone = actual.clone();
  actual.specularColor.setHex(0);
  expect(clone.native).not.toBe(actual.native);
  compareJson(clone, ref);
  actual.dispose();
  clone.dispose();
  ref.dispose();
});

it("keeps a per-material UUID and copies serializable user data independently", () => {
  const source = new MeshBasicMaterial({
    name: "A",
    userData: { nested: { version: 1 } },
  });
  const ref = new T.MeshBasicMaterial({
    name: "A",
    userData: { nested: { version: 1 } },
  });
  const copy = source.clone();
  source.userData.nested.version = 2;
  expect(copy.uuid).not.toBe(source.uuid);
  compareJson(copy, ref);
  source.dispose();
  copy.dispose();
  ref.dispose();
});

it("sets independent physical colors and derives the optical index from reflectivity", () => {
  const ref = new T.MeshPhysicalMaterial({ reflectivity: 0.35, sheen: 0.75 });
  const actual = new MeshPhysicalMaterial({ reflectivity: 0.35, sheen: 0.75 });
  expect(actual.ior).toBe(ref.ior);
  for (const channel of [
    "emissive",
    "specularColor",
    "sheenColor",
    "attenuationColor",
  ]) {
    actual[channel] = new Color().set(0.125, 0.25, 0.5);
    ref[channel] = new T.Color().set(0.125, 0.25, 0.5);
  }
  const copy = new MeshPhysicalMaterial();
  expect(copy.copy(actual)).toBe(copy);
  actual.emissive.setHex(0);
  compareJson(copy, ref);
  expect(copy.native.emissive).toEqual(ref.emissive.toArray());
  expect(copy.native.specularColor).toEqual(ref.specularColor.toArray());
  expect(copy.native.attenuationColor).toEqual(ref.attenuationColor.toArray());
  expect(() => new MeshPhysicalMaterial({ thickness: -2 })).toThrow();
  expect(() => new MeshStandardMaterial({ roughness: NaN })).toThrow();
  for (const item of [copy, actual, ref]) item.dispose();
});
