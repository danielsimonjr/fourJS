import { expect, it } from "vitest";
import {
  liveMaterialCount,
  ShadowMaterial as NativeShadow,
} from "@fourjs/materials";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { ShadowMaterial as WebGPUShadow } from "../src/compat/webgpu.js";

const receiver = recorded(new URL("./three-material.test.ts", import.meta.url))(
  "shadow catcher",
);
const surface = recorded(
  new URL("./r187-surface-import.test.mjs", import.meta.url),
)("ShadowMaterial state");

it.each([
  [receiver.document, receiver.color],
  [surface.json, surface.color],
])(
  "round trips the recorded r187 catcher JSON and its working-space tint",
  (document, color) => {
    const before = liveMaterialCount();
    const material = new F.MaterialLoader().parse(document);
    expect(material).toBeInstanceOf(F.ShadowMaterial);
    expect(material).toBeInstanceOf(F.Material);
    expect(material).toBeInstanceOf(WebGPUShadow);
    expect(material.isShadowMaterial).toBe(true);
    expect(material.native).toBeInstanceOf(NativeShadow);
    expect(material.native.shadowOnly).toBe(true);
    expect(material.native.opacity).toBe(document.opacity);
    expect(material.native.transparent).toBe(document.transparent);
    expect(material.native.depthWrite).toBe(document.depthWrite);
    color.forEach((v, i) => expect(material.native.color[i]).toBeCloseTo(v, 7));
    expect(material.toJSON()).toEqual(document);
    material.dispose();
    expect(liveMaterialCount()).toBe(before);
  },
);

it("keeps black transparent defaults and updates retained meshes without sharing colors across copies", () => {
  const before = liveMaterialCount();
  const material = F.MaterialLoader.createMaterialFromType("ShadowMaterial");
  const mesh = new F.Mesh(new F.PlaneGeometry(2, 2), material);
  const retained = mesh.native.material;
  expect(retained.color).toEqual([0, 0, 0, 1]);
  expect(retained.blendMode).toBe("source-over");
  expect(retained.depthWrite).toBe(true);
  expect(retained.transparent).toBe(true);
  expect(material.color.getHex()).toBe(0);
  const tint = new F.Color(0.25, 0.5, 0.75);
  material.color = tint;
  tint.r = 0;
  material.color.g = 0.2;
  material.opacity = 0.35;
  expect(material.native).toBe(retained);
  expect(retained.color).toEqual([0.25, 0.2, 0.75, 1]);
  expect(retained.opacity).toBe(0.35);
  material.setValues({
    color: 0xff8800,
    depthWrite: false,
    userData: { tag: { value: 4 } },
  });
  const clone = material.clone(),
    copy = new F.ShadowMaterial().copy(material);
  material.color.setHex(0x223344);
  for (const surface of [clone, copy]) {
    expect(surface.uuid).not.toBe(material.uuid);
    expect(surface.color).not.toBe(material.color);
    expect(surface.color.getHex()).toBe(0xff8800);
    expect(surface.userData.tag).not.toBe(material.userData.tag);
    expect(surface.native.depthWrite).toBe(false);
    expect(surface.native).not.toBe(retained);
    surface.dispose();
  }
  mesh.native.dispose();
  mesh.geometry.dispose();
  material.dispose();
  expect(retained.disposed).toBe(true);
  expect(liveMaterialCount()).toBe(before);
});

it("preserves one shared receiver, draw settings and per-mesh receiveShadow flags in ObjectLoader", () => {
  const before = liveMaterialCount();
  const scene = new F.Scene();
  const material = new F.ShadowMaterial({
    color: 0x4884cb,
    side: F.DoubleSide,
    opacity: 0.5,
    depthWrite: false,
  });
  const geometry = new F.PlaneGeometry(2, 2);
  const a = new F.Mesh(geometry, material);
  a.receiveShadow = true;
  const b = new F.Mesh(geometry, material);
  scene.add(a, b);
  const json = scene.toJSON();
  expect(json.materials).toHaveLength(1);
  const copy = new F.ObjectLoader().parse(json);
  const [x, y] = copy.children;
  expect(x.receiveShadow).toBe(true);
  expect(y.receiveShadow).toBe(false);
  expect(x.material).toBe(y.material);
  expect(x.material.native).toBeInstanceOf(NativeShadow);
  expect(x.material.native.side).toBe("double");
  expect(x.material.toJSON()).toEqual(material.toJSON());
  for (const mesh of [a, b, x, y]) mesh.native.dispose();
  geometry.dispose();
  x.geometry.dispose();
  material.dispose();
  x.material.dispose();
  expect(liveMaterialCount()).toBe(before);
});

it("rejects unsupported receiver bindings and invalid state without leaking surfaces", () => {
  const before = liveMaterialCount();
  const loader = new F.MaterialLoader();
  for (const settings of [
    { map: "invalid" },
    { alphaMap: "invalid" },
    { alphaTest: 0.5 },
    { vertexColors: true },
    { fog: false },
    { opacity: Infinity },
  ]) {
    expect(() =>
      loader.parse({ type: "ShadowMaterial", ...settings }),
    ).toThrow();
    expect(() => new F.ShadowMaterial(settings)).toThrow();
  }
  expect(liveMaterialCount()).toBe(before);
});
