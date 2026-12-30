import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  referenceBlendBurn,
  referenceBlendColor,
  referenceBlendDodge,
  referenceBlendOverlay,
  referenceBlendScreen,
  referenceShaderCdl,
  referenceShaderGrayscale,
  referenceShaderHue,
  referenceShaderSaturation,
  referenceShaderVibrance,
  referenceShaderPosterize,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { float, vec2, vec3, vec4, uv } from "../src/compat/tsl-core.js";
import * as color from "../src/compat/tsl-color.js";

function reference(page, name = "webgl") {
  return recorded(
    new URL(
      "../../../tests/browser/fixtures/" + page + "-page.mjs",
      import.meta.url,
    ),
  )(name);
}

function graph(expression, size = 3) {
  const b = new ShaderGraphBuilder("screen");
  const value = expression.build(b);
  expect(b.typeOf(value)).toBe(size === 1 ? "float" : "vec" + size);
  b.output.color =
    size === 1 ? b.vec4(value, 0, 0, 1) : size === 3 ? b.vec4(value, 1) : value;
  return b.graph();
}

function sample(expression, size = 3, uniforms = {}) {
  const original = graph(expression, size);
  // Supplement the shared CPU evaluator's small operator set. Keep the
  // graph passed to both production emitters unchanged.
  const nodes = [];
  for (const term of original.nodes) {
    if (term.kind === "unary" && (term.op === "floor" || term.op === "log2")) {
      const input = evaluateScreenGraph(
        { nodes, color: term.source },
        { uniforms },
      );
      nodes.push({
        kind: "constant",
        value: input.map(term.op === "floor" ? Math.floor : Math.log2),
      });
    } else if (term.kind === "binary" && term.op === "<") {
      nodes.push({ ...term, op: ">", left: term.right, right: term.left });
    } else nodes.push(term);
  }
  return evaluateScreenGraph({ ...original, nodes }, { uniforms }).slice(
    0,
    size,
  );
}

function near(actual, expected, tolerance = 1e-7) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, i) =>
    expect(Math.abs(value - expected[i])).toBeLessThan(
      tolerance * Math.max(1, Math.abs(expected[i])),
    ),
  );
}

for (const [name, operation, expected] of [
  ["burn", color.blendBurn, referenceBlendBurn],
  ["dodge", color.blendDodge, referenceBlendDodge],
  ["screen", color.blendScreen, referenceBlendScreen],
  ["overlay", color.blendOverlay, referenceBlendOverlay],
]) {
  it("blends captured RGB channels with " + name, () => {
    const a = [1, 0.25, 0.8],
      b = [0, 1, 0.4];
    const base = vec3(...a).toVar(),
      top = vec3(...b).toVar();
    const blend = operation(base, top);
    base.assign(vec3(0));
    top.assign(vec3(1));
    near(sample(blend), expected(a, b));
  });
}

it("composites straight alpha, including zero and near-zero coverage", () => {
  for (const [base, top] of [
    [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
    ],
    [
      [1, 0, 0, 0],
      [0, 1, 0, 1e-12],
    ],
    [
      [1, 0, 0, 0.5],
      [0, 1, 0, 0.25],
    ],
  ])
    near(
      sample(color.blendColor(vec4(...base), vec4(...top)), 4),
      referenceBlendColor(base, top),
    );
});

it("adjusts color, quantizes scalar and vector inputs and keeps earlier variable reads", () => {
  const rgb = [0.35, 1.2, 0.05],
    input = vec3(...rgb),
    adjustment = float(0.8).toVar();
  const shifted = [
    color.hue(input, adjustment),
    color.vibrance(input, adjustment),
    color.saturation(input, adjustment),
  ];
  adjustment.assign(0);
  for (const [i, expected] of [
    referenceShaderHue,
    referenceShaderVibrance,
    referenceShaderSaturation,
  ].entries()) {
    near(sample(shifted[i]), expected(rgb, 0.8));
  }
  near(sample(color.saturation(input)), rgb);
  near(sample(color.vibrance(input)), rgb);
  near(sample(color.hue(input)), referenceShaderHue(rgb));
  near(sample(color.grayscale(input), 1), [referenceShaderGrayscale(rgb)]);
  near(sample(color.luminance(input, vec3(0, 1, 0)), 1), [1.2]);
  near(
    sample(color.posterize(input, 4)),
    rgb.map((value) => referenceShaderPosterize(value, 4)),
  );
  near(sample(color.posterize(-0.2, 4), 1), [-0.25]);
});

it("applies ASC CDL grading to RGB without changing alpha", () => {
  const rgba = [0.12, 1.3, 0.35, 0.27],
    input = vec4(...rgba);
  const slope = [0.5, 1.5, 0.7],
    offset = [-0.2, 0.08, 0.1],
    power = [1.3, 1, 0.4];
  const grade = color.cdl(
    input,
    vec3(...slope),
    vec3(...offset),
    vec3(...power),
    0.75,
  );
  near(
    sample(grade, 4),
    referenceShaderCdl(rgba, { slope, offset, power, saturation: 0.75 }),
  );
  near(sample(color.cdl(input), 4), rgba);
});

