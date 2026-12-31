import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Ray, Vector3 } from "@fourjs/math";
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

it("returns source indices and clipped world distances with no camera preparation", () => {
  const splats = new GaussianSplatMesh({
    positions: new Float32Array([0, 0, 0, 0, 0, -2]),
    covariances: new Float32Array([
      0.04, 0, 0, 0.04, 0, 0.04, 0.04, 0, 0, 0.04, 0, 0.04,
    ]),
    colors: new Uint8Array(8).fill(255),
  });
  const q = {
    ray: new Ray(new Vector3(0, 0, 3), new Vector3(0, 0, -5)),
    near: 3,
    far: 10,
  };
  const found: { index: number; distance: number }[] = [];
  try {
    splats.raycast(q, found);
    expect(found.map((h) => h.index)).toEqual([1]);
    expect(found[0].distance).toBeCloseTo(4.6, 3);
    found.length = 0;
    q.ray.direction.set(0, 0, 0);
    splats.raycast(q, found);
    expect(found).toHaveLength(0);
    q.ray.direction.set(0, 0, -1);
    splats.scale.set(0, 1, 1);
    splats.raycast(q, found);
    expect(found).toHaveLength(0);
  } finally {
    splats.dispose();
  }
});

it("releases only generated footprints and materials when callers provide replacements", () => {
  const mesh = new GaussianSplatMesh({
    positions: new Float32Array([0, 0, -2]),
    covariances: new Float32Array(6).fill(0.02),
    colors: new Uint8Array(4).fill(255),
  });
  const first = mesh.geometry;
  const material = mesh.material;
  const replacement = new BufferGeometry({ positions: new Float32Array() });
  const surface = new UnlitMaterial();
  mesh.material = surface;
  mesh.geometry = replacement;
  mesh.updateSplats(new PerspectiveCamera(), 40, 30);
  expect(first.disposed).toBe(true);
  expect(replacement.disposed).toBe(false);
  const projected = mesh.geometry;
  mesh.geometry = replacement;
  mesh.dispose();
  expect(projected.disposed).toBe(true);
  expect(material.disposed).toBe(true);
  expect(surface.disposed).toBe(false);
  expect(replacement.disposed).toBe(false);
  replacement.dispose();
  surface.dispose();
});
