import { expect, it } from "vitest";
import { DirectionalLight, PointLight, Scene, SpotLight } from "@fourjs/scene";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  collectSceneLights,
  createSceneLights,
  RenderTarget,
  ShaderLightBindings,
  ShadowAtlasRefresh,
} from "../src/index.js";

it("resolves watched object identities against the current shadow atlas and preserves prior draw scopes", () => {
  const a = new DirectionalLight({ castShadow: true }),
    b = new DirectionalLight({ castShadow: true });
  const point = new PointLight({ castShadow: true }),
    spot = new SpotLight({ castShadow: true }),
    other = new PointLight();
  const out = createSceneLights(),
    refresh = new ShadowAtlasRefresh(),
    target = new RenderTarget({ width: 1, height: 1 });
  const bld = new NodeMaterialBuilder();
  for (const light of [a, b, point, spot])
    new ShaderLightBindings(bld, light).read("shadowSlot");
  const scene = new Scene();
  point.layers = 2;
  scene.add(a, other, b, point, spot);
  const snap = (mask, targetOrNull = target) => {
    collectSceneLights(scene, out, mask, null, refresh.owners);
    refresh.publish(undefined, targetOrNull, out, false);
    return out.shaderShadowSlots;
  };
  const first = snap(3);
  expect(first.get(a)).toBe(0);
  expect(first.get(b)).toBe(4);
  expect(first.get(spot)).toBe(3);
  expect(first.get(point)).toBe(2);
  expect(first.get(other)).toBeUndefined();
  scene.remove(a);
  scene.add(a);
  const filtered = snap(1);
  expect(filtered.get(a)).toBe(3);
  expect(filtered.get(b)).toBe(0);
  expect(filtered.get(point)).toBeUndefined();
  expect(first.get(a)).toBe(0);
  expect(snap(3, null)).toBeUndefined();
  target.dispose();
});
