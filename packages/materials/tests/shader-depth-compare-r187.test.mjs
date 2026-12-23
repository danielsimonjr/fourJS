import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderBasicShadowFilter,
  shaderBasicPointShadowFilter,
} from "../src/index.js";

// The second name is the WebGPU sampler comparison that three r187 sets for the
// matching DepthTexture.compareFunction, always with nearest filtering. It
// specifies reference OP stored. Check the actual graph operands as well as the
// operation, since the forward filter uses the equivalent stored >= reference.
it.each([
  ["never", "never"],
  ["less", "less"],
  ["lequal", "less-equal"],
  ["equal", "equal"],
  ["notequal", "not-equal"],
  ["greater", "greater"],
  ["gequal", "greater-equal"],
  ["always", "always"],
])(
  "matches the r187 nearest depth predicate %s on planar and cube samples",
  (compare, predicate) => {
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
      if (predicate === "never" || predicate === "always") {
        expect(output).toMatchObject({
          kind: "constant",
          value: [Number(predicate === "always")],
        });
        continue;
      }
      expect(output.kind).toBe("binary");
      const [ref, texel] =
        predicate === "less-equal"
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
        }[predicate],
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
