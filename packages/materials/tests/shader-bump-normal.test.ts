import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderBumpMap,
  shaderNormalMap,
} from "../src/index.js";

it("builds bump and normal map graph nodes", () => {
  const b = new NodeMaterialBuilder();
  const position = b.uniform("positionView", "vec3");
  const normal = b.uniform("normalView", "vec3");
  const uv = b.uv();
  const bump = shaderBumpMap(b, (at) => b.sampler("bumpMap", at).swizzle("x"), {
    scale: 0.04,
    positionView: position,
    normalView: normal,
    uv,
    side: "double",
  });
  expect(b.typeOf(bump)).toBe("vec3");
  const sample = b.sampler("normalMap", uv);
  const tangent = shaderNormalMap(b, sample, {
    scale: [0.6, 0.4],
    positionView: position,
    normalView: normal,
    uv,
    side: "double",
  });
  expect(b.typeOf(tangent)).toBe("vec3");
  const object = shaderNormalMap(b, sample, {
    normalMapType: "object",
    modelViewNormal: b.uniform("modelViewNormal", "mat3"),
  });
  expect(b.typeOf(object)).toBe("vec3");
  b.output.color = b.vec4(tangent, 1);
  expect(b.graph().nodes.some((node) => node.kind === "faceDirection")).toBe(
    true,
  );
});
