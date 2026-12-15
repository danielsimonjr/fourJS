import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import {
  parseThreeShaderNode,
  parseThreeTextureResources,
} from "../src/index.js";

import { restore } from "./support/restore-r187-node.mjs";

function builder(mesh = null) {
  const b = new T.NodeBuilder(
    mesh,
    { debug: { diagnostics: {} }, coordinateSystem: T.WebGLCoordinateSystem },
    null,
  );
  b.setShaderStage("fragment");
  return b;
}
function evaluate(document, uv = [0, 0]) {
  const graph = new ShaderGraphBuilder("screen");
  const { expression } = parseThreeShaderNode(document, graph);
  const width = graph.typeOf(expression);
  graph.output.color =
    width === "vec2"
      ? graph.vec4(expression, 0, 1)
      : width === "vec3"
        ? graph.vec4(expression, 1)
        : expression;
  return evaluateScreenGraph(graph.graph(), { uv });
}

it("restores r187 attribute conversions, swizzles and Euler order from nested node records", () => {
  withObservedMethods(
    {
      AttributeNode: "deserialize serialize setAttributeName",
      ConstNode: "deserialize serialize",
      ConvertNode: "deserialize serialize",
      InputNode: "serialize",
      MathNode: "deserialize serialize",
      Node: "customCacheKey getCacheKey toJSON",
      OperatorNode: "deserialize serialize",
      RotateNode:
        "customCacheKey deserialize generateNodeType getOrder serialize setOrder setup",
      SplitNode: "deserialize serialize",
    },
    () => {
      const uv = new T.AttributeNode("other", "vec2").setAttributeName("uv");
      const source = uv.abs().add(0.125).yx.convert("vec3");
      const data = source.toJSON();
      const restored = restore(data);
      expect(restored.getNodeType(builder())).toBe("vec3");
      expect(restored.node.components).toBe("yx");
      expect(restored.node.node.op).toBe("+");
      expect(restored.node.node.aNode.method).toBe("abs");
      expect(restored.node.node.aNode.aNode.getAttributeName()).toBe("uv");
      expect(evaluate(data, [-0.25, 0.5])).toEqual([0.625, 0.375, 0, 1]);
      expect(evaluate(uv.zw.toJSON(), [0.25, 0.5])).toEqual([0, 1, 0, 1]);
      expect(() =>
        evaluate({ ...data, convertTo: "vec3|constructor" }),
      ).toThrow(/conversion/);
      expect(() => evaluate({ ...uv.zw.toJSON(), components: "xx;" })).toThrow(
        /components/,
      );

      const point = S.vec3(0.125, 0.3, 0.75);
      const angles = S.vec3(0.2, -0.4, 0.65);
      const hashes = new Set();
      for (const order of ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"]) {
        const rotate = new T.RotateNode(point, angles).setOrder(order);
        hashes.add(rotate.getCacheKey());
        const json = rotate.toJSON();
        const copy = restore(json);
        expect(copy.getOrder()).toBe(order);
        expect(copy.customCacheKey()).toBe(rotate.customCacheKey());
        const { result } = builder().flowStagesNode(copy);
        // Each axis matrix references its own angle lane. Matrix factors in
        // the emitted shader are applied from right to left to the input.
        const factors = result
          .split("mat4(")
          .slice(1)
          .map((part) => part.match(/\)\.([xyz])/)[1]);
        expect(factors.join("").toUpperCase()).toBe(order);
        const euler = new T.Euler(
          ...copy.rotationNode.value.toArray(),
          copy.getOrder(),
        );
        const expected = copy.positionNode.value
          .clone()
          .applyEuler(euler)
          .toArray();
        const actual = evaluate(json);
        expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 6));
      }
      expect(hashes.size).toBe(6);
      const flat = new T.RotateNode(
        S.vec2(0.25, 0.5),
        S.float(Math.PI / 2),
      ).toJSON();
      const expected = restore(flat);
      const xy = expected.positionNode.value
        .clone()
        .rotateAround(new T.Vector2(), expected.rotationNode.value);
      evaluate(flat)
        .slice(0, 2)
        .forEach((value, i) => expect(value).toBeCloseTo(xy.toArray()[i], 6));
      expect(() => evaluate({ ...flat, order: "xxx" })).toThrow(
        /rotation order/,
      );
    },
  );
});

