import { expect, it } from "vitest";
import * as W from "three/webgpu";
import { vec3 } from "three/tsl";
import {
  NodeMaterialBuilder,
  ShaderStorageBuffer,
  StandardMaterial,
  StencilState,
  cloneNodeMaterial,
} from "../src/index.js";

it("copies r187 node render state while retaining the shared graph", () => {
  const ref = new W.NodeMaterial();
  ref.colorNode = vec3(0.2, 0.4, 1);
  ref.opacity = 0.45;
  ref.stencilWrite = true;
  ref.stencilRef = 9;
  const copy = new W.NodeMaterial();
  copy.copy(ref);
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(0.2, 0.4, 1, 1);
  const source = builder.build({
    opacity: 0.45,
    stencil: new StencilState({ ref: 9 }),
  });
  const actual = cloneNodeMaterial(source);
  const key = ref.customProgramCacheKey();
  ref.opacity = source.opacity = 0.1;
  ref.stencilRef = source.stencil.ref = 2;
  expect(actual.opacity).toBe(copy.opacity);
  expect(actual.stencil.ref).toBe(copy.stencilRef);
  expect(actual.id).not.toBe(source.id);
  expect(actual.graph === source.graph).toBe(copy.colorNode === ref.colorNode);
  expect(actual.graph === source.graph).toBe(
    ref.customProgramCacheKey() === key,
  );
  for (const value of [copy, ref, source, actual]) value.dispose();
  expect(() => cloneNodeMaterial(source)).toThrow(/disposed/);
});

it("isolates per-instance uniform data and borrows textures across clones", () => {
  const root = new W.NodeMaterial();
  root.colorNode = vec3(1);
  root.userData.tint = new W.Vector4(1, 0.5, 0.25, 1);
  root.userData.map = new W.Texture();
  const first = new W.NodeMaterialInstance(root);
  const copy = new W.NodeMaterialInstance(root);
  copy.copy(first);
  const clone = first.clone();
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder
    .uniform("tint", "vec4")
    .multiply(builder.sampler("image", builder.uv()))
    .add(builder.storage("words", "vec4", 2, 1));
  const source = builder.build();
  const live = new Float32Array([1, 0.5, 0.25, 1]);
  source.bindUniformStorage("tint", live);
  const map = {
    id: "map",
    width: 1,
    height: 1,
    version: 0,
    disposed: false,
    data: new Uint8Array(4),
  };
  const storage = new ShaderStorageBuffer("vec4", 2);
  source.setTexture("image", map).setStorage("words", storage);
  const actual = cloneNodeMaterial(source);
  const second = cloneNodeMaterial(actual);
  first.userData.tint.x = live[0] = 0;
  source.setTexture("image", null).setStorage("words", null);
  for (const [material, ref] of [
    [actual, copy],
    [second, clone],
  ]) {
    expect(Array.from(material.getUniform("tint"))).toEqual(
      ref.userData.tint.toArray(),
    );
    expect(material.getTexture("image") === map).toBe(
      ref.userData.map === root.userData.map,
    );
    expect(material.getStorage("words")).toBe(storage);
    expect(material.graph === source.graph).toBe(
      ref.nodeMaterial === first.nodeMaterial,
    );
  }
  expect(copy.customProgramCacheKey()).toBe(first.customProgramCacheKey());
  actual.getUniform("tint")[0] = 0.125;
  expect(second.getUniform("tint")[0]).toBe(1);
  live[0] = NaN;
  expect(() => cloneNodeMaterial(source)).toThrow(/finite/);
  for (const value of [copy, clone, first, root, source, actual, second])
    value.dispose();
  expect(storage.disposed).toBe(false);
  storage.dispose();
  root.userData.map.dispose();
});

it("seeds omitted standard properties without overwriting authored ones", () => {
  const ref = new W.NodeMaterial();
  ref.roughness = 0.3;
  const defaults = new W.MeshStandardMaterial();
  ref.setDefaultValues(defaults);
  const native = new StandardMaterial({ roughness: 0.3 });
  defaults.color.setHex(0);
  expect(native.metalness).toBe(ref.metalness);
  expect(native.roughness).toBe(ref.roughness);
  expect(native.baseColor.slice(0, 3)).toEqual(ref.color.toArray());
  defaults.dispose();
  ref.dispose();
  native.dispose();
});
