import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Renderable } from "@fourjs/render";
import { expect, it } from "vitest";
import { exportMeshSceneUsdz } from "../src/usdz.js";

it("authors indexed points and disconnected line segments in draw order", () => {
  for (const mode of ["points", "lines"] as const) {
    const g = new BufferGeometry({
      mode,
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0),
      colors: Float32Array.of(1, 0, 0, 1, 0, 1, 0, 0.5, 0, 0, 1, 0),
      indices: Uint16Array.of(2, 1, 0, 1),
    });
    const bytes = exportMeshSceneUsdz(new Renderable(g, new UnlitMaterial()));
    const stage = new TextDecoder().decode(bytes);
    expect(stage).toContain(
      mode === "points"
        ? 'def Points "Geometry"'
        : 'def BasisCurves "Geometry"',
    );
    expect(stage).toContain(
      "points = [(2, 0, 0), (1, 0, 0), (0, 0, 0), (1, 0, 0)]",
    );
    expect(stage).toContain("displayOpacity = [0, 0.5, 1, 0.5]");
    if (mode === "lines") expect(stage).toContain("curveVertexCounts = [2,2]");
  }
});
