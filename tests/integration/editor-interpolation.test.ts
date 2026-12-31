import { describe, it, expect } from "vitest";
import { Euler, Quaternion } from "fourJS/math";
import { Group, MorphWeights } from "fourJS/scene";
import { BufferGeometry } from "fourJS/geometry";
import { Mesh } from "fourJS/render";
import { StandardMaterial } from "fourJS/materials";
import { importModels, exportModel } from "../../examples/editor/formats.js";
import { buildImportedMesh } from "../../examples/editor/imported-mesh.js";
import {
  editCurve,
  removeKey,
} from "../../examples/editor/transform-curves.js";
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

function curvedGltf() {
  // Equal incoming/outgoing tangents and equal endpoints create a cubic whose
  // midpoint is also on the chord. A midpoint-only check throws away both bends.
  const curve = (base: number[], tangent: number[]) => {
    const zero = base.map(() => 0);
    return [...zero, ...base, ...tangent, ...tangent, ...base, ...zero];
  };
  const paths = ["translation", "scale", "rotation", "weights"];
  const streams = [
    [0, 0, 0, 1, 0, 0, 0, 1, 0],
    [0, 2],
    curve([0, 0, 0], [4, 0, 0]),
    curve([1, 1, 1], [0, 1, 0]),
    curve([0, 0, 0, 1], [0, 0, 1, 0]),
    curve([0.5], [-1]),
    [1, 1, 1, 2, 2, 2],
  ];
  const bytes = new Float32Array(streams.flat());
  let offset = 0;
  const doc = {
    asset: { version: "2.0" },
    buffers: [{ uri: "curve.bin", byteLength: bytes.byteLength }],
    bufferViews: streams.map((stream) => {
      const view = {
        buffer: 0,
        byteOffset: offset,
        byteLength: stream.length * 4,
      };
      offset += view.byteLength;
      return view;
    }),
    accessors: streams.map((stream, bufferView) => {
      const width =
        bufferView === 1 || bufferView === 5 ? 1 : bufferView === 4 ? 4 : 3;
      return {
        bufferView,
        componentType: 5126,
        count: stream.length / width,
        type: width === 1 ? "SCALAR" : "VEC" + String(width),
        ...(bufferView === 0
          ? { min: [0, 0, 0], max: [1, 1, 0] }
          : bufferView === 1
            ? { min: [0], max: [2] }
            : {}),
      };
    }),
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0 }, targets: [{ POSITION: 0 }] },
        ],
      },
    ],
    nodes: paths.map((name) => ({ name, mesh: 0 })),
    scenes: [{ nodes: [0, 1, 2, 3] }],
    scene: 0,
    animations: [
      {
        name: "Curve",
        samplers: [
          ...paths.map((_, i) => ({
            input: 1,
            output: i + 2,
            interpolation: "CUBICSPLINE",
          })),
          { input: 1, output: 6, interpolation: "STEP" },
        ],
        channels: [
          ...paths.map((path, node) => ({
            sampler: node,
            target: { node, path },
          })),
          { sampler: 4, target: { node: 0, path: "scale" } },
        ],
      },
    ],
  };
  return [
    new File([JSON.stringify(doc)], "curve.gltf"),
    new File([bytes], "curve.bin"),
  ];
}

function smoothSource(
  amplitude: number,
  count = 1,
  times = [0, 1, 2],
  extra: unknown[] = [],
) {
  const nodes = Array.from({ length: count }, (_, i) => ({
    type: "PerspectiveCamera",
    name: "Move" + String(i),
    uuid: "camera" + String(i),
    fov: 45,
    near: 0.1,
    far: 100,
    aspect: 1,
  }));
  const doc = {
    metadata: { type: "Object" },
    object: {
      type: "Scene",
      uuid: "stage",
      children: nodes,
      animations: ["clip"],
    },
    animations: [
      {
        uuid: "clip",
        name: "Arch",
        duration: 2,
        tracks: [
          ...nodes.map(({ name }) => ({
            name: name + ".position[x]",
            type: "number",
            interpolation: 2302,
            times,
            values: [0, amplitude, 0],
          })),
          ...extra,
        ],
      },
    ],
  };
  return new File([JSON.stringify(doc)], "Animation" + String(count) + ".json");
}

