import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createFbxLoader } from "@fourjs/assets";
import { instantiateFbx } from "../src/fbx.js";
const bytes = new Uint8Array(
  readFileSync(
    new URL("../../assets/tests/fixtures/fbx/morph_test.fbx", import.meta.url),
  ),
);
it("places native morph streams on indexed and material-split draws and updates shared weights", async () => {
  const a = await createFbxLoader().load(new Response(bytes), "m.fbx");
  const g = a.meshes[0],
    ch = a.morphChannels!.get(g.id)![0],
    model = a.models.find((m) => m.meshIds.includes(g.id))!;
  g.renderGeometry!.materialIndices![0] = 2;
  const out = instantiateFbx(a);
  expect(out.meshes.length).toBeGreaterThan(1);
  const [first, second] = out.meshes;
  expect(first.morphTargetWeights).toBe(second.morphTargetWeights);
  expect(first.bindGeometry.positions1?.length).toBe(
    first.geometry.positions.length,
  );
  out.setMorphPercent(model.id, ch.id, 50);
  expect(first.morphTargetWeights![0]).toBe(0.5);
  expect(() => out.setMorphPercent(model.id, "missing", 10)).toThrow();
  out.dispose();
});
it("uses independently writable CPU geometry beyond four targets and retains source range indices", async () => {
  const a = await createFbxLoader().load(new Response(bytes), "m.fbx");
  const g = a.meshes[0],
    base = g.renderGeometry!,
    ch = a.morphChannels!.get(g.id)![0],
    model = a.models.find((m) => m.meshIds.includes(g.id))!;
  for (const split of [false, true]) {
    if (split) base.materialIndices![0] = 2;
    const channels = Array.from({ length: 5 }, (_, i) => ({
      ...ch,
      id: "shape" + i,
      targets: [
        {
          ...ch.targets[0],
          positions: base.positions.map(
            (v, j) => v + (j % 3 === 0 ? i + 1 : 0),
          ),
        },
      ],
    }));
    const out = instantiateFbx({
      ...a,
      morphChannels: new Map([[g.id, channels]]),
    });
    const mesh = out.meshes[0];
    const before = mesh.geometry.positions.slice();
    out.setMorphPercent(model.id, "shape4", 50);
    Array.from(mesh.geometry.positions).forEach((v, i) =>
      expect(v).toBeCloseTo(before[i] + (i % 3 === 0 ? 2.5 : 0)),
    );
    out.setMorphPercent(model.id, "shape4", 0);
    expect(mesh.geometry.positions).toEqual(before);
    out.dispose();
  }
});
it("preserves independently authored position and normal targets on material ranges", async () => {
  const asset = await createFbxLoader().load(new Response(bytes), "shape.fbx");
  const mesh = asset.meshes[0];
  const base = mesh.renderGeometry!;
  const ch = asset.morphChannels!.get(mesh.id)![0];
  base.materialIndices![0] = 2;
  const normals = new Float32Array(base.positions.length).fill(0.25);
  const channels = [undefined, normals, undefined].map((normal, i) => ({
    ...ch,
    id: String(i),
    targets: [{ ...ch.targets[0], normals: normal }],
  }));
  const out = instantiateFbx({
    ...asset,
    morphChannels: new Map([[mesh.id, channels]]),
  });
  for (const draw of out.meshes) {
    const targets = draw.bindGeometry.extraMorphTargets!;
    expect(targets).toHaveLength(2);
    expect(targets[0].normals).toEqual(
      new Float32Array(draw.bindGeometry.positions.length).fill(0.25),
    );
    expect(targets[1].normals).toBeUndefined();
  }
  out.dispose();
});
