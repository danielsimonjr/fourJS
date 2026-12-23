import { expect, it } from "vitest";
import { Texture } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import {
  blendStateFor,
  materialBlend,
} from "../../render-webgpu/src/wgpu-pipeline-cache.js";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { parseThreeMaterial } from "../src/three-material.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
/** r187's MultiplyBlending and SubtractiveBlending */
const presets = [4, 3];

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

/**
 * Compare a material with r187's WebGPU blend state, WebGL factors and
 * equations, and fragment output for the same color.
 */
function check(m, actual, { state, gl, transparent, fragment: expected }) {
  const native = blendStateFor(materialBlend(m));
  expect(native).toEqual(state);
  expect(m.blendMode.glFactors).toEqual(gl.factors);
  expect(m.blendMode.glEquations).toEqual(gl.equations);
  expect(m.transparent).toBe(transparent);
  actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i], 6));
  const dst = [0.8, 0.3, 0.5, 0.375];
  const result = composite(actual, dst, native);
  const blended = composite(expected, dst, state);
  result.forEach((n, i) => expect(n).toBeCloseTo(blended[i], 6));
  expect(result[3]).toBe(dst[3]);
}

it.each(presets)(
  "matches r187 premultiplied preset %i for both draw lists and live opacity",
  (blending) => {
    for (const transparent of [true, false]) {
      const label = `basic ${blending}, transparent ${transparent}`;
      const { material } = parseThreeMaterial(reference(label));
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
          material.opacity = opacity;
          check(
            material,
            fragment(material),
            reference(`${label}, opacity ${opacity}`),
          );
        }
      } finally {
        material.dispose();
      }
    }
  },
);

it.each(presets)(
  "premultiplies the final alpha once for preset %i with sampled albedo and green-channel opacity",
  (blending) => {
    const map = new Texture({ width: 1, height: 1 }),
      mask = new Texture({ width: 1, height: 1 });
    // A material with a map and an alpha map
    const doc = reference(`mapped ${blending}`);
    const { material } = parseThreeMaterial(doc, {
      resolveTexture: (uuid) => (uuid === doc.map ? map : mask),
    });
    try {
      const rgba = fragment(material, (name) =>
        material.getTexture(name) === map
          ? [0.5, 1, 0.8, 0.4]
          : [0, 0.75, 0, 0],
      );
      check(material, rgba, reference(`mapped ${blending} sample`));
    } finally {
      for (const item of [material, map, mask]) item.dispose();
    }
  },
);

it.each(presets)(
  "follows dynamic color and opacity nodes for preset %i",
  (blending) => {
    // A material whose color and opacity nodes are uniforms
    const doc = reference(`uniforms ${blending}`);
    const { colorNode, opacityNode } = doc.inputNodes;
    const { material, nodeUniforms } = parseThreeMaterial(doc);
    try {
      for (const value of [0.625, 0.125, 0, 1]) {
        const alpha = 1 - value * 0.5;
        material.setUniform(nodeUniforms.get(colorNode), [
          value,
          0.5,
          0.875,
          alpha,
        ]);
        material.setUniform(nodeUniforms.get(opacityNode), value);
        check(
          material,
          fragment(material),
          reference(`uniforms ${blending} at ${value}`),
        );
      }
    } finally {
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
  // NoBlending, NormalBlending, AdditiveBlending and CustomBlending

  for (const blending of [0, 1, 2, 5])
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
    const { material } = parseThreeMaterial(
      reference(`vertex colors ${blending}`),
    );
    try {
      for (const alpha of [0, 0.25, 1]) {
        const rgb = [0.25, 0.5, 0.75];
        check(
          material,
          fragment(material, undefined, [...rgb, alpha]),
          reference(`vertex colors ${blending}, alpha ${alpha}`),
        );
      }
    } finally {
      material.dispose();
    }
  },
);
