import { expect, it } from "vitest";
import { parseThreeMaterial } from "../src/three-material.js";
import {
  blendStateFor,
  materialBlend,
  depthCompareFor,
  materialDepthTest,
  stencilStateFor,
} from "../../render-webgpu/src/wgpu-pipeline-cache.js";

import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** three r187 material constants */
const T = {
  NeverDepth: 0,
  AlwaysDepth: 1,
  LessDepth: 2,
  LessEqualDepth: 3,
  EqualDepth: 4,
  GreaterEqualDepth: 5,
  GreaterDepth: 6,
  NotEqualDepth: 7,
  FrontSide: 0,
  BackSide: 1,
  DoubleSide: 2,
  NoBlending: 0,
  NormalBlending: 1,
  AdditiveBlending: 2,
  CustomBlending: 5,
  AddEquation: 100,
  SubtractEquation: 101,
  ReverseSubtractEquation: 102,
  MinEquation: 103,
  MaxEquation: 104,
  ZeroFactor: 200,
  OneFactor: 201,
  SrcColorFactor: 202,
  OneMinusSrcColorFactor: 203,
  SrcAlphaFactor: 204,
  OneMinusSrcAlphaFactor: 205,
  DstAlphaFactor: 206,
  OneMinusDstAlphaFactor: 207,
  DstColorFactor: 208,
  OneMinusDstColorFactor: 209,
  SrcAlphaSaturateFactor: 210,
  ConstantColorFactor: 211,
  OneMinusConstantColorFactor: 212,
  ConstantAlphaFactor: 213,
  OneMinusConstantAlphaFactor: 214,
  NeverStencilFunc: 512,
  LessStencilFunc: 513,
  EqualStencilFunc: 514,
  LessEqualStencilFunc: 515,
  GreaterStencilFunc: 516,
  NotEqualStencilFunc: 517,
  GreaterEqualStencilFunc: 518,
  AlwaysStencilFunc: 519,
  ZeroStencilOp: 0,
  KeepStencilOp: 7680,
  ReplaceStencilOp: 7681,
  IncrementStencilOp: 7682,
  DecrementStencilOp: 7683,
  IncrementWrapStencilOp: 34055,
  DecrementWrapStencilOp: 34056,
  InvertStencilOp: 5386,
};

/**
 * Parse the record r187 writes for new MeshBasicMaterial(options), and check it
 * against the state or WebGPU descriptor r187 derives from the same record.
 */
function compare(kind, options, check) {
  const json = {
    ...reference("MeshBasicMaterial record"),
    ...options,
  };
  const { material } = parseThreeMaterial(json);
  try {
    check(material, kind && reference(`${kind} ${JSON.stringify(options)}`));
  } finally {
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
    expect(blendStateFor(materialBlend(material))).toEqual(ref.descriptor);
    ref.constant.forEach((n, i) =>
      expect(material.blendMode.constant[i]).toBeCloseTo(n, 8),
    );
  };
  for (const src of factors) {
    compare(
      "blend",
      {
        blending: T.CustomBlending,
        blendSrc: src,
        blendDst: T.OneFactor,
        blendSrcAlpha: T.OneFactor,
        blendDstAlpha: T.ZeroFactor,
        blendColor: 0x3f8090,
        blendAlpha: 0.34,
      },
      checkBlend,
    );
  }
  for (const equation of equations) {
    // Min and max ignore factors. WebGPU requires both factors to be one.
    compare(
      "blend",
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
      "blend",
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
  compare("blend", { blending: T.CustomBlending }, checkBlend);
});
it("preserves straight-alpha blend behavior across r187 presets", () => {
  for (const blending of [T.NormalBlending, T.AdditiveBlending]) {
    compare("blend", { transparent: true, blending }, (material, ref) => {
      expect(blendStateFor(materialBlend(material))).toEqual(ref.descriptor);
    });
  }
  compare(null, { blending: T.NoBlending }, (material) => {
    expect(blendStateFor(materialBlend(material))).toBeUndefined();
  });
  compare(
    null,
    { blending: T.NoBlending, transparent: true, opacity: 0.35 },
    (material) => {
      expect(material.transparent).toBe(true);
      expect(material.opacity).toBeCloseTo(0.35);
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
    compare("depth", { depthFunc }, (material, ref) => {
      expect(depthCompareFor(materialDepthTest(material))).toBe(ref.compare);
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
      "stencil",
      {
        stencilWrite: true,
        stencilFunc,
        stencilFail: ops[i],
        stencilZPass: ops[(i + 1) % 8],
        stencilZFail: ops[(i + 2) % 8],
      },
      (material, face) => {
        const descriptor = stencilStateFor(material.stencil);
        expect(descriptor.stencilFront).toEqual(face);
        expect(descriptor.stencilBack).toEqual(face);
      },
    );
  });
  for (const [side, name] of [
    [T.FrontSide, "front"],
    [T.BackSide, "back"],
    [T.DoubleSide, "double"],
  ])
    compare(null, { side, shadowSide: side }, (material) => {
      expect(material.side).toBe(name);
      expect(material.shadowSide).toBe(name);
    });
});
