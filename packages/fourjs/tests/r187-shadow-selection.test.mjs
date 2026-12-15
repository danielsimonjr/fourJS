import {
  ShaderGraphBuilder,
  shaderBasicShadowFilter,
  shaderPcfShadowFilter,
  shaderVSMShadowFilter,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { uniform } from "three/tsl";
import * as T from "three/webgpu";
import { expect, it } from "vitest";

// Disable hardware texture compares to exercise r187's explicit GLSL depth
// tests against the same individual samples as the typed fourJS filters.
function referenceFilter(type, reversedDepthBuffer) {
  const builder = new T.GLSLNodeBuilder(null, {
    backend: {},
    debug: { diagnostics: {} },
    hasFeature: () => false,
    hasCompatibility: () => false,
    reversedDepthBuffer,
  });
  builder.setShaderStage("fragment");
  const light = new T.DirectionalLight();
  const filter = new T.ShadowNode(light).getShadowFilterFn(type);
  const depthTexture =
    type === T.VSMShadowMap ? new T.Texture() : new T.DepthTexture(8, 8);
  if (depthTexture.isDepthTexture)
    depthTexture.compareFunction = reversedDepthBuffer
      ? T.GreaterEqualCompare
      : T.LessEqualCompare;
  const node = filter({
    depthTexture,
    shadowCoord: uniform(new T.Vector3()).setName("shadowCoord"),
    shadow: light.shadow,
  });
  return builder.flowStagesNode(node, "float");
}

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
  ["basic", T.BasicShadowMap, shaderBasicShadowFilter, 1],
  ["PCF", T.PCFShadowMap, shaderPcfShadowFilter, 5],
  ["VSM", T.VSMShadowMap, shaderVSMShadowFilter, 1],
])(
  "matches r187 %s shader selection for both depth conventions",
  (_, type, filter, taps) => {
    for (const reversed of [false, true]) {
      const { code, result } = referenceFilter(type, reversed);
      const native = nativeFilter(filter, reversed);
      expect(code.match(/\btexture\(/g)).toHaveLength(taps);
      expect(native.match(/\btexture\(/g)).toHaveLength(taps);
      expect(receiverOnLeft(code)).toEqual(Array(taps).fill(reversed));
      expect(receiverOnLeft(native)).toEqual(receiverOnLeft(code));
      if (type === T.PCFShadowMap) {
        expect(result).toContain("* 0.2");
        expect(native).toContain("= 0.2;");
        expect(code).toContain("gl_FragCoord");
        expect(native).toContain("gl_FragCoord");
      }
      if (type === T.VSMShadowMap) {
        for (const token of ["1e-7", "0.3", "0.65", "clamp(", "max("]) {
          expect(native.split(token).length).toBe(code.split(token).length);
        }
      }
    }
  },
);
