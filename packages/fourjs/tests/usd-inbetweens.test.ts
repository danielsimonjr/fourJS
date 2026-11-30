import { readFile } from "node:fs/promises";
import { createUsdLoader } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/usd.js";
import { exportMeshSceneUsdz } from "../src/usdz.js";

const source = await readFile(
  new URL("./fixtures/usd/inbetween-shapes.usda", import.meta.url),
  "utf8",
);
const load = async (text: string) =>
  instantiateUsd(
    await createUsdLoader().load(new Response(text), "shape.usda"),
  );
it("matches OpenUSD subshape interpolation, extrapolation, animation and sparse draw remapping", async () => {
  const s = await load(
    source.replace("0: [1, 0]", "0: [1, -2]").replace("1: [0, 1]", "1: [0, 2]"),
  );
  const mesh = s.meshes[0];
  for (const [weight, x, y] of [
    [-2, -7, 0],
    [-0.5, -1, 0],
    [0, 1, 0],
    [0.25, 2, 0],
    [0.5, 3, 0],
    [0.75, 2, 1],
    [1, 1, 2],
    [1.5, -1, 4],
  ]) {
    s.timeline.setTime((weight + 2) / 4);
    expect([...mesh.geometry.positions.slice(6, 9)]).toEqual([x, y, 0]);
  }
  expect(mesh.metadata.usdBlendShapes).toEqual(["Smile", "Smile_half"]);
  const base = mesh.bindGeometry.normals!,
    corrective = mesh.bindGeometry.extraMorphTargets![0].normals!;
  expect(corrective[7] - base[7]).toBe(1);
  const bytes = exportMeshSceneUsdz(s.scene);
  const result = instantiateUsd(
    await createUsdLoader().load(new Response(bytes), "pose.usdz"),
  );
  expect([...result.meshes[0].geometry.positions]).toEqual([
    ...mesh.geometry.positions,
  ]);
  result.dispose();
  s.dispose();
});
it("supports negative authored knots and validates duplicated and unrepresentable knots", async () => {
  const negative = await load(
    source
      .replace("weight = 0.5", "weight = -1")
      .replace("0: [1, 0]", "0: [1, -0.5]"),
  );
  negative.timeline.setTime(0);
  expect([...negative.meshes[0].geometry.positions.slice(6, 9)]).toEqual([
    2, 0, 0,
  ]);
  negative.dispose();
  for (const w of [0, 1])
    await expect(
      load(source.replace("weight = 0.5", "weight = " + w)),
    ).rejects.toThrow("knot weight");
  const more = [0.2, 0.3, 0.4]
    .map(
      (w, i) =>
        "point3f[] inbetweens:extra" + i + " = [(0,0,0)] (weight = " + w + ")",
    )
    .join("\n");
  await expect(
    load(
      source.replace(
        "uniform int[] pointIndices",
        more + "\nuniform int[] pointIndices",
      ),
    ),
  ).rejects.toThrow("native morph target limit");
});