describe("editable Hermite transforms", () => {
  it("edits both slopes independently, splits on inserts and reconnects or clears slopes on deletion", () => {
    const base = makeItem();
    let item = editCurve(base, 0, { key: "position", mode: "cubic" });
    item = editCurve(item, 0, {
      key: "position",
      side: "out",
      axis: 1,
      value: 4,
    });
    item = editCurve(item, 1, {
      key: "position",
      side: "in",
      axis: 1,
      value: -4,
    });
    expect(pose(item, 0.5).position).toEqual([0.5, 1, 0]);
    expect(base.keyframes![0].interpolation?.position).toBe("step");
    const mid = keyed(pose(item, 0.25), 0.25);
    expect(mid.keyframes![1].tangents?.position).toEqual({
      in: [1.125, 2, 0],
      out: [1.125, 2, 0],
    });
    for (const time of [0.125, 0.25, 0.625, 0.875, 1])
      for (const [axis, v] of pose(mid, time).position.entries())
        expect(v).toBeCloseTo(pose(item, time).position[axis], 12);
    expect(removeKey(mid, 0.25).keyframes).toEqual(item.keyframes);
    expect(removeKey(item, 1).keyframes![0].tangents).toBeUndefined();
    const linear = editCurve(item, 0, { key: "position", mode: "linear" });
    expect(linear.keyframes!.every((k) => !k.tangents)).toBe(true);
    expect(pose(linear, 0.25).position).toEqual([0.25, 0, 0]);
    expect(
      pose(editCurve(item, 0, { key: "position", mode: "step" }), 0.5).position,
    ).toEqual([0, 0, 0]);
    expect(() =>
      editCurve(item, 2, { key: "position", mode: "cubic" }),
    ).toThrow();
    expect(() =>
      editCurve(item, 1, { key: "position", side: "out", axis: 2, value: 0 }),
    ).toThrow();
  });

  it("rejects malformed, conflicting and out-of-range interior values before changing history", () => {
    const item = editCurve(makeItem(), 0, { key: "scale", mode: "cubic" });
    expect(() =>
      editCurve(item, 0, { key: "scale", side: "out", axis: 0, value: -10 }),
    ).toThrow(/range/);
    expect(() =>
      editCurve(item, 0, { key: "scale", side: "out", axis: 1, value: 1e41 }),
    ).toThrow();
    expect(() =>
      editCurve(item, 0, { key: "scale", side: "out", axis: 1, value: NaN }),
    ).toThrow();
    expect(pose(item, 0.5).scale).toEqual([1, 1.5, 1]);
    const project = save({ name: "Slopes", items: [item] });
    for (const invalid of [
      {},
      { rotation: { out: [0, 0, 0] } },
      { scale: {} },
      { scale: { left: [0, 0, 0] } },
      { scale: { out: [0, 0] } },
      { scale: { in: [1, 2, 3] } },
      { scale: { out: [0, "2", 0] } },
    ]) {
      const data = JSON.parse(project);
      data.items[0].keyframes[0].tangents = invalid;
      expect(() => load(JSON.stringify(data))).toThrow();
    }
    const data = JSON.parse(project);
    data.items[0].keyframes[0].interpolation.scale = "step";
    expect(() => load(JSON.stringify(data))).toThrow();
    delete data.items[0].keyframes[0].interpolation.scale;
    delete data.items[0].keyframes[1].tangents;
    expect(() => load(JSON.stringify(data))).toThrow();
  });

  it.each(["glb", "gltf", "json"])(
    "round trips edited slopes and cuts inside a segment with linear neighbors in %s",
    async (ext) => {
      const item = makeItem();
      for (const frame of item.keyframes!) delete frame.interpolation?.position;
      let motion = editCurve(item, 0, { key: "position", mode: "cubic" });
      motion = editCurve(motion, 0, {
        key: "position",
        side: "out",
        axis: 1,
        value: 6,
      });
      motion = editCurve(motion, 1, {
        key: "position",
        side: "in",
        axis: 1,
        value: -2,
      });
      motion = editCurve(motion, 1, { key: "scale", mode: "cubic" });
      const root = new Group(),
        branch = buildImportedMesh(item);
      branch.metadata.editorId = item.id;
      root.add(branch);
      const mesh = branch.children[0];
      if (!(mesh instanceof Mesh)) throw Error("Missing mesh.");
      try {
        const file = exportModel(root, ext, [motion], undefined, [
          { name: "Cut", start: 0.25, end: 1.75 },
        ]);
        if (ext === "gltf")
          expect(
            JSON.parse(await file.text()).animations[0].samplers.filter(
              (s: { interpolation: string }) =>
                s.interpolation === "CUBICSPLINE",
            ),
          ).toHaveLength(2);
        if (ext === "json")
          expect(
            JSON.parse(await file.text()).animations[0].tracks.filter(
              (s: { interpolation: number }) => s.interpolation === 2303,
            ),
          ).toHaveLength(2);
        const restored = await importModels([new File([file], "cut." + ext)]);
        const result = load(save({ name: "test", items: restored })).items.find(
          (i) => i.keyframes?.some((key) => key.tangents?.position),
        )!;
        expect(result.keyframes).toHaveLength(3);
        expect(result.keyframes![0].tangents?.position?.out?.[1]).toBeCloseTo(
          1.75,
          5,
        );
        for (const time of [0.125, 0.375, 0.6, 0.75, 1, 1.125, 1.5]) {
          const a = pose(motion, time + 0.25);
          const b = pose(result, time);
          expect(b.position[1]).toBeCloseTo(a.position[1], 5);
          expect(b.position[0]).toBeCloseTo(a.position[0], 5);
          expect(b.scale[1]).toBeCloseTo(a.scale[1], 5);
        }
      } finally {
        if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
        mesh.bindGeometry.dispose();
        mesh.dispose();
      }
    },
  );

  it.each(["glb", "json"])(
    "preserves a cubic bend next to a hold in %s",
    async (ext) => {
      let item = makeItem();
      item = editCurve(item, 0, { key: "position", mode: "cubic" });
      item = editCurve(item, 0, {
        key: "position",
        side: "out",
        axis: 1,
        value: 8,
      });
      const root = new Group(),
        branch = buildImportedMesh(item);
      root.add(branch);
      branch.metadata.editorId = item.id;
      const mesh = branch.children[0];
      if (!(mesh instanceof Mesh)) throw Error("Missing mesh.");
      try {
        const file = exportModel(root, ext, [item]);
        const result = await importModels([new File([file], "rise." + ext)]);
        const group = result.find((i) =>
          i.keyframes?.some((k) => k.tangents?.position),
        )!;
        expect(pose(group, 0.5).position[1]).toBeCloseTo(1, 5);
        expect(pose(group, 1.99).position[0]).toBeCloseTo(1, 5);
        expect(pose(group, 2).position[0]).toBeCloseTo(2, 5);
      } finally {
        if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
        mesh.bindGeometry.dispose();
        mesh.dispose();
      }
    },
  );
  it("keeps Object JSON smooth vectors editable and samples nonuniform handle times", async () => {
    const doc = JSON.parse(await smoothSource(2).text());
    const track = doc.animations[0].tracks[0];
    track.name = "Move0.position";
    track.type = "vector";
    track.values = [0, 0, 0, 2, 0, 0, 0, 0, 0];
    const read = async () =>
      (await importModels([new File([JSON.stringify(doc)], "ease.json")])).find(
        (it) => it.name === "Move0",
      )!;
    const smooth = await read();
    expect(smooth.keyframes).toHaveLength(3);
    expect(smooth.keyframes![0].tangents?.position?.out).toEqual([2, 0, 0]);
    expect(pose(smooth, 0.5).position[0]).toBeCloseTo(1.25, 8);
    track.interpolation = 2303;
    track.settings = {
      inTangents: [
        0, 0, 0, 0, 0, 0, 0.5, 2, 0.5, 0, 0.5, 0, 1.5, 0, 1.5, 0, 1.5, 0,
      ],
      outTangents: [
        0.25, 0, 0.25, 0, 0.25, 0, 1.25, 2, 1.25, 0, 1.25, 0, 2, 0, 2, 0, 2, 0,
      ],
    };
    const sampled = await read();
    expect(sampled.keyframes!.length).toBeGreaterThan(3);
    expect(sampled.keyframes!.every((key) => !key.tangents)).toBe(true);
  });
  it("uses identical derivatives where another track inserts an interior time", async () => {
    const [file, bin] = curvedGltf();
    const data = JSON.parse(await file.text());
    const next = new Float32Array([0, 0.25, 2, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
    const offset = bin.size;
    data.buffers[0].byteLength += next.byteLength;
    data.bufferViews.push(
      { buffer: 0, byteOffset: offset, byteLength: 12 },
      { buffer: 0, byteOffset: offset + 12, byteLength: 36 },
    );
    data.accessors.push(
      {
        bufferView: 7,
        componentType: 5126,
        type: "SCALAR",
        count: 3,
        min: [0],
        max: [2],
      },
      { bufferView: 8, componentType: 5126, type: "VEC3", count: 3 },
    );
    data.animations[0].samplers[4] = {
      input: 7,
      output: 8,
      interpolation: "STEP",
    };
    const result = await importModels([
      new File([JSON.stringify(data)], file.name),
      new File([bin, next], bin.name),
    ]);
    const item = result.find((i) => i.name === "translation")!;
    expect(item.keyframes).toHaveLength(3);
    expect(item.keyframes![1].tangents?.position).toEqual({
      in: [1.375, 0, 0],
      out: [1.375, 0, 0],
    });
    expect(pose(item, 0.5).position[0]).toBeCloseTo(0.75, 10);
    expect(pose(item, 0.5).scale).toEqual([2, 2, 2]);
  });
});

describe("adaptive curve import", () => {
  it("keeps CUBICSPLINE vectors and samples quaternion and weight curves with matching endpoints and midpoint", async () => {
    const items = await importModels(curvedGltf());
    const restored = load(save({ name: "Bends", items })).items;
    const find = (name: string) => restored.find((it) => it.name === name)!;
    const move = find("translation"),
      resize = find("scale"),
      spin = find("rotation"),
      blend = find("weights");
    for (const item of [move, resize, spin, blend]) {
      const keys = item.keyframes!;
      if (item === move || item === resize) expect(keys).toHaveLength(2);
      else expect(keys.length).toBeGreaterThan(3);
      expect(keys[0].time).toBe(0);
      expect(keys.at(-1)!.time).toBe(2);
    }
    expect(move.keyframes![0].tangents).toEqual({
      position: { out: [4, 0, 0] },
    });
    expect(move.keyframes![1].tangents).toEqual({
      position: { in: [4, 0, 0] },
    });
    expect(resize.keyframes![0].tangents).toEqual({
      scale: { out: [0, 1, 0] },
    });
    expect(spin.keyframes![0].interpolation?.rotation).toBe("spherical");
    expect(pose(move, 1.999).scale).toEqual([1, 1, 1]);
    expect(pose(move, 2).scale).toEqual([2, 2, 2]);
    // Two-second intervals multiply each glTF derivative by two.
    for (let i = 0; i <= 75; i++) {
      const u = i / 75,
        t = 2 * u,
        bend = 2 * u * (1 - u) * (1 - 2 * u);
      expect(pose(move, t).position[0]).toBeCloseTo(4 * bend, 12);
      expect(pose(resize, t).scale[1]).toBeCloseTo(1 + bend, 12);
      expect(
        Math.abs(pose(blend, t).sampledWeights![0] - 0.5 + bend),
      ).toBeLessThan(0.0011);
      const q = new Quaternion(0, 0, bend, 1).normalize();
      expect(rotation(pose(spin, t).rotation).angleTo(q)).toBeLessThan(0.0011);
    }
  });
  it("keeps smooth component and Bézier angle tracks editable without densifying flat segments", async () => {
    const flat = await importModels([smoothSource(0)]);
    expect(
      flat.find((i) => i.keyframes)?.keyframes?.map((k) => k.time),
    ).toEqual([0, 1, 2]);
    const items = await importModels([
      smoothSource(
        1,
        1,
        [0, 1, 2],
        [
          {
            name: "Move0.rotation[z]",
            type: "number",
            interpolation: 2303,
            times: [0, 2],
            values: [0, 0],
            settings: {
              inTangents: [0, 0, 4 / 3, -1],
              outTangents: [2 / 3, 1, 2, 0],
            },
          },
        ],
      ),
    ]);
    const node = items.find((i) => i.keyframes)!;
    expect(node.keyframes!.some((k) => k.time === 1)).toBe(true);
    expect(node.keyframes![0].interpolation?.rotation).toBeUndefined();
    for (let i = 0; i <= 75; i++) {
      const u = i / 75,
        t = 2 * u,
        s = Math.min(t, 2 - t);
      const sample = pose(node, t);
      expect(Math.abs(sample.position[0] - (s + s * s * (1 - s)))).toBeLessThan(
        0.0011,
      );
      expect(
        Math.abs(
          (sample.rotation[2] * Math.PI) / 180 - 3 * u * (1 - u) * (1 - 2 * u),
        ),
      ).toBeLessThan(0.0011);
    }
  });
  it("charges added curve keys against object and shared project limits before committing clip names", async () => {
    const previous = { name: "Keep", start: 0, end: 1 };
    const ranges = [previous];
    await expect(importModels([smoothSource(4000)], ranges)).rejects.toThrow(
      /2,000 keys on one object/,
    );
    await expect(
      importModels([smoothSource(2000, 13)], ranges),
    ).rejects.toThrow(/20,000 project keys/);
    await expect(
      importModels([smoothSource(2000, 6), smoothSource(2000, 7)], ranges),
    ).rejects.toThrow(/20,000 project keys/);
    await expect(
      importModels(
        [smoothSource(1, 1, [1, 1 + 2 ** -23, 1 + 2 ** -22])],
        ranges,
      ),
    ).rejects.toThrow(/precision/);
    expect(ranges).toEqual([previous]);
  });
});

describe("independent component holds", () => {
  it("keeps step axes independent of vector and smooth overrides through cuts and edits", async () => {
    const [item] = (
      await importModels([
        smoothSource(
          1,
          1,
          [0, 1, 2],
          [
            {
              name: "Move0.position",
              type: "vector",
              interpolation: 2300,
              times: [0, 0.75, 2],
              values: [4, 1, 2, 5, 8, 9, 6, 9, 10],
            },
            {
              name: "Move0.rotation[x]",
              type: "number",
              interpolation: 2300,
              times: [0, 0.75, 2],
              values: [0, 0.5, 0],
            },
            {
              name: "Move0.rotation[z]",
              type: "number",
              times: [0, 2],
              values: [0, 1],
            },
            {
              name: "Move0.scale[x]",
              type: "number",
              interpolation: 2300,
              times: [0, 0.75, 2],
              values: [1, 2, 1],
            },
            {
              name: "Move0.scale[y]",
              type: "number",
              times: [0, 2],
              values: [1, 3],
            },
          ],
        ),
      ])
    ).filter((i) => i.keyframes);
    const loaded = load(
      save({ name: "Mixed", items: [{ ...item, parentId: undefined }] }),
    ).items[0];
    const modes = { position: [1, 2], rotation: [0], scale: [0] };
    expect(loaded.keyframes![0].interpolation).toEqual(modes);
    const cut = keyed(pose(loaded, 0.63), 0.63);
    expect(cut.keyframes!.find((k) => k.time === 0.63)?.interpolation).toEqual(
      modes,
    );
    const before = pose(cut, 0.75 - Number.EPSILON);
    const after = pose(cut, 0.75);
    expect(before.position.slice(1)).toEqual([1, 2]);
    expect(after.position.slice(1)).toEqual([8, 9]);
    expect(before.position[0]).toBeCloseTo(0.75 + 0.75 ** 2 / 4, 3);
    expect(before.rotation[0]).toBe(0);
    expect(after.rotation[0]).toBeCloseTo(90 / Math.PI);
    expect(before.rotation[2]).toBeCloseTo((0.375 * 180) / Math.PI);
    expect(before.scale[0]).toBe(1);
    expect(after.scale[0]).toBe(2);
    expect(before.scale[1]).toBeCloseTo(1.75);
  });

  it("rejects empty, unordered, duplicate or unsupported component masks", () => {
    const item = makeItem();
    for (const invalid of [
      { position: [] },
      { rotation: [2, 1] },
      { scale: [1, 1] },
      { position: [0, 1, 2] },
      { scale: [-1] },
      { position: [0.5] },
      { rotation: [3] },
      { rotation: ["1"] },
      { position: [null] },
      { weights: [0] },
      { weights: [1] },
      { visible: [0] },
    ]) {
      const data = JSON.parse(save({ name: "Malformed", items: [item] }));
      data.items[0].keyframes[0].interpolation = invalid;
      expect(() => load(JSON.stringify(data))).toThrow();
    }
  });

  it.each(["glb", "gltf", "json"])(
    "exchanges mixed transform axes and independent morph slots in a clipped %s animation",
    async (ext) => {
      const item = makeItem();
      item.mesh!.morphs!.push({
        name: "Push",
        weight: 0.5,
        positions: [0, 0, 0, 2, 0, 0, 0, 1, 0],
      });
      for (const frame of item.keyframes!) {
        const t = frame.time;
        frame.position = [3 * t, 2 * t, 0];
        frame.scale = [1 + t, 1 + t, 1];
        frame.rotation = [20 * t, 30 * t, 95 * t];
        frame.weights = [t / 2, 1 - t / 2];
        frame.interpolation = {
          position: [0],
          scale: [1],
          rotation: [0],
          weights: [1],
        };
      }
      const restored = load(save({ name: "Mixed", items: [item] })).items[0];
      const root = new Group(),
        branch = buildImportedMesh(restored);
      branch.metadata.editorId = restored.id;
      root.add(branch);
      const mesh = branch.children[0];
      if (!(mesh instanceof Mesh)) throw Error("Missing mesh.");
      try {
        const blob = exportModel(root, ext, [restored], undefined, [
          { name: "Cut", start: 0.5, end: 1.5 },
        ]);
        const items = await importModels([new File([blob], "mixed." + ext)]);
        const draw = items.find((i) => i.kind === "Mesh")!;
        const transform = items.find((i) => i.id === draw.parentId)!;
        if (ext === "json") {
          expect(transform.keyframes![0].interpolation).toEqual({
            position: [0],
            scale: [1],
            rotation: [0],
          });
          expect(draw.keyframes![0].interpolation).toEqual({ weights: [1] });
          expect(draw.keyframes!.map((k) => k.time)).toEqual([0, 0.5, 1]);
        }
        for (const t of [0.125, 0.4, 0.5 - 2 ** -25, 0.5, 0.875]) {
          const projected = pose(transform, t),
            weights = pose(draw, t).sampledWeights!;
          const expected = pose(restored, t + 0.5);
          expect(projected.position[0]).toBe(expected.position[0]);
          expect(projected.position[1]).toBeCloseTo(expected.position[1], 5);
          expect(projected.scale[0]).toBeCloseTo(expected.scale[0], 5);
          expect(projected.scale[1]).toBe(expected.scale[1]);
          expect(
            rotation(projected.rotation).angleTo(rotation(expected.rotation)),
          ).toBeLessThan(ext === "json" ? 0.00001 : 0.0011);
          expect(weights[0]).toBeCloseTo(expected.sampledWeights![0], 5);
          expect(weights[1]).toBe(expected.sampledWeights![1]);
        }
      } finally {
        if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
        mesh.bindGeometry.dispose();
        mesh.dispose();
      }
    },
  );
});
