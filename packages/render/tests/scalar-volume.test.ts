import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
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
