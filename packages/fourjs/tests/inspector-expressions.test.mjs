import { expect, it } from "vitest";
import { NodeMaterialBuilder, ShaderStorageBuffer } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { createInspectorExpression } from "../src/inspector-expression.js";

it("copies only selected dependencies and refreshes uniforms and substitute texture bindings", () => {
  const texture = () =>
    new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const first = texture(),
    second = texture(),
    b = new NodeMaterialBuilder();
  const selected = b
    .texture(first)
    .swizzle("x")
    .multiply(b.uniform("gain", "float"));
  b.output.color = b.vec4(selected, b.uniform("extra", "float"), 0, 1);
  const source = b.build({ uniforms: { gain: 0.25, extra: 1 } }),
    graph = source.graph;
  const preview = createInspectorExpression(source, selected.nodeId, (v) =>
    v.multiply(0.5),
  );
  try {
    expect(preview.material.reflection.uniforms).toEqual([
      { name: "gain", type: "float" },
    ]);
    expect(preview.material.getUniform("gain")[0]).toBe(0.25);
    expect(preview.material.getTexture("texture0")).toBe(first);
    source.setUniform("gain", 0.75).setTexture("texture0", second);
    preview.sync();
    expect(preview.material.getUniform("gain")[0]).toBe(0.75);
    expect(preview.material.getTexture("texture0")).toBe(second);
    expect(source.graph).toBe(graph);
    expect(source.getUniform("extra")[0]).toBe(1);
    source.dispose();
    expect(() => preview.sync()).toThrow(/disposed/);
  } finally {
    preview.material.dispose();
    source.dispose();
    expect([first.disposed, second.disposed]).toEqual([false, false]);
    first.dispose();
    second.dispose();
  }
});

it("presents scalar and vector values as opaque colors and rejects invalid or unbound projections", () => {
  const b = new NodeMaterialBuilder();
  const selected = [
    b.constant(1),
    b.constant([1, 2]),
    b.constant([1, 2, 3]),
    b.constant([1, 2, 3, 4]),
    b.integer("int", -1),
    b.integer("uvec2", [1, 2]),
    b.integer("ivec4", [1, 2, 3, 4]),
  ];
  const matrix = b.mat2(1),
    unreachable = b.uniform("unbound", "float");
  b.output.color = b.vec4(1, 0, 0, 1);
  const owner = b.build();
  try {
    for (const value of selected) {
      const result = createInspectorExpression(owner, value.nodeId);
      expect(
        result.material.graph.nodes[result.material.graph.color].type,
      ).toBe("vec4");
      result.material.dispose();
    }
    expect(() => createInspectorExpression(owner, matrix.nodeId)).toThrow(
      /scalar or a vector/,
    );
    expect(() => createInspectorExpression(owner, unreachable.nodeId)).toThrow(
      /no uniform/,
    );
    expect(() => createInspectorExpression(owner, -1)).toThrow(/Select a node/);
    expect(() =>
      createInspectorExpression(owner, selected[0].nodeId, () => b.constant(1)),
    ).toThrow(/different builder/);
    const det = createInspectorExpression(owner, matrix.nodeId, (v) =>
      v.determinant(),
    );
    det.material.dispose();
  } finally {
    owner.dispose();
  }
});

it("retains active defines and follows storage-buffer replacements without owning either buffer", () => {
  const b = new NodeMaterialBuilder().define("useValues");
  const value = b.select(
    "useValues",
    b.storage("words", "float", 2, 0),
    b.uniform("inactive", "float"),
  );
  b.output.color = b.vec4(value, 0, 0, 1);
  const owner = b.build(),
    a = new ShaderStorageBuffer("float", 2),
    next = new ShaderStorageBuffer("float", 2);
  owner.setStorage("words", a);
  const preview = createInspectorExpression(owner, value.nodeId);
  try {
    expect(preview.material.reflection.uniforms).toEqual([]);
    expect(preview.material.getStorage("words")).toBe(a);
    owner.setStorage("words", next);
    preview.sync();
    expect(preview.material.getStorage("words")).toBe(next);
  } finally {
    preview.material.dispose();
    owner.dispose();
    expect([a.disposed, next.disposed]).toEqual([false, false]);
    a.dispose();
    next.dispose();
  }
});
