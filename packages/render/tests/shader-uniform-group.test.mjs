import { expect, it } from "vitest";
import { MaterialUniformGroup, NodeMaterialBuilder } from "@fourjs/materials";
import UniformGroupNode from "three/src/nodes/core/UniformGroupNode.js";
import NodeManager from "three/src/renderers/common/nodes/NodeManager.js";
import { ShaderUniformGroup, withShaderFrame } from "../src/index.js";

function material() {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(b.uniform("gain", "float"), 0, 0, 1);
  return b.build();
}

it("samples the same values as r187 group versions and per-binding refreshes", () => {
  for (const frequency of ["manual", "object", "render", "frame"]) {
    for (const shared of [false, true]) {
      const values = new MaterialUniformGroup().add("gain", "float", 0);
      const group = new ShaderUniformGroup(values, frequency, shared);
      const reference = new UniformGroupNode(
        "test",
        shared,
        1,
        frequency === "manual" ? null : frequency,
      );
      const manager = new NodeManager(null, null),
        nodeFrame = manager.nodeFrame;
      const materials = [material(), material()];
      const objects = [{}, {}, {}],
        renderer = {};
      // Two objects use the first material. A third uses a second material.
      const bindings = objects.map(() => ({ groupNode: reference }));
      let value = 0;
      try {
        for (let frame = 1; frame <= 2; frame++) {
          nodeFrame.frameId++;
          withShaderFrame(renderer, () => {
            for (let pass = 0; pass < 2; pass++) {
              nodeFrame.renderId++;
              for (const index of [0, 1, 2, 0]) {
                value++;
                if (value === 7) {
                  group.invalidate();
                  reference.needsUpdate = true;
                }
                values.set("gain", value);
                const m = materials[index === 2 ? 1 : 0];
                group.update({
                  renderer,
                  frameId: nodeFrame.renderId,
                  object: objects[index],
                  item: { material: m },
                });
                nodeFrame.updateNode(reference);
                const binding = bindings[shared ? 0 : index];
                if (manager.updateGroup(binding)) binding.value = value;
                expect(
                  m.getUniform("gain")[0],
                  [frequency, shared, value].join(" "),
                ).toBe(binding.value);
              }
            }
          });
        }
      } finally {
        values.dispose();
        for (const m of materials) m.dispose();
      }
    }
  }
});

it("isolates renderers, preserves nested frame boundaries and releases a throwing frame", () => {
  const source = new MaterialUniformGroup().add("gain", "float", 1);
  const group = new ShaderUniformGroup(source, "frame"),
    m = material();
  const a = {},
    b = {},
    object = {};
  let call = 0;
  const sample = (renderer) => {
    group.update({ renderer, object, frameId: ++call, item: { material: m } });
    return m.getUniform("gain")[0];
  };
  try {
    expect(() =>
      withShaderFrame(a, () => {
        expect(sample(a)).toBe(1);
        source.set("gain", 2);
        expect(withShaderFrame(a, () => sample(a))).toBe(1);
        expect(withShaderFrame(b, () => sample(b))).toBe(2);
        expect(sample(a)).toBe(1);
        throw new Error("aborted frame");
      }),
    ).toThrow("aborted frame");
    expect(sample(a)).toBe(2);
    source.set("gain", 3);
    expect(sample(a)).toBe(3);
  } finally {
    m.dispose();
    source.dispose();
  }
});

it("retains separate manual values for synthetic draw poses and independent materials", () => {
  const values = new MaterialUniformGroup().add("gain", "float", 1);
  const group = new ShaderUniformGroup(values);
  const renderer = {},
    left = {},
    right = {},
    a = material(),
    b = material();
  const sample = (worldMatrix, m) => {
    group.update({ renderer, frameId: 1, item: { worldMatrix, material: m } });
    return m.getUniform("gain")[0];
  };
  try {
    expect(withShaderFrame(null, () => sample(left, a))).toBe(1);
    values.set("gain", 2);
    expect(sample(right, a)).toBe(2);
    expect(sample(left, b)).toBe(2);
    expect(sample(left, a)).toBe(1);
    group.invalidate();
    expect(sample(left, a)).toBe(2);
  } finally {
    a.dispose();
    b.dispose();
    values.dispose();
  }
});
