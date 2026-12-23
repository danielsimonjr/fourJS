import {
  ShaderGraphBuilder,
  shaderBasicShadowFilter,
  shaderPcfShadowFilter,
  shaderVSMShadowFilter,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// The recorded r187 GLSL was built without hardware texture compares, so its
// explicit depth tests read the same samples as the typed fourJS filters.
function nativeFilter(filter, reversedDepth) {
  const b = new ShaderGraphBuilder("screen");
  const shadowCoord = b.uniform("shadowCoord", "vec3");
  const visibility =
    filter === shaderPcfShadowFilter
      ? filter(b, {
          depthTexture: "shadowMap",
          shadowCoord,
          mapSize: 8,
          radius: 1,
          reversedDepth,
        })
      : filter(b, "shadowMap", shadowCoord, { reversedDepth });
  b.output.color = b.vec4(visibility, 0, 0, 1);
  return emitShaderGraphGlsl(b.graph()).fragment;
}

// step(edge, x) tests x >= edge. Collect which side contains the receiver
// depth for every tap, independent of generated local variable names.
function receiverOnLeft(source) {
  const receivers = new Set(["shadowCoord.z"]);
  for (const [, name] of source.matchAll(/float (\w+) = \w+\.z;/g))
    receivers.add(name);
  const samples = source.replace(/texture\([^)]+\)/g, "sample");
  const steps = [...samples.matchAll(/\bstep\(\s*([^,]+),\s*(.+?)\s*\);/g)];
  const comparisons = [...source.matchAll(/(\w+) >= (\w+)/g)];
  function compare(x, edge) {
    expect(receivers.has(x)).not.toBe(receivers.has(edge));
    return receivers.has(x);
  }
  return [
    ...steps.map(([, edge, x]) => compare(x, edge)),
    ...comparisons.map(([, x, edge]) => compare(x, edge)),
  ];
}

it.each([
  ["basic", shaderBasicShadowFilter, 1],
  ["PCF", shaderPcfShadowFilter, 5],
  ["VSM", shaderVSMShadowFilter, 1],
])(
  "matches r187 %s shader selection for both depth conventions",
  (name, filter, taps) => {
    const filters = reference(name);
    for (const reversed of [false, true]) {
      const code = filters[Number(reversed)];
      const native = nativeFilter(filter, reversed);
      expect(native.match(/\btexture\(/g)).toHaveLength(taps);
      expect(receiverOnLeft(native)).toEqual(Array(taps).fill(reversed));
      expect(receiverOnLeft(native)).toEqual(receiverOnLeft(code));
      if (name === "PCF") {
        expect(native).toContain("= 0.2;");
        // r187 also averages five taps with weight 0.2 and reads gl_FragCoord.
        expect(native).toContain("gl_FragCoord");
      }
      if (name === "VSM") {
        for (const token of ["1e-7", "0.3", "0.65", "clamp(", "max("]) {
          expect(native.split(token).length).toBe(code.split(token).length);
        }
      }
    }
  },
);
