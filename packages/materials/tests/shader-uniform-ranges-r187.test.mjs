import { expect, it } from "vitest";
import * as T from "three/webgpu";
import NodeUniformBuffer from "three/src/renderers/common/nodes/NodeUniformBuffer.js";
import WebGPUBindingUtils from "three/src/renderers/webgpu/utils/WebGPUBindingUtils.js";
import { ShaderUniformArray, NodeMaterialBuilder } from "../src/index.js";

function palette() {
  const builder = new NodeMaterialBuilder();
  const array = new ShaderUniformArray("palette", "vec4", 3);
  builder.output.color = array.element(
    builder,
    builder.uniform("index", "float"),
  );
  const material = builder.build();
  const values = () =>
    [0, 1, 2].flatMap((i) => [...material.getUniform("palette_" + i)]);
  return { array, material, values };
}

it("edits only the component spans selected by r187 uniform buffer writes", () => {
  const source = Float32Array.from({ length: 12 }, (_, i) => i + 1);
  const node = new T.BufferNode(source, "vec4", 3);
  const binding = new NodeUniformBuffer(node);
  // Apply r187's byte offsets and source element counts to a CPU mirror.
  const target = new Float32Array(source.length);
  const queue = {
    writeBuffer(buffer, offset, data, start, size = data.length) {
      buffer.set(
        data.subarray(start, start + size),
        offset / data.BYTES_PER_ELEMENT,
      );
    },
  };
  const uploads = new WebGPUBindingUtils({
    device: { queue },
    get: () => ({ buffer: target }),
  });
  const { array, material, values } = palette();
  const ranges = array.updateRanges;
  for (const [start, count] of [
    [1, 2],
    [3, 2],
    [10, 1],
  ]) {
    node.addUpdateRange(start, count);
    array.addUpdateRange(start, count);
  }
  expect(ranges).toEqual(node.updateRanges);
  expect(array.bindings(source).palette_0).toEqual([1, 2, 3, 4]);
  uploads.updateBinding(binding);
  array.set(material, source);
  expect(values()).toEqual([...target]);
  expect(values()).toEqual([0, 2, 3, 4, 5, 0, 0, 0, 0, 0, 11, 0]);
  node.clearUpdateRanges();
  expect(array.updateRanges).toBe(ranges);
  expect(ranges).toEqual(node.updateRanges);
  array.addUpdateRange(7, 1);
  array.clearUpdateRanges();
  uploads.updateBinding(binding);
  array.set(material, source);
  expect(values()).toEqual([...target]);
  material.dispose();
});

it("rejects invalid spans, preserves pending edits on failure and ignores unselected components", () => {
  const { array, material, values } = palette();
  for (const [start, count] of [
    [-1, 1],
    [1, -1],
    [1.5, 1],
    [1, 1.2],
    [10, 3],
  ])
    expect(() => array.addUpdateRange(start, count)).toThrow(/range/);
  const data = Array(12).fill(NaN);
  data[3] = 1;
  array.addUpdateRange(3, 1);
  array.addUpdateRange(8, 1);
  expect(() => array.set(material, data)).toThrow(/finite/);
  expect(array.updateRanges).toHaveLength(2);
  expect(values()).toEqual(Array(12).fill(0));
  data[8] = 7;
  array.set(material, data);
  expect(values()).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 7, 0, 0, 0]);
  array.addUpdateRange(12, 0);
  array.set(material, data);
  expect(array.updateRanges).toEqual([]);
  material.dispose();
});

it("preserves both halves of untouched signed integer lanes across overlapping patches", () => {
  const b = new NodeMaterialBuilder();
  const table = new ShaderUniformArray("coords", "ivec2", 2);
  const point = table.element(b, b.uniform("slot", "float"));
  b.output.color = b.vec4(b.packed("ivec2ToFloat", point), 0, 1);
  const material = b.build();
  table.set(material, [-1, 0, 0, 0x12345678]);
  table.addUpdateRange(2, 1);
  table.addUpdateRange(1, 2);
  expect(() => table.set(material, [0, -2, 2147483648, 0])).toThrow(/range/);
  table.set(material, [0, -2, -2147483648, 0]);
  expect([...material.getUniform("coords_0")]).toEqual([65535, 65534]);
  expect([...material.getUniform("coords_hi0")]).toEqual([65535, 65535]);
  expect([...material.getUniform("coords_1")]).toEqual([0, 0x5678]);
  expect([...material.getUniform("coords_hi1")]).toEqual([32768, 0x1234]);
  material.dispose();
});

it("updates one unsigned lane with the highest 32-bit value", () => {
  const b = new NodeMaterialBuilder();
  const table = new ShaderUniformArray("ids", "uint", 2);
  const id = table.element(b, b.uniform("slot", "float"));
  b.output.color = b.vec4(b.packed("uintToFloat", id), 0, 0, 1);
  const material = b.build();
  table.addUpdateRange(1, 1);
  table.set(material, [-1, 0xffffffff]);
  expect([...material.getUniform("ids_0")]).toEqual([0]);
  expect([...material.getUniform("ids_1")]).toEqual([65535]);
  expect([...material.getUniform("ids_hi1")]).toEqual([65535]);
  material.dispose();
});
