import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { NullRenderer, RenderTarget, Texture } from "@fourjs/render";
import { Group, Scene, PerspectiveCamera } from "@fourjs/scene";
import { PlanarSurface } from "../src/planar-surface.js";

it("restores capture exclusions and borrows the caller's target and geometry", () => {
  const g = planeGeometry(),
    target = new RenderTarget({ width: 8, height: 16 }),
    s = new PlanarSurface(g, {
      mode: "refraction",
      target,
      color: [0, 0.5, 1],
    }),
    scene = new Scene(),
    camera = new PerspectiveCamera(),
    renderer = new NullRenderer();
  const parent = new Group(),
    skip = new Group(),
    hidden = new Group();
  scene.add(parent, skip, hidden);
  parent.add(s);
  parent.position.set(0, 0, 2);
  camera.position.set(0, 0, 1);
  expect(s.capture(renderer, scene, camera)).toBe(false);
  camera.position.set(0, 0, 3);
  camera.rotation.set(0, 1, 0, 0);
  expect(s.capture(renderer, scene, camera)).toBe(false);
  camera.rotation.set(0, 0, 0, 1);
  hidden.visible = false;
  expect(() =>
    s.capture(
      {
        capabilities: renderer.capabilities,
        render(_root, _views, _a, output) {
          expect(output).toBe(target);
          expect([s.visible, skip.visible, hidden.visible]).toEqual([
            false,
            false,
            false,
          ]);
          throw Error("capture interrupted");
        },
      },
      scene,
      camera,
      [s, skip, skip, hidden],
    ),
  ).toThrow("capture interrupted");
  expect([s.visible, skip.visible, hidden.visible]).toEqual([
    true,
    true,
    false,
  ]);
  expect(s.capture(renderer, scene, camera)).toBe(true);
  s.dispose();
  expect(s.capture(renderer, scene, camera)).toBe(false);
  expect(s.material.disposed).toBe(true);
  expect(target.disposed || g.disposed).toBe(false);
  target.dispose();
  g.dispose();
  renderer.dispose();
});

it("releases owned targets for reflected surfaces", () => {
  const geometry = planeGeometry(),
    scene = new Scene(),
    camera = new PerspectiveCamera(),
    renderer = new NullRenderer();
  const surface = new PlanarSurface(geometry, {
    mode: "reflection",
    width: 30,
    height: 23,
  });
  const defaults = new PlanarSurface(geometry, { mode: "reflection" });
  expect([
    surface.target.width,
    surface.target.height,
    defaults.target.width,
    defaults.target.height,
  ]).toEqual([30, 23, 512, 512]);
  camera.position.set(0, 0, 3);
  scene.add(surface);
  expect(surface.capture(renderer, scene, camera)).toBe(true);
  surface.target.dispose();
  expect(surface.capture(renderer, scene, camera)).toBe(false);
  defaults.dispose();
  surface.dispose();
  expect(defaults.target.disposed).toBe(true);
  expect(geometry.disposed).toBe(false);
  geometry.dispose();
  renderer.dispose();
});

it("borrows the displacement map and rejects a nonfinite animation time", () => {
  const g = planeGeometry(),
    dudvMap = new Texture({ width: 1, height: 1 }),
    surface = new PlanarSurface(g, { mode: "refraction", dudvMap });
  const renderer = new NullRenderer(),
    scene = new Scene(),
    camera = new PerspectiveCamera();
  scene.add(surface);
  camera.position.z = 3;
  surface.time = Infinity;
  expect(() => surface.capture(renderer, scene, camera)).toThrow(/finite/);
  surface.time = 1.5;
  expect(surface.capture(renderer, scene, camera)).toBe(true);
  surface.dispose();
  expect(dudvMap.disposed).toBe(false);
  dudvMap.dispose();
  g.dispose();
  renderer.dispose();
});

it("scales physical capture size and preserves attachment identity across updates", () => {
  const g = planeGeometry();
  const surface = new PlanarSurface(g, {
    mode: "reflection",
    depthTexture: true,
  });
  const msaa = new PlanarSurface(g, { mode: "refraction", samples: 4 });
  try {
    expect(surface.target.depthTexture).toBe(true);
    expect(msaa.target.samples).toBe(4);
    const color = surface.target.colorTexture;
    surface.resizeCapture(9, 7, 0.5);
    expect([color.width, color.height]).toEqual([5, 4]);
    const version = color.version;
    surface.resizeCapture(5, 4);
    expect(color.version).toBe(version);
    surface.resizeCapture(1, 2, 0.1);
    expect([color.width, color.height]).toEqual([1, 1]);
    expect(surface.target.colorTexture).toBe(color);
    for (const [w, h, scale] of [
      [0, 1, 1],
      [2.5, 1, 1],
      [1, 0, 1],
      [1, 2.5, 1],
      [1, 1, 0],
      [1, 1, Infinity],
    ]) {
      expect(() => surface.resizeCapture(w, h, scale)).toThrow(RangeError);
    }
    surface.dispose();
    expect(() => surface.resizeCapture(1, 1)).toThrow(/disposal/);
  } finally {
    surface.dispose();
    msaa.dispose();
    g.dispose();
  }
});
