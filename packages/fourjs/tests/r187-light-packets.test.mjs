import { expect, it } from "vitest";
import * as T from "three/webgpu";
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

function close(actual, expected) {
  for (let i = 0; i < 3; ++i) expect(actual[i]).toBeCloseTo(expected[i], 5);
}

// Native punctual and ambient inputs include Lambert's reciprocal pi. Area
// radiance does not. Compare the packed inputs before any draw or shadowing.
it("tracks r187 ambient, directional and hemisphere updates through scene JSON", () => {
  const ambient = new T.AmbientLight(0x334411);
  const directional = new T.DirectionalLight(0xdec071);
  const hemisphere = new T.HemisphereLight(0x8090ab, 0x1234ab);
  const nodes = [
    new T.AmbientLightNode(ambient),
    new T.DirectionalLightNode(directional),
    new T.HemisphereLightNode(hemisphere),
  ];
  const scene = new T.Scene().add(
    ambient,
    directional,
    hemisphere,
    directional.target,
  );
  const out = createSceneLights();
  for (const intensity of [0.25, 3.5]) {
    for (const node of nodes) {
      node.light.intensity = intensity;
      node.update();
    }
    const asset = parseThreeObject(scene.toJSON());
    try {
      collectUnshadowedSceneLights(asset.root, out);
      for (const [native, binding] of [
        [out.ambientColor, nodes[0].colorNode],
        [out.directionalColor, nodes[1].colorNode],
        [out.hemisphereSky, nodes[2].colorNode],
        [out.hemisphereGround, nodes[2].groundColorNode],
      ])
        close(
          native,
          binding.value.toArray().map((v) => v / Math.PI),
        );
    } finally {
      asset.dispose();
    }
  }
});

it("matches RectAreaLightNode half-edges under rotation and unscaled radiance", () => {
  const light = new T.RectAreaLight(0x3577f0, 2.5, 3, 8);
  const node = new T.RectAreaLightNode(light);
  const scene = new T.Scene().add(light);
  for (const angle of [0, 0.9]) {
    light.rotation.set(angle, -angle, 0.5);
    scene.updateMatrixWorld();
    node.update();
    const asset = parseThreeObject(scene.toJSON());
    try {
      const out = collectUnshadowedSceneLights(asset.root, createSceneLights());
      close(out.punctualColors, node.colorNode.value.toArray());
      close(out.punctualDirections, node.halfWidth.value.toArray());
      close(out.punctualParams, node.halfHeight.value.toArray());
    } finally {
      asset.dispose();
    }
  }
});

it("scales each LightProbeNode band before diffuse convolution", () => {
  const light = new T.LightProbe();
  const node = new T.LightProbeNode(light);
  const scene = new T.Scene().add(light);
  light.sh.coefficients.forEach((v, i) => v.set(i - 3, i * 0.7, 1 - i * 0.5));
  for (const intensity of [0, 0.5, 1.25]) {
    light.intensity = intensity;
    node.update();
    const asset = parseThreeObject(scene.toJSON());
    try {
      const out = collectUnshadowedSceneLights(asset.root, createSceneLights());
      // SH polynomial factors for L00, L1 and L2 including the cosine kernel.
      const weights = [
        0.282095, 0.325735, 0.325735, 0.325735, 0.273137, 0.273137, 0.078848,
        0.273137, 0.136569,
      ];
      node.lightProbe.array.forEach((v, i) =>
        close(
          out.probeCoefficients.subarray(3 * i),
          v.toArray().map((x) => x * weights[i]),
        ),
      );
    } finally {
      asset.dispose();
    }
  }
});

it.each([
  ["ordinary", T.SpotLight, T.SpotLightNode],
  ["analytic IES fallback", T.IESSpotLight, T.IESSpotLightNode],
  ["rectangular", T.ProjectorLight, T.ProjectorLightNode],
])("updates %s spot decay, cutoff and penumbra", (_, Light, Ref) => {
  const source = new Light(0xffffff, 2);
  const node = new Ref(source);
  const projector = Light === T.ProjectorLight;
  const light = new SpotLight({ projector });
  const scene = new Scene();
  scene.add(light);
  const packet = createSceneLights();
  for (const [angle, penumbra, range, decay] of [
    [0.35, 0.25, 3, 1.5],
    [0.8, 1, 0, 2],
  ]) {
    source.angle = light.outerConeAngle = angle;
    source.penumbra = penumbra;
    light.innerConeAngle = angle * (1 - penumbra);
    source.distance = light.range = range;
    source.decay = light.decay = decay;
    if (projector) {
      source.aspect = 2 + angle;
      setSpotShadowProjection(light, 1, source.aspect);
    }
    node.update();
    collectUnshadowedSceneLights(scene, packet);
    const [distance, a, b, mode] = packet.punctualParams;
    expect(distance).toBe(node.cutoffDistanceNode.value);
    expect(packet.punctualFalloff[0] - 1).toBe(node.decayExponentNode.value);
    if (projector) {
      expect(a).toBeCloseTo(source.shadow.aspect, 6);
      expect(Math.cos(mode - 4)).toBeCloseTo(node.penumbraCosNode.value, 6);
    } else {
      expect(a).toBeCloseTo(node.coneCosNode.value, 6);
      expect(a + 1 / b).toBeCloseTo(node.penumbraCosNode.value, 6);
    }
  }
});

it("invokes LightingModel direct hooks before indirect with zero or multiple lights", () => {
  for (const count of [0, 2]) {
    const expected = [],
      actual = [];
    const model = new T.LightingModel();
    model.direct = () => expected.push("direct");
    model.indirect = () => expected.push("indirect");
    const refs = Array.from({ length: count }, () => new T.PointLight());
    model.start({
      lightsNode: {
        getLightNodes: () => refs,
        setupLights: (_, entries) =>
          entries.forEach((light) => model.direct(light)),
      },
    });
    shaderLightingContext(
      new NodeMaterialBuilder(),
      lights(refs.map(() => new PointLight())),
      {
        direct: () => actual.push("direct"),
        indirect: () => actual.push("indirect"),
      },
    );
    expect(actual).toEqual(expected);
    expect(actual).toHaveLength(count + 1);
  }
});
