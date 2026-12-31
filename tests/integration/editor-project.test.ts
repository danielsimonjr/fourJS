import { editCurve } from "../../examples/editor/transform-curves.js";
import { describe, expect, it, vi } from "vitest";
import * as controls from "../../examples/editor/controls.js";
import { SceneEditorSession } from "fourJS/ui/editor";
import { hierarchy } from "../../examples/editor/hierarchy.js";
import { keyed, pose } from "../../examples/editor/motion.js";
import {
  checkCapacity,
  load,
  object,
  save,
  sample,
} from "../../examples/editor/project.js";
import {
  initialSettings,
  type EditorSettings,
  type Item,
} from "../../examples/editor/types.js";
import { textureSlots } from "../../examples/editor/material-options.js";
import { usesDraco } from "../../examples/editor/gltf-extension.js";

function state(items: Item[]) {
  return new SceneEditorSession<Item, EditorSettings>({
    name: "Studio",
    items,
    settings: initialSettings,
  });
}
describe("portable scene editing", () => {
  it("keeps named ranges, reverse playback and morph keys separate from a transient pose", () => {
    const mesh = object("Mesh", [0, 0, 0]);
    const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
    mesh.mesh = {
      positions,
      morphs: [{ name: "Smile", weight: 0.25, positions }],
    };
    const { position, rotation, scale } = mesh;
    const frame = { position, rotation, scale, time: 2, weights: [-0.5] };
    mesh.keyframes = [frame];
    mesh.sampledWeights = [0.5];
    const settings = {
      ...initialSettings,
      clips: [{ name: "Smile", start: 1, end: 2 }],
      activeClip: "Smile",
      timeScale: -0.5,
    };
    const source = save({ name: "Pose", items: [mesh], settings });
    expect(source).not.toContain("sampledWeights");
    const project = load(source);
    expect(project.settings).toEqual(settings);
    expect(project.items[0].mesh?.morphs?.[0].weight).toBe(0.25);
    expect(project.items[0].keyframes).toEqual([frame]);
    for (const weights of [[], [0, 1], [-11], [11], [null], "invalid"]) {
      const doc = JSON.parse(source);
      doc.items[0].keyframes[0].weights = weights;
      expect(() => load(JSON.stringify(doc))).toThrow();
    }
    delete mesh.mesh.morphs;
    expect(() => load(save({ name: "Pose", items: [mesh] }))).toThrow();
  });

  it("rejects malformed or ambiguous clip selections before loading a project", () => {
    const clip = { name: "Out", start: 1, end: 2 };
    const base = JSON.parse(save(sample()));
    for (const settings of [
      { clips: [clip, clip] },
      {
        clips: Array.from({ length: 65 }, (_, n) => ({
          ...clip,
          name: String(n),
        })),
      },
      { activeClip: "Missing" },
      { activeClip: "In", clips: [clip] },
      { timeScale: -11 },
      { clips: "Out" },
      ...[
        { name: "" },
        { name: " Out" },
        { name: "x".repeat(129) },
        { start: -1 },
        { end: 1 },
        { end: 0 },
        { end: 11 },
        { end: null },
      ].map((patch) => ({ clips: [{ ...clip, ...patch }] })),
    ]) {
      expect(() => load(JSON.stringify({ ...base, settings }))).toThrow();
    }
  });
  it("migrates version one projects, preserving settings, IDs and scripts in version two", () => {
    const document = JSON.parse(save(sample())) as Record<string, unknown>;
    document.version = 1;
    const previous = load(JSON.stringify(document));
    expect(previous.settings).toEqual(initialSettings);
    const [body] = previous.items;
    body.scripts = [
      {
        name: "Spin",
        source: "function update() { this.rotation.y += 0.01; }",
      },
    ];
    body.userData = { comment: "<untrusted>" };
    expect(load(save(previous))).toEqual(previous);
  });
  it("rejects invalid topology, streams, ranges, frames, image schemes and compound scene costs", () => {
    const mesh = object("Mesh", [0, 0, 0]);
    mesh.mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] };
    const reject = (patch: Partial<Item>) =>
      expect(() =>
        load(save({ name: "Test", items: [{ ...mesh, ...patch }] })),
      ).toThrow();
    reject({ parentId: mesh.id });
    reject({ parentId: "missing" });
    reject({ mesh: { ...mesh.mesh, indices: [0, 2, 3] } });
    reject({ mesh: { ...mesh.mesh, normals: [1, 2] } });
    reject({ mesh: { ...mesh.mesh, tangents: [0] } });
    reject({ mesh: { ...mesh.mesh, positions: [1, 0, 1] } });
    reject({ texture: "https://example.com/remote.png" });
    reject({ rotation: [50000, 0, 0] });
    reject({ scale: [1, 1, 0] });
    reject({
      keyframes: [
        { ...mesh, time: 3 },
        { ...mesh, time: 1 },
      ],
    });
    expect(() => checkCapacity([mesh, mesh])).toThrow();
    expect(() =>
      checkCapacity(
        Array.from({ length: 17 }, () => object("Body", [0, 0, 0])),
      ),
    ).toThrow(/budget/);
    expect(() =>
      load(
        save({
          name: "Fog",
          items: [],
          settings: { ...initialSettings, fogNear: 2, fogFar: 1 },
        }),
      ),
    ).toThrow(/Fog/);
  });
  it("interpolates, replaces and sorts transform keys without touching the stored shape", () => {
    const base = object("Box", [0, 0, 0]);
    const track = keyed(
      { ...keyed(base, 0), position: [2, 3, 4], rotation: [0, 90, 0] },
      2,
    );
    expect(pose(track, 1).position).toEqual([1, 1.5, 2]);
    expect(pose(track, 1).rotation).toEqual([0, 45, 0]);
    const replacement = keyed({ ...track, position: [1, 1, 1] }, 2.0002);
    expect(replacement.keyframes).toHaveLength(2);
    expect(pose(replacement, 10).position).toEqual([1, 1, 1]);
    expect(pose(track, 10).position).toEqual([2, 3, 4]);
    expect(base.keyframes).toBeUndefined();
  });
  it("retains world placement when changing parents and makes each group edit one revision", () => {
    const parent = object("Group", [1, 2, 3]),
      child = object("Sphere", [3, 3, 3]);
    parent.rotation = [0, 90, 0];
    const session = state([parent, child]);
    const edit = hierarchy(session, () => {});
    edit.reparent(child, parent.id);
    expect(session.selected?.parentId).toBe(parent.id);
    expect(session.selected?.position[2]).toBeCloseTo(2);
    edit.select(parent.id);
    edit.ungroup();
    expect(session.items).toHaveLength(1);
    expect(session.items[0].position[0]).toBeCloseTo(3);
    expect(session.historyIndex).toBe(2);
    session.undo();
    expect(session.items[1].parentId).toBe(parent.id);
    edit.all();
    edit.group();
    expect(session.items).toHaveLength(3);
    edit.duplicate();
    expect(session.items).toHaveLength(6);
    edit.remove();
    expect(session.items).toHaveLength(3);
  });
  it("keeps exact imported key times when writing a new pose", () => {
    const item = object("Box", [1, 2, 3]);
    const time = 1 / 3;
    item.keyframes = [
      {
        time,
        position: item.position,
        rotation: item.rotation,
        scale: item.scale,
      },
    ];
    const edited = keyed({ ...item, position: [4, 2, 3] }, time);
    expect(edited.keyframes).toHaveLength(1);
    expect(edited.keyframes![0].time).toBe(time);
    expect(pose(edited, time).position).toEqual([4, 2, 3]);
  });
  it("rebases animated transforms when changing parents without dropping full rotations", () => {
    const root = object("Group", [10, 0, 0]);
    root.rotation = [0, 0, 90];
    const start = keyed(object("Box", [10, 1, 0]), 0);
    const child = keyed(
      { ...start, position: [10, 4, 0], rotation: [0, 0, 360] },
      2,
    );
    const session = state([root, child]);
    const edit = hierarchy(session, () => {});
    edit.reparent(child, root.id);
    const nested = session.selected!;
    expect(pose(nested, 0).position[0]).toBeCloseTo(1);
    expect(pose(nested, 2).position[0]).toBeCloseTo(4);
    expect(pose(nested, 0).rotation[2]).toBeCloseTo(-90);
    expect(pose(nested, 2).rotation[2]).toBeCloseTo(270);
    edit.select(root.id);
    edit.ungroup();
    const result = load(save(session)).items[0];
    expect(pose(result, 1).position[1]).toBeCloseTo(2.5);
    expect(pose(result, 1).rotation[2]).toBeCloseTo(180);
    session.undo();
    expect(session.items[1]).toBe(nested);
  });
  it.each([0, 2])(
    "retains parent holds with child travel of %s when ungrouping",
    (travel) => {
      const parent = keyed(
        { ...keyed(object("Group", [0, 0, 0]), 0), position: [10, 0, 0] },
        1,
      );
      parent.keyframes![0].interpolation = { position: "step" };
      const base = object("Box", [1, 0, 0]);
      const child = travel
        ? keyed({ ...keyed(base, 0), position: [1 + travel, 0, 0] }, 1)
        : base;
      child.parentId = parent.id;
      const session = state([parent, child]);
      hierarchy(session, () => {}).ungroup();
      const moved = session.selected!;
      expect(pose(moved, 0.5).position[0]).toBeCloseTo(1 + travel / 2, 7);
      expect(pose(moved, 1 - Number.EPSILON).position[0]).toBeCloseTo(
        1 + travel,
        5,
      );
      expect(pose(moved, 1).position[0]).toBeCloseTo(11 + travel, 7);
      expect(child.parentId).toBe(parent.id);
    },
  );
  it("ungroups a parent with held X and continuous Y while keeping the jump editable", () => {
    const parent = keyed(
      { ...keyed(object("Group", [0, 0, 0]), 0), position: [10, 4, 0] },
      1,
    );
    parent.keyframes![0].interpolation = { position: [0] };
    const child = object("Box", [1, 1, 0]);
    child.parentId = parent.id;
    const session = state([parent, child]);
    hierarchy(session, () => {}).ungroup();
    const moved = session.selected!;
    expect(moved.keyframes).toHaveLength(2);
    expect(moved.keyframes![0].interpolation).toEqual({ position: [0] });
    expect(pose(moved, 0.5).position).toEqual([1, 3, 0]);
    expect(pose(moved, 1).position).toEqual([11, 5, 0]);
  });
  it("preserves slopes across a parent translation", () => {
    const parent = object("Group", [5, 2, 0]);
    let child = keyed(keyed(object("Box", [0, 0, 0]), 0), 2);
    child = editCurve(child, 0, { key: "position", mode: "cubic" });
    child = editCurve(child, 0, {
      key: "position",
      side: "out",
      axis: 0,
      value: 4,
    });
    child.parentId = parent.id;
    const session = state([parent, child]);
    hierarchy(session, () => {}).ungroup();
    const moved = load(save(session)).items[0];
    expect(moved.keyframes).toHaveLength(2);
    expect(moved.keyframes![0].tangents).toEqual(child.keyframes![0].tangents);
    expect(pose(moved, 1).position).toEqual([6, 2, 0]);
  });
  it("rebases a curved child under a static parent without erasing a bend whose midpoint is flat", () => {
    const parent = object("Group", [5, 0, 0]);
    parent.rotation = [0, 0, 90];
    let child = keyed(keyed(object("Box", [0, 0, 0]), 0), 2);
    child.parentId = parent.id;
    child = editCurve(child, 0, { key: "position", mode: "cubic" });
    child = editCurve(child, 0, {
      key: "position",
      side: "out",
      axis: 0,
      value: 3,
    });
    child = editCurve(child, 2, {
      key: "position",
      side: "in",
      axis: 0,
      value: 3,
    });
    const session = state([parent, child]);
    hierarchy(session, () => {}).ungroup();
    const moved = load(save(session)).items[0];
    expect(moved.keyframes!.length).toBeGreaterThan(2);
    for (let i = 0; i < 50; i++) {
      const time = i / 25;
      const world = pose(moved, time);
      expect(world.position[0]).toBeCloseTo(5, 6);
      expect(
        Math.abs(world.position[1] - pose(child, time).position[0]),
      ).toBeLessThan(0.0011);
    }
    session.undo();
    expect(session.items[1]).toBe(child);
  });
  it.each([180, 1440])(
    "keeps an offset child on a %s° parent orbit through ungroup, undo, redo and save",
    (angle) => {
      const group = keyed(
        { ...keyed(object("Group", [0, 0, 0]), 0), rotation: [0, 0, angle] },
        1,
      );
      const child = object("Box", [1, 0, 0]);
      child.parentId = group.id;
      const session = state([group, child]);
      hierarchy(session, () => {}).ungroup();
      expect(session.historyIndex).toBe(1);
      const result = session.selected!;
      expect(result.parentId).toBeUndefined();
      expect(result.keyframes!.length).toBeGreaterThan(2);
      session.undo();
      expect(session.selected).toBe(group);
      expect(session.items[1]).toBe(child);
      session.redo();
      expect(session.selected).toBe(result);
      const copy = load(save(session)).items[0];
      for (let i = 0; i <= 70; i++) {
        const t = i / 70;
        const radians = (angle * t * Math.PI) / 180;
        const { position, rotation } = pose(copy, t);
        expect(
          Math.hypot(
            position[0] - Math.cos(radians),
            position[1] - Math.sin(radians),
          ),
        ).toBeLessThan(0.0011);
        expect(rotation[2]).toBeCloseTo(angle * t, 6);
      }
    },
  );

  it("retains an orbit when the destination parent jumps between the original keys", () => {
    const source = keyed(
      { ...keyed(object("Group", [0, 0, 0]), 0), rotation: [0, 0, 180] },
      1,
    );
    const target = keyed(
      { ...keyed(object("Group", [0, 0, 0]), 0), position: [3, 0, 0] },
      0.625,
    );
    target.keyframes![0].interpolation = { position: "step" };
    const child = object("Box", [1, 0, 0]);
    child.parentId = source.id;
    const session = state([source, target, child]);
    hierarchy(session, () => {}).reparent(child, target.id);
    const result = session.selected!;
    expect(result.parentId).toBe(target.id);
    expect(result.keyframes!.some((frame) => frame.time === 0.625)).toBe(true);
    for (const t of [0.125, 0.3, 0.6249, 0.625, 0.76, 0.9]) {
      const local = pose(result, t).position;
      const offset = pose(target, t).position;
      expect(
        Math.hypot(
          local[0] + offset[0] - Math.cos(t * Math.PI),
          local[1] + offset[1] - Math.sin(t * Math.PI),
        ),
      ).toBeLessThan(0.0011);
    }
  });

  it("retains morph steps and keeps scaled child motion nonlinear when changing parents", () => {
    const group = keyed(
      { ...keyed(object("Group", [0, 0, 0]), 0), scale: [3, 3, 3] },
      1,
    );
    const mesh = object("Mesh", [1, 0, 0]);
    const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
    mesh.mesh = {
      positions,
      morphs: [
        { name: "Hold", weight: 0, positions },
        { name: "Move", weight: 0, positions },
      ],
    };
    mesh.parentId = group.id;
    const child = keyed(
      { ...keyed(mesh, 0), position: [2, 0, 0], sampledWeights: [1, 1] },
      1,
    );
    child.keyframes![0].interpolation = { weights: [0] };
    const session = state([group, child]);
    hierarchy(session, () => {}).reparent(child);
    const moved = load(save(session)).items[1];
    for (const t of [0.1, 0.33, 0.7, 0.95, 1]) {
      const actual = pose(moved, t);
      expect(Math.abs(actual.position[0] - (1 + t) * (1 + 2 * t))).toBeLessThan(
        0.0011,
      );
      expect(actual.sampledWeights![0]).toBe(Number(t === 1));
      expect(actual.sampledWeights![1]).toBeCloseTo(t);
    }
  });

  it.each(["precision", "2,000", "20,000"])(
    "leaves the full edit untouched at the %s inherited-motion limit",
    (limit) => {
      const group = keyed(
        { ...keyed(object("Group", [0, 0, 0]), 0), rotation: [0, 0, 180] },
        1,
      );
      if (limit === "precision") {
        group.keyframes![0].time = 1;
        group.keyframes![1].time = 1 + 2 ** -23;
      }
      const child = object("Box", [1, 0, 0]);
      child.parentId = group.id;
      const sibling = object("Box", [0, 0, 0]);
      sibling.parentId = group.id;
      const filler = (count: number) => {
        const node = object("Group", [0, 0, 0]);
        node.keyframes = Array.from({ length: count }, (_, i) => ({
          time: i + 2,
          position: node.position,
          rotation: node.rotation,
          scale: node.scale,
        }));
        return node;
      };
      if (limit === "2,000") child.keyframes = filler(1998).keyframes;
      const background =
        limit === "20,000"
          ? Array.from({ length: 10 }, (_, i) => filler(i === 9 ? 1994 : 2000))
          : [];
      const session = state([group, sibling, child, ...background]);
      const notify = vi.spyOn(controls, "notify").mockImplementation(() => {});
      try {
        hierarchy(session, () => {}).ungroup();
        expect(notify).toHaveBeenCalledWith(expect.stringContaining(limit));
        expect(session.historyIndex).toBe(0);
        expect(session.selected).toBe(group);
        expect(session.items[1]).toBe(sibling);
        expect(session.items[2]).toBe(child);
      } finally {
        notify.mockRestore();
      }
    },
  );

  it("moves duplicated animation once at the root and retains inherited motion when ungrouping", () => {
    const group = keyed(
      { ...keyed(object("Group", [2, 0, 0]), 0), position: [6, 0, 0] },
      2,
    );
    const part = object("Sphere", [1, 2, 3]);
    part.parentId = group.id;
    const session = state([group, part]);
    const edit = hierarchy(session, () => {});
    edit.duplicate();
    const copy = session.selected!;
    const child = session.items.find((it) => it.parentId === copy.id)!;
    expect(pose(copy, 1).position[0]).toBeCloseTo(4.8);
    expect(child.position).toEqual(part.position);
    edit.ungroup();
    const result = session.selected!;
    expect(pose(result, 0).position[0]).toBeCloseTo(3.8);
    expect(pose(result, 2).position[0]).toBeCloseTo(7.8);
    expect(pose(group, 0).position[0]).toBe(2);
    expect(part.keyframes).toBeUndefined();
  });
  it("centers offset world bounds through a rotated, scaled parent and translates the full track", () => {
    const parent = object("Group", [10, 2, 0]);
    parent.rotation = [0, 0, 90];
    parent.scale = [2, 3, 1];
    const child = keyed(
      {
        ...keyed(object("Box", [2, 1, 0]), 0),
        parentId: parent.id,
        position: [4, 1, 0],
      },
      2,
    );
    const session = state([child, parent]);
    const edit = hierarchy(session, () => {});
    // At the first key, a local geometry center of (1,-2,0) is at (13,8,0) in world space.
    edit.center([12, 7, -1], [14, 9, 1], 0);
    const result = session.selected!;
    expect(pose(result, 0).position[0]).toBeCloseTo(-2);
    expect(pose(result, 0).position[1]).toBeCloseTo(1 + 13 / 3);
    expect(pose(result, 2).position[0]).toBeCloseTo(0);
    expect(result.position[0]).toBeCloseTo(0);
    expect(result.parentId).toBe(parent.id);
    session.undo();
    expect(session.selected).toBe(child);
  });
  it("centers with the parent's preview scale instead of its rest scale", () => {
    const parent = keyed(
      { ...keyed(object("Group", [0, 0, 0]), 0), scale: [3, 1, 1] },
      2,
    );
    const child = object("Box", [2, 0, 0]);
    child.parentId = parent.id;
    const session = state([child, parent]);
    hierarchy(session, () => {}).center([3, -1, -1], [5, 1, 1], 1);
    expect(session.selected!.position[0]).toBeCloseTo(0);
  });
  it("remaps joints with their mesh and retains original bind data on undo", () => {
    const root = object("Group", [0, 0, 0]),
      bone = object("Group", [0, 1, 0]),
      mesh = object("Mesh", [0, 0, 0]);
    bone.bone = true;
    bone.parentId = root.id;
    mesh.parentId = root.id;
    mesh.mesh = {
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      skin: {
        bones: [bone.id],
        joints: Array<number>(12).fill(0),
        weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        inverseBindMatrices: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1],
      },
    };
    const session = state([root, bone, mesh]);
    hierarchy(session, () => {}).duplicate();
    const copy = load(save(session));
    expect(copy.items[5].mesh?.skin?.bones).toEqual([copy.items[4].id]);
    expect(copy.items[4].id).not.toBe(bone.id);
    expect(() => checkCapacity([root, mesh])).toThrow();
    session.undo();
    expect(session.items).toEqual([root, bone, mesh]);
  });
  it("probes only the JSON chunk before requesting Draco", async () => {
    const tag = "KHR_draco_mesh_compression";
    expect(
      await usesDraco(new File([" ".repeat(131066), tag], "mesh.gltf")),
    ).toBe(true);
    const header = new Uint8Array(20);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(12, 2, true);
    expect(await usesDraco(new File([header, "{}", tag], "mesh.glb"))).toBe(
      false,
    );
  });
});

it("assigns imported texture resources only to slots available in the inspector", () => {
  expect(textureSlots("physical", "lines")).toEqual([]);
  expect(textureSlots("physical", "points")).toEqual(["texture"]);
  expect(textureSlots("node")).toEqual([]);
  expect(textureSlots("standard")).toContain("roughness");
  expect(textureSlots("standard")).not.toContain("clearcoatNormal");
  expect(textureSlots("physical")).toContain("clearcoatNormal");
  expect(textureSlots("toon")).toContain("gradient");
  expect(textureSlots("matcap")).toContain("matcap");
});
