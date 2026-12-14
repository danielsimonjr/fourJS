import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { Texture, NullRenderer, RenderTarget } from "@fourjs/render";
import { Group, Scene, PerspectiveCamera } from "@fourjs/scene";
import { WaterSurface } from "../src/water.js";
import { buildWaterMaterial } from "../src/water-material.js";

function texture() {
  return new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([128, 128, 255, 255]),
    role: "data",
  });
}
it("captures only the source-facing surface and restores visibility across failed draws", () => {
  const geometry = planeGeometry(),
    map = texture(),
    scene = new Scene(),
    camera = new PerspectiveCamera(),
    renderer = new NullRenderer();
  const water = new WaterSurface(geometry, {
    mode: "flow",
    normalMaps: [map, map],
    flowMap: map,
    flowDirection: [1, 0],
  });
  scene.add(water);
  camera.position.set(0, 0, 4);
  const targets: (RenderTarget | null | undefined)[] = [];
  expect(
    water.capture(
      {
        capabilities: renderer.capabilities,
        render(_root, _views, _interpolation, target) {
          expect(water.visible).toBe(false);
          targets.push(target);
        },
      },
      scene,
      camera,
      2,
    ),
  ).toBe(true);
  expect(targets).toEqual([water.reflectionTarget, water.refractionTarget]);
  expect(water.visible).toBe(true);
  expect([...water.material.getUniform("waterEye")]).toEqual([0, 0, 4]);
  expect(water.material.getUniform("waterTime")[0]).toBe(2);
  expect(water.reflectionTarget.width).toBe(512);
  expect(() =>
    water.capture(
      {
        capabilities: renderer.capabilities,
        render() {
          throw Error("interrupted");
        },
      },
      scene,
      camera,
      0,
    ),
  ).toThrow("interrupted");
  expect(water.visible).toBe(true);
  camera.position.set(0, 0, -1);
  expect(water.capture(renderer, scene, camera, 0)).toBe(false);
  expect(() => water.capture(renderer, scene, camera, NaN)).toThrow(/finite/);
  expect(() =>
    buildWaterMaterial({ mode: "flow", normalMaps: [map, map] }, map),
  ).toThrow(/refraction/);
  water.dispose();
  expect(water.refractionTarget?.disposed).toBe(true);
  expect(water.reflectionTarget.disposed).toBe(true);
  expect(map.disposed).toBe(false);
  expect(geometry.disposed).toBe(false);
  map.dispose();
  geometry.dispose();
  renderer.dispose();
});
it("uses independent sunlit and flow material inputs", () => {
  const g = planeGeometry(),
    map = texture(),
    scene = new Scene(),
    cam = new PerspectiveCamera(),
    r = new NullRenderer();
  cam.position.set(0, 0, 3);
  for (const opts of [
    { mode: "sunlit", normalMap: map } as const,
    {
      mode: "sunlit",
      normalMap: map,
      alpha: 0.4,
      scale: 2,
      sunDirection: [0, 1, 0],
      sunColor: [1, 1, 1],
      color: [0, 0, 1],
      distortionScale: 0,
    } as const,
    {
      mode: "flow",
      normalMaps: [map, map],
      flowSpeed: 0.05,
      scale: 1,
      flowDirection: [0, 1],
      reflectivity: 0.5,
      color: [0, 1, 1],
    } as const,
    { mode: "flow", normalMaps: [map, map] } as const,
  ]) {
    const water = new WaterSurface(g, { ...opts, width: 33, height: 27 });
    scene.add(water);
    expect(water.reflectionTarget.height).toBe(27);
    expect(water.refractionTarget === null).toBe(opts.mode === "sunlit");
    expect(water.capture(r, scene, cam, 0)).toBe(true);
    expect(water.material.transparent).toBe("alpha" in opts);
    water.dispose();
    scene.remove(water);
  }
  map.dispose();
  g.dispose();
  r.dispose();
});

it("tracks a translated parent plane, its reflected eye, and explicit time on repeat captures", () => {
  const scene = new Scene(),
    root = new Group(),
    camera = new PerspectiveCamera(),
    renderer = new NullRenderer();
  const geometry = planeGeometry(),
    map = texture();
  const water = new WaterSurface(geometry, { mode: "sunlit", normalMap: map });
  scene.add(root);
  root.add(water);
  water.position.set(0, 0, 1);
  camera.position.set(1, 2, 6);
  const captures: number[] = [];
  const recorder: Pick<NullRenderer, "render" | "capabilities"> = {
    capabilities: renderer.capabilities,
    render(_scene, views) {
      captures.push(views[0].camera.transform.worldMatrix.elements[14]);
    },
  };
  try {
    for (const [offset, time] of [
      [1, 3.5],
      [3, 0.25],
    ]) {
      root.position.set(0, 0, offset);
      expect(water.capture(recorder, scene, camera, time)).toBe(true);
      expect(water.material.getUniform("waterTime")[0]).toBe(time);
      expect(water.material.getUniform("waterWorld")[14]).toBe(offset + 1);
    }
    expect(captures).toEqual([-2, 2]);
    root.position.set(0, 0, 6);
    expect(water.capture(recorder, scene, camera, 4)).toBe(false);
    expect(captures).toHaveLength(2);
  } finally {
    water.dispose();
    geometry.dispose();
    map.dispose();
    renderer.dispose();
  }
});
