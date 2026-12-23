import { expect, it } from "vitest";
import {
  Scene,
  SpotLight,
  PointLight,
  setSpotShadowProjection,
} from "@fourjs/scene";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  collectUnshadowedSceneLights,
  createSceneLights,
  shaderLightingContext,
  lights,
} from "@fourjs/render";
import { parseThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function close(actual, expected) {
  for (let i = 0; i < 3; ++i) expect(actual[i]).toBeCloseTo(expected[i], 5);
}

// Native punctual and ambient inputs include Lambert's reciprocal pi. Area
// radiance does not. Compare the packed inputs before any draw or shadowing.
it("tracks r187 ambient, directional and hemisphere updates through scene JSON", () => {
  const out = createSceneLights();
  for (const intensity of [0.25, 3.5]) {
    const { document, colors } = reference(`ambient lights at ${intensity}`);
    const asset = parseThreeObject(document);
    try {
      collectUnshadowedSceneLights(asset.root, out);
      for (const [i, native] of [
        out.ambientColor,
        out.directionalColor,
        out.hemisphereSky,
        out.hemisphereGround,
      ].entries())
        close(
          native,
          colors[i].map((v) => v / Math.PI),
        );
    } finally {
      asset.dispose();
    }
  }
});

it("matches RectAreaLightNode half-edges under rotation and unscaled radiance", () => {
  for (const angle of [0, 0.9]) {
    const { document, color, halfWidth, halfHeight } = reference(
      `area light at ${angle}`,
    );
    const asset = parseThreeObject(document);
    try {
      const out = collectUnshadowedSceneLights(asset.root, createSceneLights());
      close(out.punctualColors, color);
      close(out.punctualDirections, halfWidth);
      close(out.punctualParams, halfHeight);
    } finally {
      asset.dispose();
    }
  }
});

it("scales each LightProbeNode band before diffuse convolution", () => {
  for (const intensity of [0, 0.5, 1.25]) {
    const { document, bands } = reference(`light probe at ${intensity}`);
    const asset = parseThreeObject(document);
    try {
      const out = collectUnshadowedSceneLights(asset.root, createSceneLights());
      // SH polynomial factors for L00, L1 and L2 including the cosine kernel.
      const weights = [
        0.282095, 0.325735, 0.325735, 0.325735, 0.273137, 0.273137, 0.078848,
        0.273137, 0.136569,
      ];
      bands.forEach((v, i) =>
        close(
          out.probeCoefficients.subarray(3 * i),
          v.map((x) => x * weights[i]),
        ),
      );
    } finally {
      asset.dispose();
    }
  }
});

it.each([
  ["ordinary", "SpotLight"],
  ["analytic IES fallback", "IESSpotLight"],
  ["rectangular", "ProjectorLight"],
])("updates %s spot decay, cutoff and penumbra", (_, type) => {
  const projector = type === "ProjectorLight";
  const light = new SpotLight({ projector });
  const scene = new Scene();
  scene.add(light);
  const packet = createSceneLights();
  for (const [angle, penumbra, range, decay] of [
    [0.35, 0.25, 3, 1.5],
    [0.8, 1, 0, 2],
  ]) {
    light.outerConeAngle = angle;
    light.innerConeAngle = angle * (1 - penumbra);
    light.range = range;
    light.decay = decay;
    if (projector) setSpotShadowProjection(light, 1, 2 + angle);
    const uniforms = reference(`${type} at ${angle}`);
    collectUnshadowedSceneLights(scene, packet);
    const [distance, a, b, mode] = packet.punctualParams;
    expect(distance).toBe(uniforms.cutoff);
    expect(packet.punctualFalloff[0] - 1).toBe(uniforms.decay);
    if (projector) {
      expect(a).toBeCloseTo(uniforms.aspect, 6);
      expect(Math.cos(mode - 4)).toBeCloseTo(uniforms.penumbraCos, 6);
    } else {
      expect(a).toBeCloseTo(uniforms.coneCos, 6);
      expect(a + 1 / b).toBeCloseTo(uniforms.penumbraCos, 6);
    }
  }
});

it("invokes LightingModel direct hooks before indirect with zero or multiple lights", () => {
  for (const count of [0, 2]) {
    const actual = [];
    // Hook order of LightingModel.start in r187.
    const expected = reference(`hooks for ${count} lights`);
    shaderLightingContext(
      new NodeMaterialBuilder(),
      lights(Array.from({ length: count }, () => new PointLight())),
      {
        direct: () => actual.push("direct"),
        indirect: () => actual.push("indirect"),
      },
    );
    expect(actual).toEqual(expected);
    expect(actual).toHaveLength(count + 1);
  }
});
