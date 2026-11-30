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
it("retains unquantized DC and signed float coefficients in the declared display space", () => {
  const harmonics = new Float32Array(12);
  harmonics[0] = 2;
  harmonics[6] = 1.5;
  const cloud = {
    ...base,
    sphericalHarmonics: harmonics,
    sphericalHarmonicsDegree: 1,
    colorSpace: "lin_rec709_display" as const,
  };
  const mesh = new GaussianSplatMesh(cloud),
    camera = new PerspectiveCamera();
  camera.position.set(0, 0, 3);
  mesh.updateSplats(camera, 33, 33);
  expect(mesh.geometry.colors![0]).toBeCloseTo(
    0.5 + 2 * 0.28209479177 - 1.5 * 0.4886025,
    5,
  );
  expect(mesh.geometry.colors![1]).toBe(0.5);
  const srgb = new GaussianSplatMesh({
    ...cloud,
    colorSpace: "srgb_rec709_display",
  });
  srgb.updateSplats(camera, 33, 33);
  expect(srgb.geometry.colors![1]).toBeCloseTo(0.21404114, 6);
  mesh.dispose();
  srgb.dispose();
  for (const degree of [0, 4])
    expect(() =>
      rasterizeGaussianSplats(
        { ...cloud, sphericalHarmonicsDegree: degree },
        new Matrix4(),
        1,
        1,
      ),
    ).toThrow();
});
it("orders overlapping off-axis splats by authored radial distance in world units", () => {
  const source = {
    positions: Float32Array.of(0, 0, -0.05, 0.2, 0, 0),
    covariances: Float32Array.of(1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1),
    colors: Uint8Array.of(0, 0, 255, 255, 255, 0, 0, 255),
    sortingMethod: "cameraDistance" as const,
  };
  const eye = new Vector3(0, 0, 1),
    identity = new Matrix4();
  const read = (scale: number) =>
    rasterizeGaussianSplats(source, identity, 1, 1, {
      localCameraPosition: eye,
      localToWorld: new Matrix4().makeScale(scale, 1, 1),
    }).data;
  expect(read(1)[0]).toBeGreaterThan(245);
  expect(read(2)[2]).toBe(255);
  expect(
    rasterizeGaussianSplats(source, identity, 1, 1, {
      localCameraPosition: eye,
    }).data,
  ).toEqual(read(1));
  expect(() => rasterizeGaussianSplats(source, identity, 1, 1)).toThrow(
    /camera/,
  );
});
