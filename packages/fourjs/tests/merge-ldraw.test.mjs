import { expect, it } from "vitest";
import * as T from "three";
import { LDrawUtils } from "three/addons/utils/LDrawUtils.js";
import { createLdrawLoader } from "@fourjs/assets";
import { OrthographicCamera } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { instantiateLdraw } from "../src/ldraw.js";
import { mergeLdrawParts } from "../src/merge-ldraw.js";

function reference(asset) {
  const materials = new Map();
  function build(part) {
    const group = new T.Group();
    group.matrixAutoUpdate = false;
    group.matrix.fromArray(part.matrix);
    for (const b of part.batches) {
      const g = new T.BufferGeometry().setAttribute(
        "position",
        new T.BufferAttribute(b.positions, 3),
      );
      if (b.normals)
        g.setAttribute("normal", new T.BufferAttribute(b.normals, 3));
      const key = [b.mode, b.color.name].join("/");
      if (!materials.has(key))
        materials.set(
          key,
          b.mode === "triangles"
            ? new T.MeshBasicMaterial()
            : new T.LineBasicMaterial(),
        );
      const child =
        b.mode === "triangles"
          ? new T.Mesh(g, materials.get(key))
          : new T.LineSegments(g, materials.get(key));
      if (b.controls) {
        child.isConditionalLine = true;
        const a = [],
          c = [],
          dir = [];
        for (let i = 0; i < b.positions.length; i += 6) {
          const p = b.controls.slice(i, i + 3),
            q = b.controls.slice(i + 3, i + 6);
          a.push(...p, ...p);
          c.push(...q, ...q);
          const d = b.positions
            .slice(i + 3, i + 6)
            .map((v, k) => v - b.positions[i + k]);
          dir.push(...d, ...d);
        }
        for (const [name, array] of [
          ["control0", a],
          ["control1", c],
          ["direction", dir],
        ])
          g.setAttribute(name, new T.Float32BufferAttribute(array, 3));
      }
      group.add(child);
    }
    for (const sub of part.children) group.add(build(sub));
    return group;
  }
  return LDrawUtils.mergeObject(build(asset.root));
}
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
  const ref = reference(source),
    flat = mergeLdrawParts(source);
  expect(flat.root.children).toHaveLength(0);
  expect(flat.root.step).toBe(ref.userData.constructionStep);
  expect(flat.root.batches.map((b) => b.mode)).toEqual([
    "triangles",
    "lines",
    "conditional",
  ]);
  expect(flat.root.batches).toHaveLength(ref.children.length);
  for (const [j, b] of flat.root.batches.entries()) {
    const g = ref.children[j].geometry;
    expect(b.positions).toEqual(g.attributes.position.array);
    if (b.normals)
      b.normals.forEach((v, i) =>
        expect(v).toBeCloseTo(g.attributes.normal.array[i], 6),
      );
    if (b.controls)
      for (let i = 0; i < b.controls.length; i += 6) {
        expect(b.controls.slice(i, i + 3)).toEqual(
          g.attributes.control0.array.slice(i, i + 3),
        );
        expect(b.controls.slice(i + 3, i + 6)).toEqual(
          g.attributes.control1.array.slice(i, i + 3),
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
