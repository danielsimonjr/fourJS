import { it, expect } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { NullRenderer } from "@fourjs/render";
import { Scene, PerspectiveCamera } from "@fourjs/scene";
import { SsrGroundReflector } from "../src/ssr-ground-reflector.js";
it("owns both captures and rejects invalid attenuation controls and unsupported backends", () => {
  const g = planeGeometry(),
    s = new SsrGroundReflector(g),
    r = new NullRenderer(),
    scene = new Scene(),
    cam = new PerspectiveCamera();
  scene.add(s);
  expect(s.target.depthTexture).toBe(true);
  expect(s.capture(r, scene, cam)).toBe(false);
  cam.position.set(0, 0, 3);
  s.opacity = 2;
  expect(() => s.capture(r, scene, cam)).toThrow(RangeError);
  s.opacity = 1;
  s.maxDistance = 0;
  expect(() => s.capture(r, scene, cam)).toThrow(RangeError);
  s.maxDistance = 3;
  expect(() =>
    s.capture({ capabilities: r.capabilities, render: () => {} }, scene, cam),
  ).toThrow(/graph/);
  s.resizeCapture(18, 10, 0.5);
  s.resizeCapture(9, 5);
  expect(s.capture(r, scene, cam)).toBe(true);
  expect(r.lastEffectPass?.target?.width).toBe(9);
  expect(r.lastEffectPass?.target?.height).toBe(5);
  s.dispose();
  expect(s.target.disposed).toBe(true);
  expect(g.disposed).toBe(false);
  g.dispose();
  r.dispose();
});
