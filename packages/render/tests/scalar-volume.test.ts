import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  scalarVolumeParameters,
  Texture,
  type ScalarVolume,
} from "../src/index.js";
it("packs the normalized clip convention, validates input textures and physical display limits", () => {
  const data = new Texture({
      width: 2,
      height: 3,
      depth: 4,
      dimension: "3d",
      format: "r8unorm",
    }),
    colorMap = new Texture({ width: 8, height: 1 });
  const v: ScalarVolume = { data, colorMap, mode: "mip" },
    camera = new PerspectiveCamera();
  try {
    const first = scalarVolumeParameters(v, camera);
    expect([...first.slice(16, 24)]).toEqual([2, 3, 4, 0, 0, 1, 0.5, 8]);
    camera.updateProjectionMatrix("reversed-zero-to-one");
    expect(scalarVolumeParameters(v, camera)).toEqual(first);
    expect([
      ...scalarVolumeParameters(
        {
          ...v,
          mode: "isosurface",
          threshold: -3,
          colorLimits: [-4, 12],
          matrixWorld: new Matrix4().makeTranslation(1, 2, 3),
        },
        camera,
      ).slice(16, 24),
    ]).toEqual([2, 3, 4, 1, -4, 12, -3, 8]);
    expect(() =>
      scalarVolumeParameters(
        { ...v, matrixWorld: new Matrix4().makeScale(0, 0, 0) },
        camera,
      ),
    ).toThrow(/Singular/);
    expect(() =>
      scalarVolumeParameters({ ...v, colorLimits: [1, 1] }, camera),
    ).toThrow(/limits/);
    expect(() =>
      scalarVolumeParameters({ ...v, threshold: NaN }, camera),
    ).toThrow(/threshold/);
    expect(() =>
      scalarVolumeParameters({ ...v, colorMap: data }, camera),
    ).toThrow(/colormap/);
    expect(() =>
      scalarVolumeParameters({ ...v, data: colorMap }, camera),
    ).toThrow(/3D texture/);
    data.dispose();
    expect(() => scalarVolumeParameters(v, camera)).toThrow(/3D texture/);
  } finally {
    data.dispose();
    colorMap.dispose();
  }
});

it("packs emission-march parameters and rejects invalid steps, tints and scales", () => {
  const data = new Texture({
      width: 16,
      height: 16,
      depth: 16,
      dimension: "3d",
      format: "rgba16float",
    }),
    colorMap = new Texture({ width: 1, height: 1 });
  const camera = new PerspectiveCamera();
  camera.position.set(0.9375, 0.9375, 1.4375);
  camera.lookAt(new Vector3(0.9375, 0.9375, -10));
  const matrixWorld = new Matrix4()
    .makeTranslation(0.46875, 0.46875, 0.46875)
    .scale(new Vector3(1 / 16, 1 / 16, 1 / 16));
  const volume: ScalarVolume = {
    data,
    colorMap,
    mode: "emission",
    steps: 8,
    scattering: [1, 0, 0],
    matrixWorld,
  };
  try {
    camera.updateViewMatrix();
    const view = camera.viewMatrix.clone();
    const matrixSnapshot = matrixWorld.clone();
    const values = scalarVolumeParameters(volume, camera);
    expect(values.length).toBe(56);
    expect(values[19]).toBe(2);
    expect(values[32]).toBe(0);
    expect(values[33]).toBe(8);
    expect(values[44]).toBeCloseTo(1 / 16, 12);
    expect([...values.slice(36, 39)]).toEqual([1, 0, 0]);
    // The camera sits on the box's entry face: voxel-space position (7.5, 7.5, 15.5).
    expect(values[40]).toBeCloseTo(7.5, 6);
    expect(values[41]).toBeCloseTo(7.5, 6);
    expect(values[42]).toBeCloseTo(15.5, 6);
    // Packing must not mutate caller state.
    expect(camera.viewMatrix.equals(view)).toBe(true);
    expect(matrixWorld.elements).toEqual(matrixSnapshot.elements);
    expect(() =>
      scalarVolumeParameters({ ...volume, mode: "mip" }, camera),
    ).toThrow(/require emission mode/);
    expect(() =>
      scalarVolumeParameters(
        { ...volume, mode: "isosurface", steps: 8 },
        camera,
      ),
    ).toThrow(/require emission mode/);
    expect(() =>
      scalarVolumeParameters(
        { ...volume, mode: "mip", steps: undefined, scattering: [1, 1, 1] },
        camera,
      ),
    ).toThrow(/require emission mode/);
    expect(() =>
      scalarVolumeParameters({ ...volume, steps: undefined }, camera),
    ).toThrow(/integer steps/);
    expect(() =>
      scalarVolumeParameters({ ...volume, steps: 0 }, camera),
    ).toThrow(/integer steps/);
    expect(() =>
      scalarVolumeParameters({ ...volume, steps: 24.5 }, camera),
    ).toThrow(/integer steps/);
    expect(() =>
      scalarVolumeParameters({ ...volume, steps: 888 }, camera),
    ).toThrow(/integer steps/);
    expect(() =>
      scalarVolumeParameters(
        { ...volume, scattering: [1, Number.NaN, 0] },
        camera,
      ),
    ).toThrow(/scattering tint/);
    const scaled = new Matrix4().makeScale(1, 2, 3);
    expect([
      ...scalarVolumeParameters(
        { ...volume, matrixWorld: scaled },
        camera,
      ).slice(44),
    ]).toEqual([1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0]);
    for (const index of [3, 7, 11, 15]) {
      const projective = scaled.clone();
      projective.elements[index] = 0.125;
      expect(() =>
        scalarVolumeParameters({ ...volume, matrixWorld: projective }, camera),
      ).toThrow(/affine/);
    }
    const stretched = scalarVolumeParameters(
      {
        ...volume,
        matrixWorld: new Matrix4().makeTranslation(1, 2, 3),
        scattering: undefined,
      },
      camera,
    );
    expect(stretched[44]).toBe(1);
    expect(stretched[36]).toBe(1);
    expect(stretched[40]).toBeCloseTo(-0.0625, 6);
    expect(stretched[41]).toBeCloseTo(-1.0625, 6);
    expect(stretched[42]).toBeCloseTo(-1.5625, 6);
  } finally {
    data.dispose();
    colorMap.dispose();
  }
});
