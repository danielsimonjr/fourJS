import { describe, expect, it } from "vitest";
import { GaussianSplatMesh } from "@fourjs/render";
import { GaussianSplat } from "../src/compat/addons/objects/GaussianSplat.js";

describe("GaussianSplat native sources", () => {
  it("bounds bare centers when a cloud has no colors or covariances", () => {
    const splat = new GaussianSplat(
      new GaussianSplatMesh({
        positions: new Float32Array([1, 2, 3]),
        covariances: new Float32Array(0),
      } as unknown as ConstructorParameters<typeof GaussianSplatMesh>[0]),
    );
    expect(splat.geometry.getAttribute("color")).toBeUndefined();
    splat.computeBoundingBox();
    expect(splat.boundingBox?.min.toArray()).toEqual([1, 2, 3]);
    expect(splat.boundingBox?.max.toArray()).toEqual([1, 2, 3]);
  });
});
