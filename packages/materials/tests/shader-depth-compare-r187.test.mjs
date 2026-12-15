import { expect, it } from "vitest";
import * as T from "three";
import WebGPUTextureUtils from "three/src/renderers/webgpu/utils/WebGPUTextureUtils.js";
import {
  ShaderGraphBuilder,
  shaderBasicShadowFilter,
  shaderBasicPointShadowFilter,
} from "../src/index.js";

function comparisonSampler(predicate) {
  const texture = new T.DepthTexture(8, 8);
  texture.compareFunction = predicate;
  const data = {};
  const utils = new WebGPUTextureUtils({
    device: { createSampler: (descriptor) => ({ ...descriptor }) },
    get: () => data,
    hasCompatibility: () => true,
  });
  utils.updateSampler({
    texture,
    textureNode: { isSampleCompare: () => true },
  });
  texture.dispose();
  return data.sampler;
}

// The descriptor specifies reference OP stored. Check the actual graph operands
// as well as the operation, since the forward filter uses the equivalent stored >= reference.
it.each([
  ["never", T.NeverCompare],
  ["less", T.LessCompare],
  ["lequal", T.LessEqualCompare],
  ["equal", T.EqualCompare],
  ["notequal", T.NotEqualCompare],
  ["greater", T.GreaterCompare],
  ["gequal", T.GreaterEqualCompare],
  ["always", T.AlwaysCompare],
])(
  "matches the r187 nearest depth predicate %s on planar and cube samples",
  (compare, predicate) => {
    const sampler = comparisonSampler(predicate);
    expect(sampler.minFilter).toBe("nearest");
    for (const point of [false, true]) {
      const b = new ShaderGraphBuilder("surface");
      const coord = b.uniform("coord", "vec3");
      const options = { compare, reversedDepth: true };
      const result = point
        ? shaderBasicPointShadowFilter(
            b,
            "depth",
            coord,
            b.uniform("reference", "float"),
            options,
          )
        : shaderBasicShadowFilter(b, "depth", coord, options);
      b.output.color = b.vec4(result, 0, 0, 1);
      const { nodes, color } = b.graph();
      const output = nodes[nodes[color].parts[0]];
      if (sampler.compare === "never" || sampler.compare === "always") {
        expect(output).toMatchObject({
          kind: "constant",
          value: [Number(sampler.compare === "always")],
        });
        continue;
      }
      expect(output.kind).toBe("binary");
      const [ref, texel] =
        sampler.compare === "less-equal"
          ? [output.right, output.left]
          : [output.left, output.right];
      expect(output.op).toBe(
        {
          less: "<",
          "less-equal": ">=",
          equal: "==",
          "not-equal": "!=",
          greater: ">",
          "greater-equal": ">=",
        }[sampler.compare],
      );
      if (point)
        expect(nodes[ref]).toMatchObject({
          kind: "uniform",
          name: "reference",
        });
      else {
        expect(nodes[ref]).toMatchObject({ kind: "swizzle", pattern: "z" });
        expect(nodes[nodes[ref].source]).toMatchObject({
          kind: "uniform",
          name: "coord",
        });
      }
      expect(nodes[texel]).toMatchObject({ kind: "swizzle", pattern: "x" });
      expect(nodes[nodes[texel].source]).toMatchObject({
        kind: "texture",
        name: "depth",
      });
    }
  },
);

it("rejects unknown shadow predicates", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(() =>
    shaderBasicShadowFilter(b, "depth", b.uniform("coord", "vec3"), {
      compare: "unknown",
    }),
  ).toThrow(RangeError);
});