it("matches recorded r187 linear and extended RGB display swatches and coverage", () => {
  const swatches = reference("shader-display-colors").reference;
  const inputs = [
    [0, 0.0031308, 0.04045, 0],
    [-0.12, 0.00313, 0.04044, 0.125],
    [0.003131, 0.04046, 0.5, 0.5],
    [1.3, -0.33, 1.8, 0.75],
    [0, 1, 0, 1],
    [0.61, 0.28, 0.03, 0.2],
  ];
  for (const [i, rgba] of inputs.entries()) {
    const input = vec4(...rgba);
    const decoded = color.sRGBTransferEOTF(input);
    for (const [row, value] of [
      [0, vec4(color.workingLuminanceCoefficients, color.luminance(input))],
      [3, vec4(decoded, input.w)],
      [3, color.colorSpaceToWorking(input, "srgb")],
      [3, vec4(color.mx_srgb_texture_to_lin_rec709(input), input.w)],
      [4, vec4(color.sRGBTransferOETF(input), input.w)],
      [4, color.workingToColorSpace(input, "srgb")],
      [5, color.premultiplyAlpha(input)],
      [6, color.unpremultiplyAlpha(input)],
      [7, color.convertColorSpace(input, "srgb", "display-p3")],
      [8, color.convertColorSpace(input, "display-p3", "srgb")],
    ]) {
      // r187 values were read from a half-float target.
      near(sample(value, 4), swatches[row * inputs.length + i], 0.001);
    }
  }
  expect(() =>
    graph(color.convertColorSpace(vec4(1), "missing", "srgb"), 4),
  ).toThrow(/Unknown RGB/);
});

it("round-trips signed directions and reconstructs tangent-space normals", () => {
  const direction = vec3(-0.4, 0, 0.6);
  near(sample(color.directionToColor(direction)), [0.3, 0.5, 0.8]);
  near(
    sample(color.colorToDirection(color.directionToColor(direction))),
    [-0.4, 0, 0.6],
  );
  near(
    sample(color.unpackRGBToNormal(color.packNormalToRGB(direction))),
    [-0.4, 0, 0.6],
  );
  near(sample(color.unpackNormal(vec2(0.6, 0))), [0.6, 0, 0.8]);
  near(sample(color.unpackNormal(vec2(1, 1))), [1, 1, 0]);
});

it("converts MaterialX HSV with repeated hue turns and HDR channels", () => {
  const captures = reference("materialx-hsv", "webgl hsv").color;
  const rgb = [
    [0, 0, 0],
    [0.6, 0.6, 0.6],
    [0.82, 0.56, 0.41],
    [1, 0.2, 0.7],
    [0.2, 0.7, 0.5],
    [0.1, 0.4, 0.9],
    [-0.4, -0.5, -0.1],
    [-0.4, 1.5, 0.3],
    [1, 1, 0],
    [0, 1, 1],
    [1, 0, 1],
  ];
  const hsv = [
    [0, 0, 0.3],
    [0.6, 0.00009, 3],
    [0.6, 0.00011, 3],
    [-1.25, 0.75, 2],
    [2.125, 1.3, 1.2],
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => [i / 6, 1, 1]),
  ];
  const values = [
    ...rgb.map((a) => color.mx_rgbtohsv(vec3(...a))),
    ...hsv.map((a) => color.mx_hsvtorgb(vec3(...a))),
  ];
  values.forEach((value, i) =>
    near(sample(value), captures[i].slice(0, 3), 1e-5),
  );
});

it("matches the recorded MaterialX scalar contrast and pivot defaults", () => {
  const swatches = reference("materialx-hsv", "webgl numeric").color;
  const value = vec3(-0.5, 0.25, 2);
  near(
    sample(
      vec3(
        color.mx_contrast(value, value.z, value.y),
        color.mx_contrast(value),
        0,
      ),
    ),
    swatches[6].slice(0, 3),
  );
});

it("emits height derivatives for default and authored MaterialX coordinates", () => {
  for (const output of [
    color.mx_heighttonormal(uv().x),
    color.mx_heighttonormal(uv().y, 2, uv().mul(3)),
  ]) {
    const built = graph(output);
    expect(emitShaderGraphGlsl(built).fragment).toContain("dFdx");
    expect(emitShaderGraphWgsl(built).code).toContain("dpdx");
  }
});

it("matches all six recorded r187 tone curves and the explicit RGBA form", () => {
  const { pixel } = reference("shader-tone-mapping");
  const rgb = vec3(4, 0.6, 0.08),
    rgba = vec4(rgb, 0.25);
  for (const [i, [mode, mapper]] of [
    [1, color.linearToneMapping],
    [2, color.reinhardToneMapping],
    [3, color.cineonToneMapping],
    [4, color.acesFilmicToneMapping],
    [6, color.agxToneMapping],
    [7, color.neutralToneMapping],
  ].entries()) {
    // Three paths per mode, seven swatches per path. Index 3 is HDR at exposure 0.5.
    const start = (i + 1) * 21 + 3;
    near(sample(mapper(rgb, 0.5)), pixel[start + 14].slice(0, 3), 0.001);
    near(sample(color.toneMapping(mode, 0.5, rgba), 4), pixel[start], 0.001);
  }
  near(sample(color.linearToneMapping(rgb)), [1, 0.6, 0.08]);
  near(
    sample(color.toneMapping(2, undefined, rgba), 4, {
      fourToneMappingExposure: 0.5,
    }),
    pixel[45],
    0.001,
  );
  near(sample(color.toneMapping(0, 1, rgba), 4), [4, 0.6, 0.08, 0.25]);
  expect(() => color.toneMapping(5, 1, rgba)).toThrow(/tone mapping/);
});

it("never calls arbitrary build callbacks supplied as operands", () => {
  const invalid = {
    build() {
      throw Error("Unexpected callback");
    },
  };
  expect(() => color.blendBurn(vec3(1), invalid)).toThrow(
    /numeric TSL operand/,
  );
  expect(() => color.saturation(vec3(1), invalid)).toThrow(
    /numeric TSL operand/,
  );
});
