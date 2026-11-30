import { boxGeometry } from "@fourjs/geometry";
import { Matrix3 } from "@fourjs/math";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { expect, it } from "vitest";
import { exportMeshSceneGlb, exportMeshSceneUsdz } from "../src/index.js";

it("exports representable matrices and reports shear in each material exporter", () => {
  const texture = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 0, 0, 255),
  });
  const material = new StandardMaterial({ map: texture }),
    geometry = boxGeometry(),
    mesh = new Mesh(geometry, material);
  try {
    const matrix = new Matrix3().setUvTransform(0.1, 0.2, 2, 2, 0.3, 0.5, 0.5);
    material.setTextureTransform("map", { matrix });
    expect(
      exportMeshSceneGlb(mesh, { materials: true }).byteLength,
    ).toBeGreaterThan(0);
    expect(exportMeshSceneUsdz(mesh).byteLength).toBeGreaterThan(0);
    matrix.setUvTransform(0.1, 0.2, 2, 3, 0.3, 0.5, 0.5);
    material.setTextureTransform("map", { matrix });
    expect(() => exportMeshSceneGlb(mesh, { materials: true })).toThrow(
      /shear/,
    );
    expect(() => exportMeshSceneUsdz(mesh)).toThrow(/shear/);
  } finally {
    texture.dispose();
    geometry.dispose();
    material.dispose();
  }
});
