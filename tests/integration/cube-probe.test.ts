import { equirectangularToCube } from "@fourjs/assets";
import { Vector3 } from "@fourjs/math";
import { projectCubeToSH } from "@fourjs/render";
import { expect, it } from "vitest";

it("preserves three signed world-space lobes when projecting native HDR panorama faces", () => {
  const width = 128,
    height = 64;
  const data = new Float32Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const latitude = ((row + 0.5) / height - 0.5) * Math.PI;
    for (let col = 0; col < width; col++) {
      const longitude = ((col + 0.5) / width - 0.5) * 2 * Math.PI;
      data.set(
        [
          2 + Math.cos(latitude) * Math.cos(longitude),
          2 + Math.sin(latitude),
          2 + Math.cos(latitude) * Math.sin(longitude),
          1,
        ],
        (row * width + col) * 4,
      );
    }
  }
  const cube = equirectangularToCube({ width, height, data }, { faceSize: 16 });
  const field = projectCubeToSH(cube);
  for (const n of [
    new Vector3(1, 0, 0),
    new Vector3(-1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, -1, 0),
    new Vector3(0, 0, 1),
    new Vector3(0, 0, -1),
  ]) {
    const irradiance = field
      .getIrradianceAt(n, new Vector3())
      .scale(1 / Math.PI);
    for (const axis of ["x", "y", "z"] as const) {
      expect(irradiance[axis]).toBeCloseTo(2 + (n[axis] * 2) / 3, 3);
    }
  }
});
