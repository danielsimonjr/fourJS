import { expect, it } from "vitest";
import {
  BufferAttribute,
  MaterialReferenceNode,
  Matrix3,
  Matrix4,
  NodeBuilder,
  NodeFrame,
  ReferenceAttributeNode,
  ReferenceBaseNode,
  ReferenceNode,
  RendererReferenceNode,
  UniformArrayNode,
  UniformGroupNode,
  UniformNode,
  UserDataNode,
  Vector3,
} from "three/webgpu";
import {
  MaterialUniformGroup,
  NodeMaterialBuilder,
  ShaderReferenceNode,
  ShaderUniformArray,
  shaderReference,
} from "@fourjs/materials";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

function builder(object = null) {
  const b = new NodeBuilder(
    object,
    { debug: { diagnostics: {} }, backend: { isWebGLBackend: true } },
    null,
  );
  b.setShaderStage("fragment");
  return b;
}

it("follows live reference changes through r187 uniform creation, grouping and draw updates", () =>
  withObservedMethods(
    {
      InputNode: "getInputType",
      Node: "deserialize getSerializeChildren serialize",
      NodeBuilder: "getUniformFromNode",
      ReferenceBaseNode:
        "generateNodeType getValueFromReference isCacheable setGroup setNodeType setup update updateReference updateValue",
      ReferenceNode:
        "generateNodeType getValueFromReference isCacheable setGroup setName setNodeType setup update updateReference updateValue",
      UniformGroupNode: "deserialize isCacheable serialize update",
      UniformNode:
        "generate getGroup getInputType getSharedNode getUniformHash setGroup setName",
    },
    () => {
      const target = { nested: { tint: new Vector3(1, 2, 3) } };
      const group = new UniformGroupNode("shared", true);
      const native = new NodeMaterialBuilder();
      const ref = shaderReference(native, "nested.tint", "vec3", target);
      native.output.color = native.vec4(ref.node, 1);
      const material = native.build();
      const values = new MaterialUniformGroup().add(
        ref.name,
        "vec3",
        ref.read(),
      );
      values.bind(material);
      const a = new ReferenceBaseNode("nested.tint", "vec3", target);
      const b = new ReferenceNode("nested.tint", "vec3", target);
      b.setName(ref.name);
      for (const source of [a, b]) {
        const three = builder();
        expect(source.setGroup(group)).toBe(source);
        expect(source.updateReference({ object: {} })).toBe(target);
        source.setNodeType("vec3");
        expect(source.isCacheable(three)).toBe(false);
        expect(source.generateNodeType(three)).toBe(native.typeOf(ref.node));
        const slot = source.setup(three);
        expect(slot.getGroup()).toBe(group);
        expect(slot.getInputType(three)).toBe(native.typeOf(ref.node));
        expect(slot.getSharedNode(three)).toBe(slot);
        expect(three.getNodeFromHash(slot.getUniformHash(three))).toBe(slot);
        if (source === b) expect(slot.name).toBe(ref.name);
        for (const tint of [new Vector3(1, 2, 3), new Vector3(4, 5, 6)]) {
          target.nested.tint = tint;
          source.update();
          values.set(ref.name, ref.read());
          expect([...material.getUniform(ref.name)]).toEqual(
            slot.value.toArray(),
          );
          expect(source.getValueFromReference()).toBe(tint);
        }
        expect(three.flowStagesNode(source, "vec3").result).toBe(
          slot.name || "nodeUniform0",
        );
      }
      const version = group.version;
      group.update();
      expect(group.version).toBe(version + 1);
      const data = {};
      group.serialize(data);
      const restored = new UniformGroupNode();
      restored.deserialize(data);
      expect(restored.isCacheable()).toBe(false);
      expect([restored.name, restored.shared, restored.version]).toEqual([
        group.name,
        group.shared,
        group.version,
      ]);
      values.dispose();
      material.dispose();
    },
  ));

