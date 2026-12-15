import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import {
  ShaderGraphBuilder,
  ShaderStructType,
  shaderFn,
  shaderMemberNode,
} from "@fourjs/materials";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";

it("resolves a typed storage row through a function and isolates writes to its local copy", () => {
  withObservedMethods(
    {
      MemberNode: "getScope",
      NodeBuilder: "getStructTypeNode",
      ParameterNode: "getMemberType",
      StorageArrayElementNode: "getMemberType",
      StorageBufferNode: "getMemberType",
      StructTypeNode: "generate isCacheable",
    },
    () => {
      const fields = { rgb: "vec3", weight: "float" };
      const rows = [
        { rgb: [1, 0, 0.5], weight: 0.25 },
        { rgb: [0, 1, 0.25], weight: 0.5 },
      ];
      const layout = new ShaderStructType(fields);
      const packed = layout.pack(rows);
      const declaration = new T.StructTypeNode(fields, "Sample");
      const stride = declaration.getLength();
      expect(layout.byteStride).toBe(4 * stride);
      const inputs = new T.StorageBufferNode(
        new T.StorageBufferAttribute(new Float32Array(packed), stride),
        declaration,
      )
        .setName("inputs")
        .toReadOnly();
      expect(inputs.bufferCount).toBe(rows.length);
      const words = new T.StorageBufferNode(
        new T.StorageBufferAttribute(new Float32Array(rows.length * 4), 4),
        "vec4",
        rows.length,
      ).setName("words");
      let parameter;
      const readWeight = S.Fn(([p]) => {
        parameter = p;
        return p.get("weight");
      }).setLayout({
        name: "readWeight",
        type: "float",
        inputs: [{ name: "p", type: "Sample" }],
      });
      let element;
      const kernel = S.Fn(() => {
        element = inputs.element(S.localId.x);
        const copy = element.toVar("temp");
        const before = copy.get("weight").toVar("before");
        copy.get("weight").assign(0.75);
        words
          .element(S.localId.x)
          .assign(
            S.vec4(
              copy.get("rgb").x,
              element.get("weight"),
              before,
              readWeight(copy),
            ),
          );
      })().compute(rows.length, [rows.length]);
      const renderer = new T.WebGPURenderer({
        canvas: { width: 32, height: 32, style: {} },
      });
      renderer.hasFeature = () => false;
      renderer._bindings = { getSharedBindGroup: (g) => g };
      const b = new T.WGSLNodeBuilder(kernel, renderer);
      b.compute = kernel;
      b.build();
      b.setShaderStage("compute");

      const wgsl = b.computeShader.replace(/\s+/g, "");
      expect(wgsl.match(/structSample\{/g)).toHaveLength(1);
      expect(wgsl).toContain("structSample{rgb:vec3<f32>,weight:f32}");
      expect(wgsl).toContain("structinputsStruct{value:array<Sample>}");
      expect(wgsl).toContain("fnreadWeight(p:Sample)->f32{returnp.weight;}");
      expect(wgsl).toContain(
        "temp=inputs.value[localId.x];before=temp.weight;temp.weight=0.75;words.value[localId.x]=vec4<f32>(temp.rgb.x,inputs.value[localId.x].weight,before,readWeight(temp));",
      );

      // Native graphs retain the layout on each value and lower function
      // arguments inline. Evaluate the same reads on a fixed table.
      const graph = new ShaderGraphBuilder("screen");
      const records = rows.map((row) => layout.create(graph, row));
      const index = graph.attribute("uv").swizzle("x");
      const local = layout.element(graph, records, index);
      const registered = b.getStructTypeNode(element.getNodeType(b));
      expect(registered).toBe(declaration);
      expect(b.getStructTypeNode("Sample", "fragment")).toBeNull();
      expect(local.type).toBe(layout);
      expect(
        registered.membersLayout.map(({ name, type }) => ({ name, type })),
      ).toEqual(local.type.members.map(({ name, type }) => ({ name, type })));
      for (const { name, type } of layout.members) {
        const field = shaderMemberNode(local, name);
        expect(inputs.getMemberType(b, name)).toBe(type);
        expect(element.getMemberType(b, name)).toBe(graph.typeOf(field));
        expect(parameter.getMemberType(b, name)).toBe(graph.typeOf(field));
      }
      const read = (row) =>
        shaderFn(graph, () => shaderMemberNode(row, "weight"));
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
    },
  );
});
