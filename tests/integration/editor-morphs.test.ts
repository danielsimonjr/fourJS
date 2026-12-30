import { describe, expect, it } from "vitest";
import { StandardMaterial } from "fourJS/materials";
import { Mesh } from "fourJS/render";
import { exportModel, importModels } from "../../examples/editor/formats.js";
import { modifyGeometry } from "../../examples/editor/geometry-modifiers.js";
import {
  buildImportedMesh,
  meshBuffers,
} from "../../examples/editor/imported-mesh.js";
import {
  bakeMorphs,
  editMorph,
  rememberMorphs,
} from "../../examples/editor/morph-targets.js";
import { load, object, readItem, save } from "../../examples/editor/project.js";
import type { MeshData } from "../../examples/editor/types.js";

function triangle(): MeshData {
  return {
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    tangents: [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    morphs: [
      { name: "Shift", weight: 0.25, positions: [2, 0, 0, 3, 0, 0, 2, 1, 0] },
      { name: "Lift", weight: 0.5, positions: [0, 4, 0, 1, 4, 0, 0, 5, 0] },
    ],
  };
}

describe("editor morph targets", () => {
  it.each(["glb", "gltf"])(
    "keeps the bind pose and both editable targets through %s and project reload",
    async (ext) => {
      const data = triangle();
      const group = buildImportedMesh({
        ...object("Mesh", [0, 0, 0]),
        mesh: data,
      });
      const [node] = group.children;
      if (!(node instanceof Mesh)) throw Error("Missing imported mesh.");
      try {
        expect(Array.from(node.geometry.positions.slice(0, 3))).toEqual([
          0.5, 2, 0,
        ]);
        expect(node.bindGeometry.positions[0]).toBe(0);
        const bytes = exportModel(group, ext);
        const imported = await importModels([
          new File([bytes], "targets." + ext),
        ]);
        const result = load(save({ name: "Targets", items: imported }));
        const mesh = result.items.find((i) => i.mesh)?.mesh;
        expect(mesh?.positions).toEqual(data.positions);
        expect(mesh?.morphs).toEqual(data.morphs);
      } finally {
        node.bindGeometry.dispose();
        if (node.material instanceof StandardMaterial) node.material.dispose();
        node.dispose();
      }
    },
  );

  it("imports relative geometry targets as editable absolute buffers", async () => {
    const source = triangle();
    const attribute = (array: number[]) => ({
      type: "Float32Array",
      itemSize: 3,
      array,
    });
    const data = {
      attributes: { position: attribute(source.positions) },
      morphTargetsRelative: true,
      morphAttributes: { position: [attribute([2, 0, 0, 2, 0, 0, 2, 0, 0])] },
    };
    const [item] = await importModels([
      new File([JSON.stringify({ data })], "triangle.json"),
    ]);
    expect(item.mesh?.positions).toEqual(source.positions);
    expect(item.mesh?.morphs).toEqual([
      { name: "Target 1", weight: 0, positions: source.morphs![0].positions },
    ]);
  });

  it("provides editable labels and zero weights for bare target buffers", () => {
    const data = triangle();
    const mesh = new Mesh(meshBuffers(data), new StandardMaterial());
    try {
      const copy: MeshData = { positions: data.positions };
      rememberMorphs(copy, mesh);
      expect(copy.morphs?.map((m) => [m.name, m.weight])).toEqual([
        ["Target 1", 0],
        ["Target 2", 0],
      ]);
    } finally {
      mesh.bindGeometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  });

  it("bakes the current blend and preserves the previous mesh for undo", () => {
    const data = triangle();
    const target = data.morphs![0];
    target.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0];
    target.tangents = [0, 0, 1, 0, 0, 1, 0, 0, 1];
    const next = editMorph(data, 0, { name: "Slide", weight: -0.5 });
    expect(next.morphs?.[0]).toMatchObject({ name: "Slide", weight: -0.5 });
    expect(next.morphs?.[0].positions).toBe(target.positions);
    expect(target).toMatchObject({ name: "Shift", weight: 0.25 });
    expect(() =>
      modifyGeometry(
        { ...object("Mesh", [0, 0, 0]), mesh: next },
        "Center geometry",
      ),
    ).toThrow(/Bake/);
    const geometry = meshBuffers(next);
    try {
      const baked = bakeMorphs(next, geometry);
      expect(baked.positions.slice(0, 3)).toEqual([-1, 2, 0]);
      expect(baked.normals?.slice(0, 3)).toEqual([0, -0.5, 1.5]);
      expect(baked.tangents?.slice(0, 4)).toEqual([1.5, 0, -0.5, 1]);
      expect(baked.uvs).toBe(data.uvs);
      expect(baked.morphs).toBeUndefined();
      expect(next.morphs).toHaveLength(2);
    } finally {
      geometry.dispose();
    }
  });

  it("rejects oversized, malformed and unsupported target streams", () => {
    const data = triangle();
    const target = data.morphs![0];
    const check = (morphs: MeshData["morphs"]) =>
      readItem({
        ...object("Mesh", [0, 0, 0]),
        mesh: { positions: data.positions, morphs },
      });
    expect(() => check(Array.from({ length: 5 }, () => target))).toThrow();
    for (const patch of [
      { weight: Infinity },
      { weight: -11 },
      { positions: [0, 0, 0] },
      { normals: data.normals },
      { tangents: target.positions },
      { name: "" },
    ]) {
      expect(() => check([{ ...target, ...patch }])).toThrow();
    }
    expect(() => editMorph(data, 0, { weight: NaN })).toThrow(/weight/);
    expect(() => editMorph(data, 1, { name: " " })).toThrow(/name/);
  });
});
