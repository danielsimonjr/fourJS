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

it("writes authored USD widths in indexed draw order", () => {
  const g = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(0, 0, 0, 2, 0, 0),
    indices: Uint16Array.of(1, 0, 1),
  });
  const mesh = new Renderable(g, new UnlitMaterial());
  mesh.metadata.usdWidths = Float32Array.of(0.5, 2);
  expect(new TextDecoder().decode(exportMeshSceneUsdz(mesh))).toContain(
    'float[] widths = [2, 0.5, 2] (interpolation = "vertex")',
  );
  mesh.metadata.usdWidths = [1, -1];
  expect(() => exportMeshSceneUsdz(mesh)).toThrow("diameter");
});

it.each(["points", "lines", "triangles"] as const)(
  "rejects stale %s draw indices before writing the stage",
  (mode) => {
    const indices = Uint16Array.of(0, 1, 2, 0, 1, 2);
    const g = new BufferGeometry({
      mode,
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0),
      indices,
    });
    indices[0] = 3;
    expect(() =>
      exportMeshSceneUsdz(new Renderable(g, new UnlitMaterial())),
    ).toThrow("outside the vertex stream");
  },
);

it("refuses nonfinite components introduced by direct edits to geometry streams", () => {
  const geometry = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(0, 0, 0),
    colors: Float32Array.of(1, 1, 1, 1),
  });
  const mesh = new Renderable(geometry, new UnlitMaterial());
  geometry.positions[0] = Infinity;
  expect(() => exportMeshSceneUsdz(mesh)).toThrow("finite components");
  geometry.positions[0] = 0;
  geometry.colors![3] = NaN;
  expect(() => exportMeshSceneUsdz(mesh)).toThrow("finite components");
});

it("preserves full precision point identifiers in draw order", () => {
  const mesh = new Renderable(
    new BufferGeometry({
      mode: "points",
      positions: Float32Array.of(0, 0, 0, 1, 0, 0),
      indices: Uint16Array.of(1, 0),
    }),
    new UnlitMaterial(),
  );
  mesh.metadata.usdPointIds = BigInt64Array.of(-(1n << 63n), (1n << 63n) - 1n);
  expect(new TextDecoder().decode(exportMeshSceneUsdz(mesh))).toContain(
    "int64[] ids = [9223372036854775807, -9223372036854775808]",
  );
});