it("imports indexed r187 color attributes with opaque white fallback", () => {
  withObservedMethods(
    {
      AttributeNode: "deserialize serialize",
      Node: "toJSON",
      VertexColorNode: "deserialize generate getAttributeName serialize",
    },
    () => {
      const mesh = new T.Mesh(
        new T.BufferGeometry(),
        new T.MeshBasicMaterial(),
      );
      try {
        for (const index of [0, 1, 2]) {
          const document = S.vertexColor(index).toJSON();
          const color = restore(document);
          expect(color.getAttributeName()).toBe(
            index ? "color" + index : "color",
          );
          expect(builder(mesh).flowStagesNode(color).result).toBe(
            "vec4( 1.0, 1.0, 1.0, 1.0 )",
          );
          const graph = new ShaderGraphBuilder();
          graph.output.color = parseThreeShaderNode(document, graph).expression;
          expect(graph.graph().nodes[0]).toMatchObject({
            type: "vec4",
            name: "color" + index,
            vertexColor: true,
          });
          expect(() =>
            parseThreeShaderNode({ ...document, index: "2" }, graph),
          ).toThrow(/index/);
        }
      } finally {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  );
});

it("preserves 2D gather channels and derivatives, rejecting unrepresentable r187 texture selectors", () => {
  withObservedMethods(
    {
      ConstNode: "deserialize serialize",
      InputNode: "serialize",
      Node: "toJSON",
      OperatorNode: "deserialize serialize",
      TextureNode:
        "bias blur customCacheKey depth deserialize gather getSampler grad isSampleCompare offset serialize",
    },
    () => {
      const map = new T.DataTexture(Uint8Array.of(200, 110, 110, 255), 1, 1);
      const uv = S.vec2(0.75, 0.25);
      const sample = S.texture(map, uv);
      const resources = parseThreeTextureResources(sample.toJSON());
      function imported(document) {
        const graph = new ShaderGraphBuilder();
        graph.output.color = parseThreeShaderNode(
          document,
          graph,
          resources,
        ).expression;
        return graph.graph().nodes;
      }
      try {
        const keys = new Set();
        for (const node of [
          sample.bias(0.5),
          sample.offset(S.ivec2(-1, 2)).bias(0.5),
          sample.gather(2).offset(S.ivec2(1, 0)),
          sample.grad(S.vec2(1, 0), S.vec2(0, 1)),
          sample.gather(0),
          sample.gather(1),
          sample.gather(S.int(2)),
          sample.gather(3),
        ]) {
          const document = node.toJSON();
          const restored = restore(document, { [map.uuid]: map });
          expect(restored.getSampler()).toBe(true);
          expect(restored.isSampleCompare()).toBe(false);
          keys.add(node.customCacheKey());
          const nodes = imported(document);
          const tex = nodes.at(-1);
          expect(tex.kind).toBe("texture");
          if (restored.offsetNode)
            expect(tex.offset).toEqual(restored.offsetNode.value.toArray());
          if (restored.gatherNode)
            expect(tex.gather).toBe(restored.gatherNode.value);
          else if (restored.gradNode)
            expect(tex.grad.map((id) => nodes[id].value)).toEqual(
              restored.gradNode.map((n) => n.value.toArray()),
            );
          else expect(nodes[tex.bias].value).toEqual([restored.biasNode.value]);
        }
        expect(keys.size).toBeGreaterThan(1);
        for (const root of [
          sample.offset(S.ivec2(8, 0)),
          sample.offset(S.uniform(new T.Vector2(1, 0))),
          sample.depth(1),
          sample.blur(0.25),
          sample.gather(4),
          sample.gather(S.uniform(1)),
        ]) {
          const doc = root.toJSON();
          expect(restore(doc, { [map.uuid]: map }).value).toBe(map);
          expect(() => imported(doc)).toThrow(/invalid Three shader node/);
        }
      } finally {
        resources.dispose();
        map.dispose();
      }
    },
  );
});
