import { expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import * as F from "../src/compat/three.js";
import * as GPU from "../src/compat/webgpu.js";

it("clones grouped cells and emits disposal without releasing borrowed entries", () => {
  const group = new F.UniformsGroup();
  expect(group).toBeInstanceOf(F.EventDispatcher);
  expect(group.usage).toBe(F.StaticDrawUsage);
  expect(group.isUniformsGroup).toBe(true);
  const offset = new F.Uniform(new F.Vector2(1, 3));
  const transforms = [
    new F.Uniform(new F.Matrix2(1, 2, 3, 4)),
    new F.Uniform(new F.Matrix4()),
  ];
  expect(offset.isUniform).toBe(true);
  group
    .add(offset)
    .add(transforms)
    .setName("motion")
    .setUsage(F.DynamicDrawUsage);
  const copy = group.clone();
  expect(copy).toMatchObject({ name: "motion", usage: F.DynamicDrawUsage });
  expect(copy.id).not.toBe(group.id);
  expect(copy.uniforms[1][0].value.elements).toEqual(
    transforms[0].value.elements,
  );
  copy.uniforms[1][0].value.identity();
  copy.uniforms[1][1].value.elements[15] = 2;
  copy.uniforms[0].value.x = 42;
  expect([...transforms[0].value.elements]).toEqual([1, 3, 2, 4]);
  expect(transforms[1].value.elements[15]).toBe(1);
  expect(offset.value.x).toBe(1);
  expect(group.remove(transforms).remove(transforms).uniforms).toEqual([
    offset,
  ]);
  expect(copy.copy(group).copy(copy).uniforms).toHaveLength(1);
  const events = [];
  group.addEventListener("dispose", (event) => events.push(event.target));
  expect(group.dispose()).toBe(group);
  expect(events).toEqual([group]);
  expect(offset.value.y).toBe(3);
  expect(GPU.UniformsGroup).toBe(F.UniformsGroup);
  const cloned = F.UniformsUtils.clone({ offset });
  expect(cloned.offset).toBeInstanceOf(F.Uniform);
  expect(cloned.offset.clone().value).not.toBe(offset.value);
});

it("shares a typed snapshot with native materials and releases bindings with the snapshot", () => {
  const gain = new F.Uniform(0.25);
  const tint = new F.Uniform(new F.Color(1, 0.5, 0.125));
  const group = new F.UniformsGroup().add([tint, gain]);
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(
    b.uniform("tint", "vec3").multiply(b.uniform("gain", "float")),
    1,
  );
  const material = b.build();
  const values = group.toMaterialGroup(["tint", "gain"]);
  try {
    gain.value = 0.75;
    tint.value.r = 0;
    values.bind(material);
    expect([...material.getUniform("tint")]).toEqual([1, 0.5, 0.125]);
    expect(material.getUniform("gain")[0]).toBe(0.25);
    values.set("gain", 1);
    expect(material.getUniform("gain")[0]).toBe(1);
    expect(gain.value).toBe(0.75);
    values.dispose();
    expect(material.getUniform("gain")[0]).toBe(1);
  } finally {
    values.dispose();
    material.dispose();
  }
});

it("covers the complete floating-point transport and rejects unusable declarations", () => {
  const group = new F.UniformsGroup().add(
    [
      new F.Vector2(),
      new F.Vector3(),
      new F.Vector4(),
      new F.Matrix2(),
      new F.Matrix3(),
      new F.Matrix4(),
    ].map((v) => new F.Uniform(v)),
  );
  expect(() => group.toMaterialGroup([])).toThrow(/one name/);
  expect(() => group.toMaterialGroup(Array(6).fill("a"))).toThrow(/duplicate/);
  group.toMaterialGroup(["a", "b", "c", "d", "e", "f"]).dispose();
  for (const value of [null, {}, Infinity, 1e80, "text"]) {
    expect(() =>
      new F.UniformsGroup().add(new F.Uniform(value)).toMaterialGroup(["x"]),
    ).toThrow();
  }
});

it("merges named uniforms by last declaration without mutating source templates", () => {
  const tag = {};
  const custom = {
    opacity: { value: 0.5, tag },
    weights: { value: new Float32Array([0.1]) },
    palette: { value: [new F.Color(0x00ff00)] },
  };
  const dict = F.UniformsUtils.merge([
    F.UniformsLib.common,
    F.UniformsLib.fog,
    F.UniformsLib.normalmap,
    custom,
  ]);
  expect(dict.opacity.value).toBe(0.5);
  expect(dict.opacity.tag).toBe(tag);
  expect(dict.fogNear.value).toBe(1);
  expect(dict.map.value).toBe(null);
  dict.weights.value[0] = 2;
  dict.palette.value[0].g = 0;
  dict.mapTransform.value.elements[0] = 2;
  dict.normalScale.value.x = 2;
  dict.diffuse.value.r = 0;
  expect(custom.palette.value[0].g).toBe(1);
  expect(custom.weights.value[0]).toBeCloseTo(0.1);
  expect(F.UniformsLib.common.mapTransform.value.elements[0]).toBe(1);
  expect(F.UniformsLib.normalmap.normalScale.value.x).toBe(1);
  expect(F.UniformsLib.common.diffuse.value.r).toBe(1);
  expect(F.UniformsUtils.merge([])).toEqual({});
  const safe = F.UniformsUtils.clone({ ["__proto__"]: { value: 42 } });
  expect(Object.getPrototypeOf(safe)).toBe(Object.prototype);
  expect(Object.hasOwn(safe, "__proto__")).toBe(true);
});

it("copies texture handles, drops renderer-owned targets and skips shadowed resources", () => {
  const texture = new F.DataTexture(new Uint8Array([1, 2, 3, 4]), 1, 1);
  const target = new F.WebGLRenderTarget(2, 2);
  const copy = F.UniformsUtils.clone({
    map: { value: texture },
    rendered: { value: target.texture },
  });
  try {
    expect(copy.map.value).toBeInstanceOf(F.DataTexture);
    expect(copy.map.value).not.toBe(texture);
    expect(copy.rendered.value).toBeNull();
    expect(
      F.UniformsUtils.merge([
        {
          map: {
            value: {
              clone() {
                throw new Error("unused");
              },
            },
          },
        },
        { map: { value: null } },
      ]).map.value,
    ).toBe(null);
  } finally {
    copy.map.value.dispose();
    target.dispose();
    texture.dispose();
  }
});
