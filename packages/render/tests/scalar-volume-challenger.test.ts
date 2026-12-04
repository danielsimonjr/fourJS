import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  scalarVolumeParameters,
  Texture,
  type ScalarVolume,
} from "../src/index.js";

/**
 * Challenger review of #1404's `ScalarVolume` emission mode.
 *
 * These cases attack the *validation* surface rather than either renderer: a
 * `scattering` triple that is not three numbers, and a `matrixWorld` that is
 * sheared (equal column lengths, non-orthogonal axes). Both currently get past
 * `scalarVolumeParameters`, which would hand the shader a NaN tint or a wrong
 * voxel scale. Nothing here reads a renderer.
 */

function fixture() {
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
    scattering: [1, 1, 1],
    matrixWorld,
  };
  const dispose = () => {
    data.dispose();
    colorMap.dispose();
  };
  return { volume, camera, dispose };
}

it("refuses a scattering tint that is not exactly three finite channels", () => {
  const { volume, camera, dispose } = fixture();
  try {
    // A truncated triple packs `[1, 2, NaN]` into the uniform block: the shader
    // then multiplies one channel by NaN, so the texel silently goes black or
    // undefined instead of raising the documented "finite scattering tint".
    expect(
      () =>
        scalarVolumeParameters(
          {
            ...volume,
            scattering: [1, 2] as unknown as readonly [number, number, number],
          },
          camera,
        ),
      "a two-channel scattering tint must be refused",
    ).toThrow(RangeError);
    // A four-channel tuple drops the fourth value on the floor, so the caller's
    // intent is silently truncated rather than rejected.
    expect(
      () =>
        scalarVolumeParameters(
          {
            ...volume,
            scattering: [1, 2, 3, 4] as unknown as readonly [
              number,
              number,
              number,
            ],
          },
          camera,
        ),
      "a four-channel scattering tint must be refused",
    ).toThrow(RangeError);
    // An empty tuple packs `[NaN, NaN, NaN]`.
    expect(
      () =>
        scalarVolumeParameters(
          {
            ...volume,
            scattering: [] as unknown as readonly [number, number, number],
          },
          camera,
        ),
      "an empty scattering tint must be refused",
    ).toThrow(RangeError);
    // Non-iterable values reach `.every` and throw a TypeError, not the
    // documented RangeError with its message.
    expect(
      () =>
        scalarVolumeParameters(
          {
            ...volume,
            scattering: "red" as unknown as readonly [number, number, number],
          },
          camera,
        ),
      "a non-array scattering tint must be refused as a RangeError",
    ).toThrow(RangeError);
    expect(
      () =>
        scalarVolumeParameters(
          {
            ...volume,
            scattering: null as unknown as readonly [number, number, number],
          },
          camera,
        ),
      "a null scattering tint must be refused as a RangeError",
    ).toThrow(RangeError);
  } finally {
    dispose();
  }
});

it("refuses a sheared matrixWorld whose columns happen to share one length", () => {
  const { volume, camera, dispose } = fixture();
  try {
    // Columns 0 and 1 are each unit length but 45 degrees apart, so this matrix
    // is a shear: the box is no longer a cube and one world unit is not one
    // voxel along every axis. Averaging the three column lengths (1) hides the
    // shear, so the march proceeds with a world step that is wrong per axis.
    const s = Math.SQRT1_2;
    const shear = new Matrix4();
    shear.elements.set([1, 0, 0, 0, s, s, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(
      () => scalarVolumeParameters({ ...volume, matrixWorld: shear }, camera),
      "a sheared matrixWorld must be refused by the uniform-scale check",
    ).toThrow(/uniform/i);
  } finally {
    dispose();
  }
});
