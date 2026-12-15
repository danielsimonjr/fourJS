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

it("reconstructs tangent Z from signed RG or GA channels before strength scaling", () => {
  for (const [unpackNormalMode, pattern] of [
    ["rg", "xy"],
    ["ga", "yw"],
  ] as const) {
    const b = new NodeMaterialBuilder();
    const sample = b.sampler("normalMap", b.uv());
    const result = shaderNormalMap(b, sample, {
      unpackNormalMode,
      scale: [0.4, 0.6],
    });
    expect(b.typeOf(result)).toBe("vec3");
    b.output.color = b.vec4(result, 1);
    expect(b.graph().nodes).toContainEqual(
      expect.objectContaining({
        kind: "swizzle",
        source: sample.nodeId,
        pattern,
      }),
    );
  }
  const b = new NodeMaterialBuilder();
  expect(
    b.typeOf(shaderNormalMap(b, [0.2, 0.8], { unpackNormalMode: "rg" })),
  ).toBe("vec3");
});

it("rejects object-space packing, invalid modes and missing map channels", () => {
  const b = new NodeMaterialBuilder();
  expect(() =>
    shaderNormalMap(b, [1, 1, 1], {
      unpackNormalMode: "rg",
      normalMapType: "object",
    }),
  ).toThrow(/tangent space/);
  expect(() =>
    shaderNormalMap(b, [1, 1, 1], { unpackNormalMode: "ga" }),
  ).toThrow(/channels/);
  expect(() => shaderNormalMap(b, 1, { unpackNormalMode: "rg" })).toThrow(
    /channels/,
  );
  expect(() =>
    shaderNormalMap(b, [1, 1, 1], { unpackNormalMode: "bad" as "ga" }),
  ).toThrow(/packing/);
});
