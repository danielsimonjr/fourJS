import { readFile } from "node:fs/promises";
import { createUsdLoader } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/usd.js";
async function load(body: string) {
  return instantiateUsd(
    await createUsdLoader().load(
      new Response("#usda 1.0\n" + body),
      "draws.usda",
    ),
  );
}
it("imports indexed point colors, distinct curves and explicit closure", async () => {
  const s = await load(
    'def Points "P" { point3f[] points=[(0,0,0),(2,1,0)] color3f[] primvars:displayColor=[(1,0,0),(0,1,0)] (interpolation="vertex") int[] primvars:displayColor:indices=[1,0] } def BasisCurves "C" { uniform token type="linear" uniform token wrap="periodic" int[] curveVertexCounts=[3,2] point3f[] points=[(0,0,0),(1,0,0),(2,0,0),(3,0,0),(4,0,0)] float[] primvars:displayOpacity=[1,0.5] (interpolation="uniform") }',
  );
  const [p, c] = s.meshes.map((m) => m.geometry);
  expect(p.mode).toBe("points");
  expect([...p.colors!]).toEqual([0, 1, 0, 1, 1, 0, 0, 1]);
  expect(c.mode).toBe("lines");
  expect([...c.positions].filter((_, i) => i % 3 === 0)).toEqual([
    0, 1, 1, 2, 2, 0, 3, 4, 4, 3,
  ]);
  expect(c.colors?.at(-1)).toBe(0.5);
  s.dispose();
  expect(c.disposed).toBe(true);
});
it("rejects inconsistent linear curve counts", async () => {
  await expect(
    load(
      'def BasisCurves "C" { uniform token type="linear" int[] curveVertexCounts=[3] point3f[] points=[(0,0,0),(1,0,0)] }',
    ),
  ).rejects.toThrow("topology");
});

it("retains authored diameters per native vertex, including periodic closure and primvar precedence", async () => {
  const s = await load(
    'def BasisCurves "C" { uniform token type="linear" uniform token wrap="periodic" int[] curveVertexCounts=[3] point3f[] points=[(0,0,0),(1,0,0),(0,1,0)] float[] widths=[1,2,3] } def Points "P" { point3f[] points=[(2,0,0)] float[] widths=[5] float[] primvars:widths=[7] }',
  );
  expect(s.meshes[0].metadata.usdWidths).toEqual(
    Float32Array.of(1, 2, 2, 3, 3, 1),
  );
  expect(s.meshes[1].metadata.usdWidths).toEqual(Float32Array.of(7));
  s.dispose();
});

it("reads indexed primvar normals ahead of the built-in normal stream", async () => {
  const s = await load(
    'def Points "P" { point3f[] points=[(0,0,0),(1,0,0)] normal3f[] normals=[(0,0,1),(0,0,1)] normal3f[] primvars:normals=[(1,0,0),(0,1,0)] (interpolation="vertex") int[] primvars:normals:indices=[1,0] }',
  );
  expect([...s.meshes[0].geometry.normals!]).toEqual([0, 1, 0, 1, 0, 0]);
  s.dispose();
});

it.each([
  ["nonperiodic", 2],
  ["pinned", 2],
  ["periodic", 6],
] as const)(
  "preserves OpenUSD segment counts for singleton %s curves",
  async (wrap, drawCount) => {
    const s = await load(
      'def BasisCurves "C" { uniform token type="linear" uniform token wrap="' +
        wrap +
        '" int[] curveVertexCounts=[1,2] point3f[] points=[(0,0,0),(1,0,0),(2,0,0)] } def Points "Empty" {}',
    );
    expect(s.meshes[0].geometry.drawCount).toBe(drawCount);
    expect(s.meshes[1].geometry.drawCount).toBe(0);
    s.dispose();
  },
);

it("retains exact signed 64-bit point IDs", async () => {
  const s = await load(
    'def Points "P" { point3f[] points=[(0,0,0),(1,0,0),(2,0,0)] int64[] ids=[-9223372036854775808,42,9223372036854775807] }',
  );
  expect(s.meshes[0].metadata.usdPointIds).toEqual(
    BigInt64Array.of(-(1n << 63n), 42n, (1n << 63n) - 1n),
  );
  s.dispose();
});

it("materializes the OpenUSD binary point IDs without losing integer precision", async () => {
  const bytes = await readFile(
    new URL("./fixtures/usd/id-points.usdc", import.meta.url),
  );
  const s = instantiateUsd(
    await createUsdLoader().load(
      new Response(Uint8Array.from(bytes)),
      "id-points.usdc",
    ),
  );
  expect(s.meshes[0].geometry.mode).toBe("points");
  expect(s.meshes[0].metadata.usdPointIds).toEqual(
    BigInt64Array.of(2n ** 53n + 1n, -(2n ** 63n), 2n ** 63n - 1n),
  );
  s.dispose();
});
