import { readFile } from "node:fs/promises";
import { createColladaSceneLoader } from "@fourjs/assets";
import { srgbToLinear } from "@fourjs/math";
import {
  OrthographicCamera,
  PerspectiveCamera,
  DirectionalLight,
  LightProbe,
  PointLight,
  SpotLight,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateCollada } from "../src/index.js";
const xml = await readFile(
  new URL("./fixtures/collada/cameras-lights.dae", import.meta.url),
  "utf8",
);
const load = () =>
  createColladaSceneLoader().load(new Response(xml), "optics.dae");
it("instances both camera projections in metres on every occurrence of a shared visual node", async () => {
  const asset = await load(),
    model = instantiateCollada(asset);
  const [front, lens, side, otherLens] = model.cameras;
  expect(front).toBeInstanceOf(OrthographicCamera);
  expect(lens).toBeInstanceOf(PerspectiveCamera);
  expect(front).not.toBe(side);
  expect(lens).not.toBe(otherLens);
  expect(front.name).toBe("Front");
  expect([front.near, front.far]).toEqual([0.1, 9]);
  front.updateProjectionMatrix();
  lens.updateProjectionMatrix();
  expect(front.projectionMatrix.elements[0]).toBeCloseTo(0.5);
  expect(lens.projectionMatrix.elements[5]).toBeCloseTo(Math.sqrt(3));
  resolveWorldTransforms(model.scene);
  expect(side.transform.worldMatrix.elements[12]).toBe(5);
  expect(front.transform.worldMatrix.elements[14]).toBe(4);
  asset.nodes[1].children[0].matrix[14] = 600;
  model.syncTransforms();
  front.updateViewMatrix();
  expect(front.viewMatrix.elements[14]).toBeCloseTo(-6);
  model.dispose();
});
it("preserves independent ambient instances, native emitter ranges, cone angles and linear-light colors", async () => {
  const model = instantiateCollada(await load());
  const [sun, a, b, p, s] = model.lights;
  expect(sun).toBeInstanceOf(DirectionalLight);
  expect(a).toBeInstanceOf(LightProbe);
  expect(a).not.toBe(b);
  expect((sun as DirectionalLight).color[0]).toBeCloseTo(srgbToLinear(0.8));
  const coefficients = new Float32Array(27);
  (a as LightProbe).addDiffuseCoefficients(coefficients);
  (b as LightProbe).addDiffuseCoefficients(coefficients);
  expect(coefficients[1]).toBeCloseTo(srgbToLinear(0.5) * 2);
  expect(p).toBeInstanceOf(PointLight);
  expect((p as PointLight).range).toBe(2);
  expect(p.metadata.colladaAttenuation).toEqual([0, 2, 0.000025]);
  expect(s).toBeInstanceOf(SpotLight);
  expect((s as SpotLight).outerConeAngle).toBeCloseTo((25 * Math.PI) / 180);
  expect((s as SpotLight).range).toBe(0);
  expect(s.metadata.colladaFalloffExponent).toBe(6);
  expect(s.name).toBe("Blue Spot");
  model.dispose();
});
