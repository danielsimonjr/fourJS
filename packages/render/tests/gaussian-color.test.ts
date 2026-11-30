import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { rasterizeGaussianSplats } from "../src/gaussian-raster.js";
import { GaussianSplatMesh } from "../src/gaussian-mesh.js";
import { PerspectiveCamera } from "@fourjs/scene";
const base = {
  positions: new Float32Array(3),
  covariances: new Float32Array([1, 0, 0, 1, 0, 1]),
  colors: new Uint8Array([128, 128, 128, 255]),
};
it("adds the zonal coefficient of each band along the view axis and preserves alpha", () => {
  for (const [degree, index, weight] of [
    [1, 1, 0.4886025],
    [2, 5, 0.630783],
    [3, 11, 0.7463526],
  ]) {
    const harmonics = new Uint8Array(3 * degree * (degree + 2)).fill(128);
    harmonics[index * 3] = 192;
    const cloud = { ...base, harmonicDegree: degree, harmonics };
    for (const sign of [-1, 1]) {
      const color = rasterizeGaussianSplats(cloud, new Matrix4(), 1, 1, {
        localCameraPosition: new Vector3(0, 0, -sign),
      }).data;
      expect(color[0]).toBe(
        Math.round(128 + 255 * 0.5 * weight * sign ** degree),
      );
      expect([...color.slice(1)]).toEqual([128, 128, 255]);
    }
    expect(() => rasterizeGaussianSplats(cloud, new Matrix4(), 1, 1)).toThrow();
  }
});
it("uses the camera in mesh coordinates for native GPU vertex colors", () => {
  const harmonics = new Uint8Array(9).fill(128);
  harmonics[6] = 192;
  const mesh = new GaussianSplatMesh({ ...base, harmonics, harmonicDegree: 1 }),
    camera = new PerspectiveCamera();
  camera.position.set(2, 0, 4);
  mesh.position.set(2, 0, 0);
  mesh.updateSplats(camera, 31, 31);
  const a = mesh.geometry.colors![0];
  mesh.position.set(1, 0, 0);
  mesh.updateSplats(camera, 31, 31);
  expect(mesh.geometry.colors![0]).toBeGreaterThan(a);
  mesh.dispose();
  expect(() =>
    rasterizeGaussianSplats(
      { ...base, harmonicDegree: 1 },
      new Matrix4(),
      1,
      1,
    ),
  ).toThrow();
});
