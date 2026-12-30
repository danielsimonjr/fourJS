import { describe, expect, it } from "vitest";
import { StandardMaterial } from "fourJS/materials";
import { Mesh } from "fourJS/render";
import { Bone, Skeleton } from "fourJS/scene";
import { SceneEditorSession } from "fourJS/ui/editor";
import { exportModel, importModels } from "../../examples/editor/formats.js";
import { modifyGeometry } from "../../examples/editor/geometry-modifiers.js";
import { hierarchy } from "../../examples/editor/hierarchy.js";
import {
  buildImportedMesh,
  meshBuffers,
} from "../../examples/editor/imported-mesh.js";
import {
  bakeMorphs,
  editMorph,
  morphPlayback,
  rememberMorphs,
} from "../../examples/editor/morph-targets.js";
import { authoredPose, keyed, pose } from "../../examples/editor/motion.js";
import { load, object, readItem, save } from "../../examples/editor/project.js";
import {
  initialSettings,
  type EditorSettings,
  type Item,
  type MeshData,
} from "../../examples/editor/types.js";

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

function animatedMesh() {
  const start = keyed({ ...object("Mesh", [0, 0, 0]), mesh: triangle() }, 0);
  return keyed(
    { ...start, position: [2, 0, 0], sampledWeights: [1.25, -0.5] },
    2,
  );
}

describe("animated editor morphs", () => {
  it("interpolates the full pose and keys the preview without changing the bind weights", () => {
    const item = animatedMesh();
    expect(pose(item, -1).sampledWeights).toEqual([0.25, 0.5]);
    expect(pose(item, 3).sampledWeights).toEqual([1.25, -0.5]);
    const preview = pose(item, 1);
    expect(preview.position).toEqual([1, 0, 0]);
    expect(preview.sampledWeights).toEqual([0.75, 0]);
    expect(preview.mesh).toBe(item.mesh);
    const saved = keyed(preview, 1.00023, true);
    expect(saved.keyframes?.[1]).toMatchObject({
      time: 1.00023,
      weights: [0.75, 0],
      position: [1, 0, 0],
    });
    expect(saved).not.toHaveProperty("sampledWeights");
    expect(saved.mesh).toBe(item.mesh);
    expect(saved.mesh?.morphs?.map((m) => m.weight)).toEqual([0.25, 0.5]);
    expect(item.keyframes).toHaveLength(2);
    expect(save({ name: "Preview", items: [preview] })).not.toContain(
      "sampledWeights",
    );
    const [copy] = load(save({ name: "Animated", items: [saved] })).items;
    expect(copy.keyframes).toEqual(saved.keyframes);
    expect(pose(copy, 1.00023).sampledWeights).toEqual([0.75, 0]);
  });

  it("retains static defaults for legacy transform-only keys and rejects mismatched targets", () => {
    const item = animatedMesh();
    const [first, last] = item.keyframes!;
    const legacy = { ...first, weights: undefined };
    expect(
      pose({ ...item, keyframes: [legacy] }, 1).sampledWeights,
    ).toBeUndefined();
    expect(
      pose({ ...item, keyframes: [legacy, last] }, 1).sampledWeights,
    ).toEqual([0.75, 0]);
    for (const weights of [
      [0],
      [0, 0, 0],
      [11, 0],
      [0, NaN],
      [-Infinity, 0],
      ["1", 0],
    ])
      expect(() =>
        readItem({ ...item, keyframes: [{ ...first, weights }] }),
      ).toThrow();
    expect(() =>
      readItem({ ...item, mesh: { positions: triangle().positions } }),
    ).toThrow();
  });

  it("keeps sampled weights when moving a child out of an animated group and undoing edits", () => {
    const parent = keyed(object("Group", [3, 0, 0]), 1);
    const item = { ...animatedMesh(), parentId: parent.id };
    const session = new SceneEditorSession<Item, EditorSettings>({
      name: "Parent",
      settings: initialSettings,
      items: [parent, item],
    });
    const edit = hierarchy(session, () => {});
    edit.reparent(item);
    const child = session.selected!;
    expect(child.keyframes?.[1]).toMatchObject({
      time: 1,
      position: [4, 0, 0],
      weights: [0.75, 0],
    });
    const current = pose(child, 1);
    const next = authoredPose({ ...current, sampledWeights: [0.75, 0.6] });
    expect(next.mesh?.morphs?.[0].positions).toBe(
      child.mesh?.morphs?.[0].positions,
    );
    expect(next.mesh?.morphs?.map((m) => m.weight)).toEqual([0.75, 0.6]);
    expect(next).not.toHaveProperty("sampledWeights");
    edit.moveTogether({ ...current, position: [4, 1, 0] });
    expect(session.selected).not.toHaveProperty("sampledWeights");
    expect(session.selected?.mesh?.morphs?.map((m) => m.weight)).toEqual([
      0.75, 0,
    ]);
    session.undo();
    expect(session.selected?.mesh?.morphs?.map((m) => m.weight)).toEqual([
      0.25, 0.5,
    ]);
    session.undo();
    expect(session.items[1]).toEqual(item);
  });

  it.each([false, true])(
    "reuses live weights through scrub, export and stop (skin = %s)",
    (skinned) => {
      const item = animatedMesh();
      if (skinned)
        item.mesh!.skin = {
          bones: ["Joint"],
          inverseBindMatrices: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          joints: Array(12).fill(0),
          weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        };
      const [mesh] = buildImportedMesh(item).children;
      if (!(mesh instanceof Mesh)) throw Error("Missing mesh.");
      if (skinned) mesh.skeleton = new Skeleton([new Bone()]);
      const live = mesh.morphTargetWeights;
      const runtime = morphPlayback(mesh)!;
      const positions = () =>
        Array.from(
          (skinned ? mesh.geometry : runtime.source).positions.slice(0, 3),
        );
      try {
        expect(positions()).toEqual([0.5, 2, 0]);
        runtime.update(pose(item, 1).sampledWeights);
        expect(positions()).toEqual([1.5, 0, 0]);
        expect(runtime.update(pose(item, 1).sampledWeights)).toBe(false);
        runtime.useBindWeights(true);
        expect(Array.from(live!)).toEqual([0.25, 0.5]);
        expect(mesh.bindGeometry.positions[0]).toBe(0);
        runtime.useBindWeights(false);
        expect(Array.from(live!)).toEqual([0.75, 0]);
        runtime.update(pose(item, 2).sampledWeights);
        expect(positions()).toEqual([2.5, -2, 0]);
        runtime.update();
        expect(positions()).toEqual([0.5, 2, 0]);
        expect(mesh.morphTargetWeights).toBe(live);
      } finally {
        runtime.dispose();
        mesh.bindGeometry.dispose();
        if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
        mesh.dispose();
      }
    },
  );
});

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
