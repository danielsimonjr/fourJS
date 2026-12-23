import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  ShaderStructType,
  shaderFn,
  shaderMemberNode,
} from "@fourjs/materials";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";

it("resolves a typed storage row through a function and isolates writes to its local copy", () => {
  const fields = { rgb: "vec3", weight: "float" };
  const rows = [
    { rgb: [1, 0, 0.5], weight: 0.25 },
    { rgb: [0, 1, 0.25], weight: 0.5 },
  ];
  const layout = new ShaderStructType(fields);
  const packed = layout.pack(rows);
  expect(layout.byteStride).toBe(16); // four floats, as in an r187 StructTypeNode
  // The r187 kernel reads a storage row into a local, then writes the local:
  //   temp = inputs.value[ localId.x ]; before = temp.weight; temp.weight = 0.75;
  //   vec4<f32>( temp.rgb.x, inputs.value[ localId.x ].weight, before,
  //     readWeight( temp ) )
  // Native graphs retain the layout on each value and lower function
  // arguments inline. Evaluate the same reads on a fixed table.
  const graph = new ShaderGraphBuilder("screen");
  const records = rows.map((row) => layout.create(graph, row));
  const index = graph.attribute("uv").swizzle("x");
  const local = layout.element(graph, records, index);
  expect(local.type).toBe(layout);
  // The member layout r187 registers for the storage row.
  const members = [
    { name: "rgb", type: "vec3" },
    { name: "weight", type: "float" },
  ];
  expect(local.type.members.map(({ name, type }) => ({ name, type }))).toEqual(
    members,
  );
  for (const { name, type } of members) {
    expect(graph.typeOf(shaderMemberNode(local, name))).toBe(type);
  }
  const read = (row) => shaderFn(graph, () => shaderMemberNode(row, "weight"));
  const previous = read(local);
  local.assign("weight", 0.75);
  graph.output.color = graph.vec4(
    local.get("rgb").swizzle("x"),
    read(layout.element(graph, records, index)),
    previous,
    read(local),
  );
  const result = graph.graph();
  for (const [lane, row] of rows.entries()) {
    expect(evaluateScreenGraph(result, { uv: [lane, 0] })).toEqual([
      row.rgb[0],
      row.weight,
      row.weight,
      0.75,
    ]);
  }
  expect(Array.from(new Float32Array(packed))).toEqual(
    rows.flatMap((row) => [...row.rgb, row.weight]),
  );
});
