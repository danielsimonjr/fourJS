import { expect, it } from "vitest";
import { createLdrawLoader } from "@fourjs/assets";
import { OrthographicCamera } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { instantiateLdraw } from "../src/ldraw.js";
import { mergeLdrawParts } from "../src/merge-ldraw.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches r187 world-space surface and edge batches, mirrored winding, normals and conditional controls", async () => {
  const source = await createLdrawLoader().load(
    new Response(
      [
        "0 FILE root.ldr",
        "1 4 1 0 0 2 0 0 0 1 0 0 0 1 part.dat",
        "1 4 0 3 0 -1 0 0 0 2 0 0 0 1 part.dat",
        "0 FILE part.dat",
        "0 BFC CERTIFY CCW",
        "3 16 0 0 0 1 0 1 0 1 0",
        "2 24 0 0 0 1 0 0",
        "5 24 0 0 0 1 0 0 0 1 1 0 1 -1",
      ].join("\n"),
    ),
    "root.ldr",
  );
  // The object LDrawUtils.mergeObject returns for the same parts.
  const ref = reference("merged parts");
  const flat = mergeLdrawParts(source);
  expect(flat.root.children).toHaveLength(0);
  expect(flat.root.step).toBe(ref.step);
  expect(flat.root.batches.map((b) => b.mode)).toEqual([
    "triangles",
    "lines",
    "conditional",
  ]);
  expect(flat.root.batches).toHaveLength(ref.batches.length);
  for (const [j, b] of flat.root.batches.entries()) {
    const g = ref.batches[j];
    expect(b.positions).toEqual(g.position);
    if (b.normals)
      b.normals.forEach((v, i) => expect(v).toBeCloseTo(g.normal[i], 6));
    if (b.controls)
      for (let i = 0; i < b.controls.length; i += 6) {
        expect(b.controls.slice(i, i + 3)).toEqual(g.control0.slice(i, i + 3));
        expect(b.controls.slice(i + 3, i + 6)).toEqual(
          g.control1.slice(i, i + 3),
        );
      }
  }
  const original = instantiateLdraw(source),
    merged = instantiateLdraw(flat),
    camera = new OrthographicCamera();
  for (const angle of [0, Math.PI / 2]) {
    camera.rotation.setFromAxisAngle(new Vector3(1, 0, 0), angle);
    for (const obj of [original, merged]) obj.updateConditionalLines(camera);
    const visibility = (obj) =>
      obj.meshes
        .filter((m) => m.geometry.indices)
        .flatMap((m) =>
          Array.from(m.geometry.indices)
            .filter((_, i) => i % 2 === 1)
            .map((i) => i % 2),
        );
    expect(visibility(merged)).toEqual(visibility(original));
  }
  expect(original.meshes).toHaveLength(6);
  expect(merged.meshes).toHaveLength(3);
  original.dispose();
  merged.dispose();
});

it("keeps locally redefined finishes separate and rejects incomplete primitive data", async () => {
  const asset = await createLdrawLoader().load(
    new Response("2 24 0 0 0 1 0 0"),
    "p.dat",
  );
  const line = asset.root.batches[0],
    other = { ...line, color: { ...line.color, finish: "METAL" } };
  const withBatches = (batches) => ({
    ...asset,
    root: { ...asset.root, batches },
  });
  expect(mergeLdrawParts(withBatches([line, other])).root.batches).toHaveLength(
    2,
  );
  expect(mergeLdrawParts(withBatches([])).root.batches).toHaveLength(0);
  for (const b of [
    { ...line, positions: new Float32Array(1) },
    { ...line, normals: new Float32Array(3) },
    { ...line, mode: "conditional" },
  ])
    expect(() => mergeLdrawParts(withBatches([b]))).toThrow(/aligned/);
});