it("matches reference arrays and typed element access without copying GPU padding", () =>
  withObservedMethods(
    {
      ArrayElementNode: "generate isCacheable",
      BufferNode: "getInputType",
      Node: "getUpdateType onUpdate",
      ReferenceBaseNode: "element",
      ReferenceElementNode: "generate generateNodeType",
      ReferenceNode: "element",
      UniformArrayNode:
        "generateNodeType getElementType getPaddedType onUpdate setup update updateBuffer",
      UniformNode: "onUpdate",
    },
    () => {
      const object = { weights: [0.125, 0.25, 0.5] };
      const values = new ShaderReferenceNode("weights", "float", object);
      const native = new ShaderUniformArray("weights", "float", 3);
      const b = new NodeMaterialBuilder();
      const read = native.element(b, 1);
      for (const source of [
        new ReferenceNode("weights", "float", object),
        new ReferenceBaseNode("weights", "float", object),
      ]) {
        const three = builder();
        source.updateValue();
        expect(source.node.array).toEqual(values.read());
        const element = source.element(1);
        expect(element.generateNodeType()).toBe(b.typeOf(read));
        expect(three.flowStagesNode(element, "float").result).toMatch(
          /\[ 1u \]/,
        );
        expect(native.bindings(values.read()).weights_1).toEqual([
          source.node.array[1],
        ]);
      }

      const points = [new Vector3(1, 2, 3), new Vector3(4, 5, 6)];
      const array = new UniformArrayNode(points, "vec3");
      const three = builder();
      const reference = new ShaderReferenceNode("points", "vec3", { points });
      const packed = new ShaderUniformArray("points", "vec3", 2);
      array.setup(three);
      expect(array.getElementType()).toBe(packed.type);
      expect(array.generateNodeType(three)).toBe(array.getPaddedType(three));
      expect(array.getPaddedType(three)).toBe("vec4");
      function check() {
        const native = packed.bindings(reference.read());
        for (let i = 0; i < points.length; i++)
          expect(native["points_" + i]).toEqual([
            ...array.value.slice(i * 4, i * 4 + 3),
          ]);
      }
      check();
      points[0].set(7, 8, 9);
      array.updateBuffer();
      check();
      points[0].x = 10;
      array.update();
      check();
      array.onUpdate(({ frameId }) => {
        points[1].x = frameId;
      }, "frame");
      const frame = new NodeFrame();
      frame.frameId = 11;
      frame.updateNode(array);
      check();
      expect(array.value[4]).toBe(11);
    },
  ));

it("reads matrix references in column-major order and follows replacements", () => {
  const target = { basis: new Matrix3().set(1, 2, 3, 4, 5, 6, 7, 8, 9) };
  const ref = new ShaderReferenceNode("basis", "mat3", target);
  const three = new ReferenceNode("basis", "mat3", target);
  const uniform = three.setup(builder());
  const first = ref.read();
  expect(first).toEqual(uniform.value.elements);
  target.basis = new Matrix3();
  three.updateValue();
  expect(ref.read()).toEqual(uniform.value.elements);
  expect(first).not.toEqual(ref.read());
  const array = new UniformArrayNode([target.basis], "mat3");
  array.setup(builder());
  const flat = new ShaderReferenceNode("basis", "mat3", {
    basis: array.array,
  }).read();
  expect(flat).toEqual(
    [...array.value].filter((_, i) => i < 12 && i % 4 !== 3),
  );
  for (const value of [new Matrix4(), { elements: [0] }, { elements: null }]) {
    ref.updateReference({ basis: value });
    expect(() => ref.read()).toThrow(/matrix width/);
  }
  ref.updateReference({ basis: [[1, 2, 3]] });
  expect(() => ref.read()).toThrow(/array element/);
});

it("matches object-dependent references, attribute inference and shared uniform update timing", () =>
  withObservedMethods(
    {
      MaterialReferenceNode: "updateReference",
      NodeBuilder: "getTypeFromArray getTypeFromAttribute",
      ReferenceAttributeNode:
        "generateNodeType getAttribute getValueFromReference setup",
      RendererReferenceNode: "updateReference",
      UserDataNode: "updateReference",
    },
    () => {
      const state = {
        material: { value: 1 },
        renderer: { value: 2 },
        object: {
          userData: { value: 3 },
          geometry: {
            tint: new BufferAttribute(new Float32Array([0.25, 0.5, 1]), 3),
          },
        },
      };
      const reference = new ShaderReferenceNode("value", "float");
      for (const [node, target] of [
        [new MaterialReferenceNode("value", "float"), state.material],
        [new RendererReferenceNode("value", "float"), state.renderer],
        [new UserDataNode("value", "float"), state.object.userData],
      ]) {
        expect(node.updateReference(state)).toBe(
          reference.updateReference(target),
        );
        expect(node.setup().value).toBe(reference.read());
      }
      const three = builder(state.object);
      const attribute = new ReferenceAttributeNode("geometry.tint");
      const builderNative = new NodeMaterialBuilder();
      const native = builderNative.customAttribute("tint", "vec3");
      expect(attribute.getValueFromReference(state.object)).toBe(
        state.object.geometry.tint,
      );
      expect(attribute.getAttribute(state.object)).toBe(
        state.object.geometry.tint,
      );
      expect(attribute.generateNodeType(three)).toBe(
        builderNative.typeOf(native),
      );
      expect(attribute.setup(three).bufferType).toBe(
        builderNative.typeOf(native),
      );
      const group = new UniformGroupNode("frame");
      const uniform = new UniformNode(0, "float");
      uniform.setName("value").setGroup(group);
      expect(uniform.getGroup()).toBe(group);
      uniform.onUpdate(() => reference.read(), "object");
      const frame = new NodeFrame();
      for (const target of [state.renderer, state.material]) {
        reference.updateReference(target);
        frame.updateNode(uniform);
        expect(uniform.value).toBe(target.value);
      }
    },
  ));
