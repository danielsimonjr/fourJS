import { expect, it } from "vitest";
import * as T from "three";
import WebGPUPipelineUtils from "three/src/renderers/webgpu/utils/WebGPUPipelineUtils.js";
import { parseThreeMaterial } from "../src/three-material.js";
import {
  blendStateFor,
  materialBlend,
  depthCompareFor,
  materialDepthTest,
  stencilStateFor,
} from "../../render-webgpu/src/wgpu-pipeline-cache.js";

// Compare the descriptors produced by both engines before any driver call.
const pipeline = new WebGPUPipelineUtils({ parameters: {} });
function compare(options, check) {
  const source = new T.MeshBasicMaterial(options);
  const json = source.toJSON();
  const ref = new T.MaterialLoader().parse(json);
  const { material } = parseThreeMaterial(json);
  try {
    check(material, ref);
  } finally {
    source.dispose();
    ref.dispose();
    material.dispose();
  }
}

it("converts r187 custom RGB and independent alpha equations and factors", () => {
  const equations = [
    T.AddEquation,
    T.SubtractEquation,
    T.ReverseSubtractEquation,
    T.MinEquation,
    T.MaxEquation,
  ];
  const factors = [
    T.ZeroFactor,
    T.OneFactor,
    T.SrcColorFactor,
    T.OneMinusSrcColorFactor,
    T.SrcAlphaFactor,
    T.OneMinusSrcAlphaFactor,
    T.DstAlphaFactor,
    T.OneMinusDstAlphaFactor,
    T.DstColorFactor,
    T.OneMinusDstColorFactor,
    T.SrcAlphaSaturateFactor,
    T.ConstantColorFactor,
    T.OneMinusConstantColorFactor,
    T.ConstantAlphaFactor,
    T.OneMinusConstantAlphaFactor,
  ];
  const checkBlend = (material, ref) => {
    expect(material.transparent).toBe(ref.transparent);
    expect(blendStateFor(materialBlend(material))).toEqual(
      pipeline._getBlending(ref),
    );
    const rgba = [...ref.blendColor.toArray(), ref.blendAlpha];
    rgba.forEach((n, i) =>
      expect(material.blendMode.constant[i]).toBeCloseTo(n, 8),
    );
  };
  for (const src of factors) {
    compare(
      {
        blending: T.CustomBlending,
        blendSrc: src,
        blendDst: T.OneFactor,
        blendSrcAlpha: T.OneFactor,
        blendDstAlpha: T.ZeroFactor,
        blendColor: new T.Color(0x3f8090),
        blendAlpha: 0.34,
      },
      checkBlend,
    );
  }
  for (const equation of equations) {
    // Min and max ignore factors. WebGPU requires both factors to be one.
    compare(
      {
        transparent: true,
        blending: T.CustomBlending,
        blendEquation: equation,
        blendSrc: T.OneFactor,
        blendDst: T.OneFactor,
      },
      checkBlend,
    );
    compare(
      {
        transparent: true,
        blending: T.CustomBlending,
        blendEquationAlpha: equation,
        blendSrcAlpha: T.OneFactor,
        blendDstAlpha: T.OneFactor,
      },
      checkBlend,
    );
  }
  compare({ blending: T.CustomBlending }, checkBlend);
});
it("preserves straight-alpha blend behavior across r187 presets", () => {
  for (const blending of [T.NormalBlending, T.AdditiveBlending]) {
    compare({ transparent: true, blending }, (material, ref) => {
      expect(blendStateFor(materialBlend(material))).toEqual(
        pipeline._getBlending(ref),
      );
    });
  }
  compare({ blending: T.NoBlending }, (material, ref) => {
    expect(ref.blending).toBe(T.NoBlending);
    expect(blendStateFor(materialBlend(material))).toBeUndefined();
  });
  compare(
    { blending: T.NoBlending, transparent: true, opacity: 0.35 },
    (material, ref) => {
      expect(ref.blending).toBe(T.NoBlending);
      expect(material.transparent).toBe(ref.transparent);
      expect(material.opacity).toBeCloseTo(ref.opacity);
      const replace = { operation: "add", srcFactor: "one", dstFactor: "zero" };
      expect(blendStateFor(materialBlend(material))).toEqual({
        color: replace,
        alpha: replace,
      });
    },
  );
});
it("rejects malformed custom equations, destinations, constants and incompatible factors", () => {
  const doc = { type: "MeshBasicMaterial", blending: T.CustomBlending };
  for (const invalid of [
    { blendEquation: 99 },
    { blendEquationAlpha: 105 },
    { blendSrcAlpha: "204" },
    { blendDst: null },
    { blendDst: T.SrcAlphaSaturateFactor },
    { blendDstAlpha: T.SrcAlphaSaturateFactor },
    { blendColor: 0x1000000 },
    { blendAlpha: 1.2 },
    { blendSrc: T.ConstantColorFactor, blendDst: T.ConstantAlphaFactor },
    { premultipliedAlpha: true },
  ])
    expect(() => parseThreeMaterial({ ...doc, ...invalid })).toThrow(
      RangeError,
    );
});
it("restores depth predicates, stencil operations and sidedness from r187 records", () => {
  for (const depthFunc of [
    T.NeverDepth,
    T.AlwaysDepth,
    T.LessDepth,
    T.LessEqualDepth,
    T.EqualDepth,
    T.GreaterEqualDepth,
    T.GreaterDepth,
    T.NotEqualDepth,
  ]) {
    compare({ depthFunc }, (material, ref) => {
      expect(depthCompareFor(materialDepthTest(material))).toBe(
        pipeline._getDepthCompare(ref),
      );
    });
  }
  const funcs = [
    T.NeverStencilFunc,
    T.LessStencilFunc,
    T.EqualStencilFunc,
    T.LessEqualStencilFunc,
    T.GreaterStencilFunc,
    T.NotEqualStencilFunc,
    T.GreaterEqualStencilFunc,
    T.AlwaysStencilFunc,
  ];
  const ops = [
    T.ZeroStencilOp,
    T.KeepStencilOp,
    T.ReplaceStencilOp,
    T.IncrementStencilOp,
    T.DecrementStencilOp,
    T.IncrementWrapStencilOp,
    T.DecrementWrapStencilOp,
    T.InvertStencilOp,
  ];
  funcs.forEach((stencilFunc, i) => {
    compare(
      {
        stencilWrite: true,
        stencilFunc,
        stencilFail: ops[i],
        stencilZPass: ops[(i + 1) % 8],
        stencilZFail: ops[(i + 2) % 8],
      },
      (material, ref) => {
        const descriptor = stencilStateFor(material.stencil);
        const face = {
          compare: pipeline._getStencilCompare(ref),
          failOp: pipeline._getStencilOperation(ref.stencilFail),
          depthFailOp: pipeline._getStencilOperation(ref.stencilZFail),
          passOp: pipeline._getStencilOperation(ref.stencilZPass),
        };
        expect(descriptor.stencilFront).toEqual(face);
        expect(descriptor.stencilBack).toEqual(face);
      },
    );
  });
  const sides = [T.FrontSide, T.BackSide, T.DoubleSide];
  for (const side of sides)
    compare({ side, shadowSide: side }, (material, ref) => {
      expect(material.side).toBe(["front", "back", "double"][ref.side]);
      expect(material.shadowSide).toBe(
        ["front", "back", "double"][ref.shadowSide],
      );
    });
});
