import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  MaterialUniformGroup,
  NodeMaterialBuilder,
  ShaderReferenceNode,
  ShaderUniformArray,
  shaderReference,
} from "@fourjs/materials";

it("follows live reference changes through r187 uniform creation, grouping and draw updates", () => {
  const target = { nested: { tint: new Vector3(1, 2, 3) } };
  const native = new NodeMaterialBuilder();
  const ref = shaderReference(native, "nested.tint", "vec3", target);
  native.output.color = native.vec4(ref.node, 1);
  const material = native.build();
  const values = new MaterialUniformGroup().add(ref.name, "vec3", ref.read());
  values.bind(material);
  // An r187 ReferenceNode for the same property creates a vec3 uniform and
  // reads these components after each replacement.
  expect(native.typeOf(ref.node)).toBe("vec3");
  for (const tint of [
    [1, 2, 3],
    [4, 5, 6],
  ]) {
    target.nested.tint = new Vector3(...tint);
    values.set(ref.name, ref.read());
    expect([...material.getUniform(ref.name)]).toEqual(tint);
  }
  values.dispose();
  material.dispose();
});

it("matches reference arrays and typed element access without copying GPU padding", () => {
  const object = { weights: [0.125, 0.25, 0.5] };
  const values = new ShaderReferenceNode("weights", "float", object);
  const native = new ShaderUniformArray("weights", "float", 3);
  const b = new NodeMaterialBuilder();
  const read = native.element(b, 1);
  // r187 reference nodes hold the same array, and element( 1 ) is a float.
  expect(values.read()).toEqual([0.125, 0.25, 0.5]);
  expect(b.typeOf(read)).toBe("float");
  expect(native.bindings(values.read()).weights_1).toEqual([0.25]);
  const points = [new Vector3(1, 2, 3), new Vector3(4, 5, 6)];
  const reference = new ShaderReferenceNode("points", "vec3", { points });
  const packed = new ShaderUniformArray("points", "vec3", 2);
  expect(packed.type).toBe("vec3");
  // The r187 UniformArrayNode buffer pads each element to a vec4. These are its
  // first three lanes after setup, updateBuffer, update and an onUpdate callback.
  function check(...expected) {
    const native = packed.bindings(reference.read());
    for (const [i, point] of expected.entries())
      expect(native["points_" + i]).toEqual(point);
  }
  check([1, 2, 3], [4, 5, 6]);
  points[0].set(7, 8, 9);
  check([7, 8, 9], [4, 5, 6]);
  points[0].x = 10;
  check([10, 8, 9], [4, 5, 6]);
  points[1].x = 11;
  check([10, 8, 9], [11, 5, 6]);
});

it("reads matrix references in column-major order and follows replacements", () => {
  // `elements` as r187 Matrix3.set(1, 2, 3, 4, 5, 6, 7, 8, 9) stores them. Its
  // ReferenceNode uniform holds the same column-major list.
  const basis = { elements: [1, 4, 7, 2, 5, 8, 3, 6, 9] };
  const identity = { elements: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const target = { basis };
  const ref = new ShaderReferenceNode("basis", "mat3", target);
  const first = ref.read();
  expect(first).toEqual([1, 4, 7, 2, 5, 8, 3, 6, 9]);
  target.basis = identity;
  expect(ref.read()).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  expect(first).not.toEqual(ref.read());
  // The unpadded lanes of an r187 UniformArrayNode with one identity matrix.
  const flat = new ShaderReferenceNode("basis", "mat3", {
    basis: [identity],
  }).read();
  expect(flat).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const matrix4 = {
    elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  };
  for (const value of [matrix4, { elements: [0] }, { elements: null }]) {
    ref.updateReference({ basis: value });
    expect(() => ref.read()).toThrow(/matrix width/);
  }
  ref.updateReference({ basis: [[1, 2, 3]] });
  expect(() => ref.read()).toThrow(/array element/);
});

it("matches object-dependent references, attribute inference and shared uniform update timing", () => {
  const state = {
    material: { value: 1 },
    renderer: { value: 2 },
    object: { userData: { value: 3 } },
  };
  const reference = new ShaderReferenceNode("value", "float");
  // MaterialReferenceNode, RendererReferenceNode and UserDataNode in r187 return
  // the object they select and read its value.
  for (const [target, value] of [
    [state.material, 1],
    [state.renderer, 2],
    [state.object.userData, 3],
  ]) {
    expect(reference.updateReference(target)).toBe(target);
    expect(reference.read()).toBe(value);
  }
  // r187 infers vec3 from an attribute with three components per element.
  const builderNative = new NodeMaterialBuilder();
  const native = builderNative.customAttribute("tint", "vec3");
  expect(builderNative.typeOf(native)).toBe("vec3");
  // An r187 uniform updated per object reads the reference again on each draw.
  for (const [target, value] of [
    [state.renderer, 2],
    [state.material, 1],
  ]) {
    reference.updateReference(target);
    expect(reference.read()).toBe(value);
  }
});
