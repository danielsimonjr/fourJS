import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderStorageBuffer,
  StandardMaterial,
  StencilState,
  cloneNodeMaterial,
} from "../src/index.js";

it("copies r187 node render state while retaining the shared graph", () => {
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(0.2, 0.4, 1, 1);
  const source = builder.build({
    opacity: 0.45,
    stencil: new StencilState({ ref: 9 }),
  });
  const actual = cloneNodeMaterial(source);
  source.opacity = 0.1;
  source.stencil.ref = 2;
  // NodeMaterial.copy in three r187 keeps the copied values, the shared
  // color node and the program cache key.
  expect(actual.opacity).toBe(0.45);
  expect(actual.stencil.ref).toBe(9);
  expect(actual.id).not.toBe(source.id);
  expect(actual.graph).toBe(source.graph);
  for (const value of [source, actual]) value.dispose();
  expect(() => cloneNodeMaterial(source)).toThrow(/disposed/);
});

it("isolates per-instance uniform data and borrows textures across clones", () => {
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
  live[0] = 0;
  source.setTexture("image", null).setStorage("words", null);
  // A copied and a cloned NodeMaterialInstance in three r187 keep the tint
  // from before the edit, borrow the same map and share the node material.
  for (const material of [actual, second]) {
    expect(Array.from(material.getUniform("tint"))).toEqual([1, 0.5, 0.25, 1]);
    expect(material.getTexture("image")).toBe(map);
    expect(material.getStorage("words")).toBe(storage);
    expect(material.graph).toBe(source.graph);
  }
  actual.getUniform("tint")[0] = 0.125;
  expect(second.getUniform("tint")[0]).toBe(1);
  live[0] = NaN;
  expect(() => cloneNodeMaterial(source)).toThrow(/finite/);
  for (const value of [source, actual, second]) value.dispose();
  expect(storage.disposed).toBe(false);
  storage.dispose();
});

it("seeds omitted standard properties without overwriting authored ones", () => {
  const native = new StandardMaterial({ roughness: 0.3 });
  // NodeMaterial.setDefaultValues(new MeshStandardMaterial()) in three r187
  expect(native.metalness).toBe(0);
  expect(native.roughness).toBe(0.3);
  expect(native.baseColor.slice(0, 3)).toEqual([1, 1, 1]);
  native.dispose();
});
