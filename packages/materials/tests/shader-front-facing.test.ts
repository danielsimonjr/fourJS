import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderDirectionToFaceDirection,
  shaderNegateOnBackSide,
} from "../src/index.js";

it("routes negate-on-back-side like r187 material sides", () => {
  const b = new NodeMaterialBuilder();
  const vector = b.constant([0.2, 0.5, -0.3]);
  const forward = shaderNegateOnBackSide(b, vector, "front");
  const back = shaderNegateOnBackSide(b, vector, "back");
  const doubled = shaderNegateOnBackSide(b, vector, "double");
  b.output.color = b.vec4(forward, 1);
  const graph = b.graph();
  const nodeOf = (expr: { nodeId: number }) => graph.nodes[expr.nodeId];
  expect(b.typeOf(forward)).toBe("vec3");
  expect(forward.nodeId).toBe(vector.nodeId);
  expect(nodeOf(back).kind).toBe("unary");
  expect(nodeOf(doubled).kind).toBe("binary");
  const alias = shaderDirectionToFaceDirection(b, vector, "back");
  expect(b.typeOf(alias)).toBe("vec3");
});
