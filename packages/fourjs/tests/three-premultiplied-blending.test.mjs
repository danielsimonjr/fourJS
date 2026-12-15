import { expect, it } from "vitest";
import * as T from "three/webgpu";
import { uniform, vec4 } from "three/tsl";
import WebGLState from "three/src/renderers/webgl-fallback/utils/WebGLState.js";
import WebGPUPipelineUtils from "three/src/renderers/webgpu/utils/WebGPUPipelineUtils.js";
import { Texture } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as GL from "../../render-webgl/src/gl-constants.js";
import {
  blendStateFor,
  materialBlend,
} from "../../render-webgpu/src/wgpu-pipeline-cache.js";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { parseThreeMaterial } from "../src/three-material.js";

const presets = [T.MultiplyBlending, T.SubtractiveBlending];
const pipeline = new WebGPUPipelineUtils({ parameters: {} });
const library = new T.StandardNodeLibrary();

function glDescriptor(m) {
  const captured = {};
  const gl = {
    ...GL,
    FUNC_ADD: 0x8006,
    getParameter: () => [0, 0, 8, 8],
    enable() {},
    blendEquation(eq) {
      captured.equations = [eq, eq];
    },
    blendFuncSeparate(...factors) {
      captured.factors = factors;
    },
  };
  new WebGLState({ gl }).setBlending(
    m.blending,
    m.blendEquation,
    m.blendSrc,
    m.blendDst,
    m.blendEquationAlpha,
    m.blendSrcAlpha,
    m.blendDstAlpha,
    m.blendColor,
    m.blendAlpha,
    m.premultipliedAlpha,
  );
  return captured;
}

// Expand the actual r187 output function, then read its swizzles and product.
function referenceFragment(m, rgba) {
  const call = m.setupOutput({}, vec4(...rgba));
  const [rgb, alpha] = call.shaderNode.jsFunc(call.rawInputs).nodes;
  expect(rgb.op).toBe("*");
  const read = (split) => [...split.components].map((c) => split.node.value[c]);
  const [factor] = read(rgb.bNode);
  return [...read(rgb.aNode).map((c) => c * factor), ...read(alpha)];
}

function fragment(m, sample, color) {
  const uniforms = Object.fromEntries(
    m.reflection.uniforms.map(({ name }) => [name, [...m.getUniform(name)]]),
  );
  const rgba = evaluateScreenGraph(m.graph, {
    uniforms,
    uv: [0.25, 0.5],
    sample,
    color,
  });
  // Both native node fragment stages multiply the graph's alpha by opacity.
  rgba[3] *= m.opacity;
  return rgba;
}

function composite(src, dst, state) {
  return dst.map((value, i) => {
    const channel = i === 3 ? state.alpha : state.color;
    expect(channel.operation).toBe("add");
    const factors = {
      zero: 0,
      one: 1,
      dst: value,
      "one-minus-src": 1 - src[i],
      "one-minus-src-alpha": 1 - src[3],
    };
    return (
      src[i] * factors[channel.srcFactor] + value * factors[channel.dstFactor]
    );
  });
}

function check(m, ref, actual, expected) {
  const native = blendStateFor(materialBlend(m)),
    oracle = pipeline._getBlending(ref);
  expect(native).toEqual(oracle);
  const gl = glDescriptor(ref);
  expect(m.blendMode.glFactors).toEqual(gl.factors);
  expect(m.blendMode.glEquations).toEqual(gl.equations);
  expect(m.transparent).toBe(ref.transparent);
  actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i], 6));
  const dst = [0.8, 0.3, 0.5, 0.375];
  const result = composite(actual, dst, native);
  const reference = composite(expected, dst, oracle);
  result.forEach((n, i) => expect(n).toBeCloseTo(reference[i], 6));
  expect(result[3]).toBe(dst[3]);
}

it.each(presets)(
  "matches r187 premultiplied preset %i for both draw lists and live opacity",
  (blending) => {
    for (const transparent of [true, false]) {
      const source = new T.MeshBasicMaterial({
        blending,
        transparent,
        premultipliedAlpha: true,
        color: 0x8060ee,
        opacity: 0.3,
      });
      const ref = library.fromMaterial(source);
      const { material } = parseThreeMaterial(source.toJSON());
      try {
        // Verify the post-graph alpha multiplier used by fragment() on both paths.
        const glsl = emitShaderGraphGlsl(material.graph);
        const wgsl = emitShaderGraphWgsl(material.graph);
        expect(glsl.fragment).toContain("vec4(c.rgb, c.a * opacity)");
        expect(wgsl.code).toContain("vec4<f32>(c.rgb, c.a * node.params.x)");
        expect(glsl.uniforms).toEqual(wgsl.uniforms);
        expect(glsl.uniforms).toContainEqual({
          name: "threeMaterialOpacity",
          type: "float",
        });
        for (const opacity of [0.3, 0, 0.75, 1]) {
          ref.opacity = material.opacity = opacity;
          check(
            material,
            ref,
            fragment(material),
            referenceFragment(ref, [...ref.color.toArray(), ref.opacity]),
          );
        }
      } finally {
        source.dispose();
        ref.dispose();
        material.dispose();
      }
    }
  },
);

