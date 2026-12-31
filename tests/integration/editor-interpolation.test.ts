import { describe, it, expect } from "vitest";
import { Euler, Quaternion } from "fourJS/math";
import { Group, MorphWeights } from "fourJS/scene";
import { BufferGeometry } from "fourJS/geometry";
import { Mesh } from "fourJS/render";
import { StandardMaterial } from "fourJS/materials";
import { importModels, exportModel } from "../../examples/editor/formats.js";
import { buildImportedMesh } from "../../examples/editor/imported-mesh.js";
import { pose, keyed } from "../../examples/editor/motion.js";
import { sceneAnimations } from "../../examples/editor/model-animation.js";
import { object, load, save, readItem } from "../../examples/editor/project.js";
import { ModelSnapshot } from "../../examples/editor/model-snapshot.js";
import type { Vec } from "../../examples/editor/types.js";

function makeItem() {
  const item = object("Mesh", [0, 0, 0]);
  item.mesh = {
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    morphs: [
      { name: "Lift", weight: 0.25, positions: [0, 0, 0, 1, 0, 0, 0, 2, 0] },
    ],
  };
  item.keyframes = [0, 1, 2].map((time) => ({
    time,
    position: [time, 0, 0],
    rotation: [45 * time, 30 * time, 15 * time],
    scale: [1, 1 + time, 1],
    weights: [time / 2],
    interpolation: { position: "step", rotation: "spherical", weights: "step" },
  }));
  return item;
}
function rotation([x, y, z]: Vec) {
  const r = Math.PI / 180;
  return new Quaternion().setFromEuler(new Euler(x * r, y * r, z * r, "XYZ"));
}
describe("animation channel interpolation", () => {
  it("splits stepped blend keys across material groups before project serialization", () => {
    const positions = Float32Array.of(
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      1,
      1,
      0,
      0,
      1,
      0,
    );
    const geometry = new BufferGeometry({
      positions,
      positions1: positions.slice(),
    });
    geometry.addGroup(0, 3, 0);
    geometry.addGroup(3, 3, 1);
    const materials = [new StandardMaterial(), new StandardMaterial()];
    const mesh = new Mesh(geometry, materials);
    mesh.addComponent(new MorphWeights([0.5], ["Rise"]));
    try {
      const snapshot = new ModelSnapshot();
      const keys = makeItem().keyframes!;
      keys[0].interpolation = { weights: "step" };
      snapshot.append(mesh, "Grouped", new Map([[mesh, keys]]));
      const [group, ...draws] = snapshot.items.map(readItem);
      expect(group.keyframes![0].interpolation).toBeUndefined();
      expect(group.keyframes![1].interpolation).toEqual({
        position: "step",
        rotation: "spherical",
      });
      expect(draws).toHaveLength(2);
      for (const draw of draws) {
        expect(draw.keyframes![1].interpolation).toEqual({ weights: "step" });
        expect(pose(draw, 0.5).sampledWeights).toEqual([0]);
      }
    } finally {
      materials.forEach((m) => m.dispose());
      geometry.dispose();
      mesh.dispose();
    }
  });
  it("holds individual channels until the exact key, including authored inserts and project exchange", () => {
    const item = makeItem();
    const restored = load(save({ name: "Held", items: [item] })).items[0];
    expect(restored.keyframes).toEqual(item.keyframes);
    const at = pose(restored, 1 - Number.EPSILON);
    expect(at.position[0]).toBe(0);
    expect(at.sampledWeights).toEqual([0]);
    expect(pose(restored, 1).position[0]).toBe(1);
    expect(pose(restored, 1).sampledWeights).toEqual([0.5]);
    expect(pose(restored, 2).position[0]).toBe(2);
    expect(pose(restored, -1).position[0]).toBe(0);
    expect(pose(restored, 3).sampledWeights).toEqual([1]);
    const mid = pose(restored, 0.5);
    expect(mid.scale[1]).toBe(1.5);
    const q = rotation([0, 0, 0]).slerp(rotation([45, 30, 15]), 0.5);
    expect(Math.abs(rotation(mid.rotation).dot(q))).toBeCloseTo(1, 10);
    expect(mid.rotation).not.toEqual([22.5, 15, 7.5]);
    const inserted = keyed(mid, 0.5);
    expect(inserted.keyframes![1].interpolation).toEqual(
      item.keyframes![0].interpolation,
    );
    expect(pose(inserted, 0.9).position[0]).toBe(0);
    expect(item.keyframes).toHaveLength(3);
  });
  it("retains full Euler turns and rejects unsupported or malformed modes", () => {
    const item = makeItem();
    for (const k of item.keyframes!) {
      delete k.interpolation;
      k.rotation = [0, 360 * k.time, 0];
    }
    expect(pose(item, 0.5).rotation).toEqual([0, 180, 0]);
    for (const mode of [
      null,
      [],
      { scale: "spherical" },
      { expression: "step" },
      { rotation: "cubic" },
      { weights: false },
    ]) {
      const data = JSON.parse(save({ name: "Input", items: [item] }));
      data.items[0].keyframes[0].interpolation = mode;
      expect(() => load(JSON.stringify(data))).toThrow();
    }
  });
  it("preserves the held portion of a mixed track up to the previous float32 time", () => {
    const item = makeItem();
    delete item.keyframes![1].interpolation!.position;
    const root = new Group(),
      node = new Group();
    root.add(node);
    node.metadata.editorId = item.id;
    for (const k of item.keyframes!) delete k.weights;
    const { clip } = sceneAnimations(root, [item])[0];
    const track = clip.tracks.find((track) =>
      track.path.endsWith(".position"),
    )!;
    expect(track.times).toEqual([0, 1 - 2 ** -24, 1, 2]);
    expect(track.values.map((value) => (value as { x: number }).x)).toEqual([
      0, 0, 1, 2,
    ]);
    expect(
      clip.tracks.find((track) => track.path.endsWith(".scale"))?.times,
    ).toEqual([0, 1, 2]);
  });
  it.each(["glb", "gltf", "json"])(
    "cuts step, spherical and linear tracks together in %s",
    async (ext) => {
      const item = makeItem(),
        root = new Group(),
        branch = buildImportedMesh(item);
      branch.metadata.editorId = item.id;
      root.add(branch);
      const mesh = branch.children[0];
      if (!(mesh instanceof Mesh)) throw Error("Missing mesh.");
      try {
        const blob = exportModel(root, ext, [item], undefined, [
          { name: "Window", start: 0.5, end: 1.5 },
        ]);
        const imported = await importModels([new File([blob], "mode." + ext)]);
        const { items } = load(save({ name: "Held", items: imported }));
        const draw = items.find((i) => i.kind === "Mesh")!;
        const parent = items.find((i) => i.id === draw.parentId)!;
        expect(pose(parent, 0.49).position[0]).toBe(0);
        expect(pose(parent, 0.5).position[0]).toBe(1);
        expect(pose(parent, 0.75).scale[1]).toBeCloseTo(2.25);
        expect(pose(draw, 0.49).sampledWeights).toEqual([0]);
        expect(pose(draw, 0.5).sampledWeights).toEqual([0.5]);
        const q = rotation(pose(item, 0.75).rotation);
        expect(
          Math.abs(rotation(pose(parent, 0.25).rotation).dot(q)),
        ).toBeCloseTo(1, 6);
      } finally {
        if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
        mesh.bindGeometry.dispose();
        mesh.dispose();
      }
    },
  );
});
