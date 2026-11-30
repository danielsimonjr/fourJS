import { expect, it } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { GaussianSplatMesh } from "../src/gaussian-mesh.js";
it("refits anisotropic sorted quads under perspective and releases replaced geometry", () => {
  const m = new GaussianSplatMesh({
    positions: new Float32Array([0, 0, -2, 0, 0, -4, 0, 0, 2]),
    covariances: new Float32Array(18).fill(0.02),
    colors: new Uint8Array(12).fill(255),
  });
  const camera = new PerspectiveCamera(),
    previous = m.geometry;
  m.updateSplats(camera, 40, 30);
  expect(previous.disposed).toBe(true);
  expect(m.geometry.vertexCount).toBe(8);
  expect(m.geometry.positions[2]).toBeCloseTo(-4);
  expect(m.geometry.positions[14]).toBeCloseTo(-2);
  expect(() => m.updateSplats(camera, 0, 30)).toThrow();
  m.scale.set(0, 1, 1);
  expect(() => m.updateSplats(camera, 40, 30)).toThrow();
  m.dispose();
  expect(m.geometry.disposed).toBe(true);
  expect(m.material.disposed).toBe(true);
});