it.each(presets)(
  "premultiplies the final alpha once for preset %i with sampled albedo and green-channel opacity",
  (blending) => {
    const source = new T.MeshBasicNodeMaterial({
      blending,
      premultipliedAlpha: true,
      transparent: true,
      opacity: 0.625,
      map: new T.Texture(),
      alphaMap: new T.Texture(),
    });
    const map = new Texture({ width: 1, height: 1 }),
      mask = new Texture({ width: 1, height: 1 });
    const { material } = parseThreeMaterial(source.toJSON(), {
      resolveTexture: (uuid) => (uuid === source.map.uuid ? map : mask),
    });
    try {
      const rgba = fragment(material, (name) =>
        material.getTexture(name) === map
          ? [0.5, 1, 0.8, 0.4]
          : [0, 0.75, 0, 0],
      );
      check(
        material,
        source,
        rgba,
        referenceFragment(source, [0.5, 1, 0.8, 0.4 * 0.75 * source.opacity]),
      );
    } finally {
      for (const item of [
        material,
        source,
        source.map,
        source.alphaMap,
        map,
        mask,
      ])
        item.dispose();
    }
  },
);

it.each(presets)(
  "follows dynamic color and opacity nodes for preset %i",
  (blending) => {
    const source = new T.MeshBasicNodeMaterial({
      blending,
      premultipliedAlpha: true,
      opacity: 0.2,
    });
    source.colorNode = uniform(new T.Vector4(0.25, 0.5, 0.875, 0.5));
    source.opacityNode = uniform(0.625);
    const { material, nodeUniforms } = parseThreeMaterial(source.toJSON());
    try {
      for (const value of [0.625, 0.125, 0, 1]) {
        source.colorNode.value.x = value;
        source.colorNode.value.w = 1 - value * 0.5;
        material.setUniform(
          nodeUniforms.get(source.colorNode.uuid),
          source.colorNode.value.toArray(),
        );
        source.opacityNode.value = value;
        material.setUniform(nodeUniforms.get(source.opacityNode.uuid), value);
        const rgba = source.colorNode.value.toArray();
        rgba[3] *= source.opacityNode.value;
        check(
          material,
          source,
          fragment(material),
          referenceFragment(source, rgba),
        );
      }
    } finally {
      source.dispose();
      material.dispose();
    }
  },
);

it("rejects straight-alpha multiply/subtractive and unsupported premultiplied combinations", () => {
  for (const blending of presets) {
    const input = { type: "MeshBasicMaterial", blending };
    expect(() => parseThreeMaterial(input)).toThrow(/premultipliedAlpha/);
    for (const type of [
      "MeshPhongNodeMaterial",
      "MeshPhysicalMaterial",
      "PointsMaterial",
      "ShadowMaterial",
      "SpriteMaterial",
    ])
      expect(() =>
        parseThreeMaterial({ ...input, type, premultipliedAlpha: true }),
      ).toThrow(/premultipliedAlpha/);
    expect(() =>
      parseThreeMaterial({
        ...input,
        premultipliedAlpha: true,
        alphaToCoverage: true,
        alphaTest: 0.4,
      }),
    ).toThrow(/smooth coverage/);
    expect(() =>
      parseThreeMaterial({
        ...input,
        premultipliedAlpha: true,
        inputNodes: { colorNode: "forged" },
      }),
    ).toThrow(/inputNodes/);
  }
  for (const blending of [
    T.NoBlending,
    T.NormalBlending,
    T.AdditiveBlending,
    T.CustomBlending,
  ])
    expect(() =>
      parseThreeMaterial({
        type: "MeshBasicNodeMaterial",
        blending,
        premultipliedAlpha: true,
      }),
    ).toThrow(/premultipliedAlpha/);
});

it.each(presets)(
  "multiplies vertex alpha before premultiplying preset %i",
  (blending) => {
    const source = new T.MeshBasicMaterial({
      blending,
      transparent: true,
      premultipliedAlpha: true,
      vertexColors: true,
      opacity: 0.5,
    });
    const ref = library.fromMaterial(source);
    const { material } = parseThreeMaterial(source.toJSON());
    try {
      for (const alpha of [0, 0.25, 1]) {
        const rgb = [0.25, 0.5, 0.75];
        check(
          material,
          ref,
          fragment(material, undefined, [...rgb, alpha]),
          referenceFragment(ref, [...rgb, alpha * source.opacity]),
        );
      }
    } finally {
      material.dispose();
      ref.dispose();
      source.dispose();
    }
  },
);
