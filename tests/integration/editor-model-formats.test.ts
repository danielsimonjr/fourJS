import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeModelArchive } from "fourJS/assets";
import {
  BufferGeometry,
  boxGeometry,
  liveGeometryCount,
} from "fourJS/geometry";
import { StandardMaterial, liveMaterialCount } from "fourJS/materials";
import { Mesh, liveTextureCount } from "fourJS/render";
import {
  Bone,
  Group,
  Skeleton,
  MorphWeights,
  OrthographicCamera,
} from "fourJS/scene";
import {
  exportExtensions,
  exportModel,
  importModels,
} from "../../examples/editor/formats.js";
import {
  bindSkins,
  buildImportedMesh,
} from "../../examples/editor/imported-mesh.js";
import { load, object, save } from "../../examples/editor/project.js";
import { droppedFiles, located } from "../../examples/editor/model-folders.js";
import { cameraLens } from "../../examples/editor/camera-lens.js";
import {
  initialSettings,
  type ClipRange,
  type ClipLayer,
} from "../../examples/editor/types.js";
import { clipSampler } from "../../examples/editor/clip-layers.js";
import { pose, rotationQuaternion } from "../../examples/editor/motion.js";

const triangle =
  "mtllib shape.mtl\no Triangle\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl red\nf 1 2 3\n";
const red = "newmtl red\nKd 1 0 0\n";

function model() {
  const root = new Group();
  root.name = "Shelf";
  const mesh = new Mesh(
    boxGeometry(),
    new StandardMaterial({
      baseColor: [1, 0, 0, 1],
      roughness: 0.37,
      metalness: 0.2,
    }),
  );
  mesh.position.set(3, 0, 0);
  mesh.name = "Box";
  root.add(mesh);
  return {
    root,
    dispose: () => {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    },
  };
}

function gltf(uri: string) {
  const data = {
    asset: { version: "2.0" },
    buffers: [{ uri, byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0, name: "Local triangle" }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  return new File([JSON.stringify(data)], "model.gltf");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scene editor model interchange", () => {
  it("bounds repeated interior keys before expanding overlapping clips into tracks", () => {
    const { root, dispose } = model();
    const item = object("Mesh", [0, 0, 0]);
    root.children[0].metadata.editorId = item.id;
    item.keyframes = Array.from({ length: 315 }, (_, time) => ({
      time,
      position: [time, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }));
    const clips = Array.from({ length: 64 }, (_, i) => ({
      name: String(i),
      start: 0,
      end: 314,
    }));
    try {
      expect(() => exportModel(root, "glb", [item], undefined, clips)).toThrow(
        /reduce their overlap/,
      );
      expect(
        exportModel(root, "glb", [item], undefined, clips.slice(0, 2)).size,
      ).toBeGreaterThan(0);
    } finally {
      dispose();
    }
  });

  it.each(["glb", "gltf", "json"])(
    "preserves transform tracks in %s",
    async (ext) => {
      const { root, dispose } = model();
      const item = object("Mesh", [0, 0, 0]);
      root.children[0].metadata.editorId = item.id;
      item.keyframes = [
        { time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        {
          time: 2,
          position: [5, 4, 3],
          rotation: [15, 30, 45],
          scale: [2, 2, 2],
        },
      ];
      try {
        const blob = exportModel(root, ext, [item]);
        const restored = await importModels([new File([blob], "move." + ext)]);
        const keys = restored.find((i) => i.kind === "Mesh")?.keyframes;
        expect(keys?.[1].position).toEqual([5, 4, 3]);
        expect(keys?.[1].rotation[1]).toBeCloseTo(30);
        expect(keys?.[1].scale).toEqual([2, 2, 2]);
      } finally {
        dispose();
      }
    },
  );
  it.each(["glb", "gltf", "json"])(
    "cuts and rebases named transform and weight clips in %s without changing the bind blend",
    async (ext) => {
      const item = object("Mesh", [0, 0, 0]);
      item.mesh = {
        positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        morphs: [
          {
            name: "Smile",
            weight: 0.25,
            positions: [0, 0, 0, 1, 0, 0, 0, 2, 0],
          },
          {
            name: "Blink",
            weight: 0.5,
            positions: [0, 0, 0, 1, 0, 0, 0, 1, 1],
          },
        ],
      };
      item.keyframes = [
        [0, 0.5],
        [1, 0.25],
        [0, 0.75],
      ].map((weights, time) => ({
        time,
        position: [time, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        weights,
      }));
      const root = new Group();
      const branch = buildImportedMesh(item);
      branch.metadata.editorId = item.id;
      root.add(branch);
      const [mesh] = branch.children;
      if (!(mesh instanceof Mesh)) throw Error("Missing mesh.");
      try {
        const blob = exportModel(root, ext, [item], undefined, [
          { name: "Up", start: 0.5, end: 1 },
          { name: "Down", start: 1, end: 1.5 },
        ]);
        const ranges: ClipRange[] = [];
        const imported = await importModels(
          [new File([blob], "blend." + ext)],
          ranges,
        );
        expect(ranges).toEqual([
          { name: "Up", start: 0, end: 0.5 },
          { name: "Down", start: 0.501, end: 1.001 },
        ]);
        const { items } = load(save({ name: "Blend", items: imported }));
        const draw = items.find((i) => i.kind === "Mesh");
        expect(
          draw?.mesh?.morphs?.map(({ name, weight }) => [name, weight]),
        ).toEqual([
          ["Smile", 0.25],
          ["Blink", 0.5],
        ]);
        expect(
          draw?.keyframes?.map(({ time, weights }) => [time, weights]),
        ).toEqual([
          [0, [0.5, 0.375]],
          [0.5, [1, 0.25]],
          [0.501, [1, 0.25]],
          [1.001, [0.5, 0.5]],
        ]);
        expect(
          items
            .find((i) => i.id === draw?.parentId)
            ?.keyframes?.map((k) => k.position[0]),
        ).toEqual([0.5, 1, 1, 1.5]);
        expect(Array.from(mesh.morphTargetWeights ?? [])).toEqual([0.25, 0.5]);
      } finally {
        if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
        mesh.bindGeometry.dispose();
        mesh.dispose();
      }
    },
  );
  it.each(["glb", "gltf"])(
    "bakes masked and reversed layer motion through a %s model with morph targets",
    async (ext) => {
      const item = object("Mesh", [0, 0, 0]);
      item.mesh = {
        positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        morphs: [
          {
            name: "Lip",
            weight: 0.125,
            positions: [0, 0, 0, 1, 0, 0, 0, 1, 1],
          },
        ],
      };
      item.keyframes = [0, 1, 2, 3, 4, 5, 6].map((time) => ({
        time,
        position: [time, time * 2, 0],
        rotation: [0, 0, time >= 4 ? (time - 4) * 360 : 0],
        scale: [1 + time / 10, 1, 1],
        weights: [time / 8],
        appearance: { visible: time < 2, opacity: time < 2 ? 1 : 0 },
        ...(time === 2 || time === 3
          ? { interpolation: { position: [1], weights: "step" as const } }
          : {}),
      }));
      const rig = object("Group", [0, 0, 0]);
      item.parentId = rig.id;
      const items = [rig, item];
      const layers: ClipLayer[] = [
        {
          source: "Reverse",
          from: 1,
          to: 0,
          startWeight: 0.25,
          endWeight: 1,
          targetIds: [rig.id, "missing"],
          includeDescendants: true,
        },
        {
          source: "Spin",
          from: 0,
          to: 1,
          startWeight: 0.5,
          endWeight: 0.5,
          additive: true,
          targetId: rig.id,
          includeDescendants: true,
        },
      ];
      const clips = [
        { name: "Base", start: 0, end: 1, layers },
        { name: "Reverse", start: 2, end: 4 },
        { name: "Spin", start: 4, end: 6 },
      ];
      const settings = {
        ...initialSettings,
        activeClip: "Base",
        duration: 6,
        clips,
      };
      const sample = clipSampler(settings, items);
      const original = save({ name: "Layered", items, settings });
      const root = new Group(),
        branch = buildImportedMesh(item);
      branch.metadata.editorId = item.id;
      const parent = new Group();
      parent.metadata.editorId = rig.id;
      parent.add(branch);
      root.add(parent);
      const [mesh] = branch.children;
      if (!(mesh instanceof Mesh)) throw Error("Missing mesh");
      try {
        const file = exportModel(root, ext + "-baked", items, undefined, clips);
        const ranges: ClipRange[] = [];
        const loaded = await importModels(
          [new File([file], "baked." + ext)],
          ranges,
        );
        expect(ranges.map((c) => c.name)).toEqual(["Base", "Reverse", "Spin"]);
        const draw = loaded.find((i) => i.kind === "Mesh")!;
        const transform = loaded.find((i) => i.id === draw.parentId)!;
        for (const time of [0, 0.00001, 0.123, 0.4999, 0.5, 0.5001, 0.723, 1]) {
          const expected = sample(item, time);
          const actual = pose(transform, time);
          expect(actual.position[0]).toBeCloseTo(expected.position[0], 3);
          expect(actual.position[1]).toBeCloseTo(expected.position[1], 3);
          expect(actual.scale[0]).toBeCloseTo(expected.scale[0], 3);
          expect(
            rotationQuaternion(actual.rotation).angleTo(
              rotationQuaternion(expected.rotation),
            ),
          ).toBeLessThan(0.0011);
          expect(pose(draw, time).sampledWeights![0]).toBeCloseTo(
            expected.sampledWeights![0],
            3,
          );
        }
        expect(draw.keyframes?.some((k) => k.appearance)).toBe(false);
        expect(transform.keyframes?.some((k) => k.appearance)).toBe(false);
        expect(pose(transform, ranges[1].start).position[0]).toBeCloseTo(2);
        expect(draw.mesh!.morphs![0].weight).toBe(0.125);
        expect(Array.from(mesh.morphTargetWeights!)).toEqual([0.125]);
        expect(save({ name: "Layered", items, settings })).toBe(original);
      } finally {
        if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
        mesh.bindGeometry.dispose();
        mesh.dispose();
      }
    },
  );

  it("reopens additive GLB spin beyond 100 turns without overflowing editable angles", async () => {
    const item = object("Mesh", [0, 0, 0]);
    item.keyframes = [0, 1, 2, 3].map((time) => ({
      time,
      position: [0, 0, 0],
      rotation: [0, 0, time % 2 ? 21600 : 0],
      scale: [1, 1, 1],
    }));
    const layers: ClipLayer[] = [
      {
        source: "Second",
        from: 0,
        to: 1,
        startWeight: 1,
        endWeight: 1,
        additive: true,
      },
    ];
    const clips = [
      { name: "Both", start: 0, end: 1, layers },
      { name: "Second", start: 2, end: 3 },
    ];
    const sample = clipSampler({ activeClip: "Both", clips });
    const { root, dispose } = model();
    root.children[0].metadata.editorId = item.id;
    try {
      const blob = exportModel(root, "glb-baked", [item], undefined, clips);
      const items = await importModels([new File([blob], "long-spin.glb")]);
      const target = items.find((i) => i.keyframes?.length)!;
      expect(
        target.keyframes!.every((k) =>
          k.rotation.every((v) => Math.abs(v) <= 36000),
        ),
      ).toBe(true);
      for (const time of [
        0.00041, 0.123, 0.7, 0.829, 0.83333, 0.835, 0.9, 0.9765, 1,
      ])
        expect(
          rotationQuaternion(pose(target, time).rotation).angleTo(
            rotationQuaternion(sample(item, time).rotation),
          ),
        ).toBeLessThan(0.0011);
    } finally {
      dispose();
    }
  });

  it("explains when adjacent baked keys coincide on a long combined timeline", async () => {
    const item = object("Mesh", [0, 0, 0]);
    item.keyframes = [0, 5e-8, 1e-7, 1400, 2800].map((time) => ({
      time,
      position: [time < 1e-7 ? 0 : 1, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      interpolation: { position: "step" },
    }));
    const layers: ClipLayer[] = [
      { source: "Source", from: 0, to: 1, startWeight: 1, endWeight: 1 },
    ];
    const clips = [
      { name: "Source", start: 0, end: 1400 },
      { name: "Later", start: 1400, end: 2800, layers },
    ];
    const { root, dispose } = model();
    root.children[0].metadata.editorId = item.id;
    try {
      const blob = exportModel(root, "glb-baked", [item], undefined, clips);
      await expect(
        importModels([new File([blob], "submicrosecond.glb")]),
      ).rejects.toThrow(/timeline precision/);
    } finally {
      dispose();
    }
  });

  function packedAnimation() {
    const streams = [
      [0, 0, 0, 1, 0, 0, 0, 1, 0], // bind triangle
      [0, 0, 0, 0, 0, 0, 0, 1, 0], // first target deltas
      [0, 0, 0, 0, 0, 0, 0, 0, 1], // second target deltas
      [0, 1],
      [0, 1, 1, 0],
      [0, 0, 0, 2, 0, 0], // time, packed weights, translation
    ];
    const bytes = new Float32Array(streams.flat());
    let offset = 0;
    const primitive = {
      attributes: { POSITION: 0 },
      targets: [{ POSITION: 1 }, { POSITION: 2 }],
    };
    const name = "a".repeat(130);
    const model = {
      asset: { version: "2.0" },
      buffers: [{ uri: "packed.bin", byteLength: bytes.byteLength }],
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
        const scalar = bufferView === 3 || bufferView === 4;
        return {
          bufferView,
          componentType: 5126,
          count: stream.length / (scalar ? 1 : 3),
          type: scalar ? "SCALAR" : "VEC3",
          min: scalar ? [0] : [0, 0, 0],
          max: scalar ? [1] : [Math.max(...stream), 1, 1],
        };
      }),
      meshes: [
        { primitives: [primitive, primitive], weights: [0.25, 0.5] },
        { primitives: [primitive] },
      ],
      nodes: [
        { mesh: 0, children: [1] },
        { mesh: 1, name: "Child" },
      ],
      scenes: [{ nodes: [0] }],
      scene: 0,
      animations: ["weights", "translation"].map((path, i) => ({
        name,
        samplers: [{ input: 3, output: 4 + i }],
        channels: [{ sampler: 0, target: { node: i, path } }],
      })),
    };
    return { model, bytes, name };
  }

  it("applies packed glTF weights only to the target primitives and restores their bind blend for other clips", async () => {
    const { model, bytes, name } = packedAnimation();
    const clips: ClipRange[] = [];
    const items = await importModels(
      [
        new File([JSON.stringify(model)], "packed.gltf"),
        new File([bytes], "packed.bin"),
      ],
      clips,
    );
    expect(clips.map((c) => c.name)).toEqual([
      name.slice(0, 128),
      name.slice(0, 124) + " (2)",
    ]);
    const draws = items.filter((i) => i.mesh && i.name !== "Child");
    expect(draws).toHaveLength(2);
    for (const draw of draws)
      expect(draw.keyframes?.map((k) => k.weights)).toEqual([
        [0, 1],
        [1, 0],
        [0.25, 0.5],
        [0.25, 0.5],
      ]);
    const child = items.find((i) => i.name === "Child");
    expect(child?.keyframes?.at(-1)?.position).toEqual([2, 0, 0]);
    expect(child?.keyframes?.some((k) => k.weights)).toBe(false);
  });

  it("skips animations from other glTF scenes and releases temporary resources on success and rejection", async () => {
    const { model, bytes, name } = packedAnimation();
    // The referenced node indices still exist in the animation target table
    // even when the default scene contains only the shared Child node.
    const selected = {
      ...model,
      scene: 1,
      scenes: [{ nodes: [0, 1] }, { nodes: [1] }],
      nodes: [{ mesh: 0 }, model.nodes[1]],
      materials: [{ name: "Declared" }],
      animations: [
        model.animations[0],
        {
          ...model.animations[1],
          channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
        },
        model.animations[1],
      ],
    };
    const input = [
      new File([JSON.stringify(selected)], "scenes.gltf"),
      new File([bytes], "packed.bin"),
    ];
    const live = () => [
      liveMaterialCount(),
      liveGeometryCount(),
      liveTextureCount(),
    ];
    const before = live();
    const ranges: ClipRange[] = [];
    const visible = await importModels(input, ranges);
    expect(ranges).toEqual([{ name: name.slice(0, 128), start: 0, end: 1 }]);
    expect(
      visible
        .find((item) => item.name === "Child")
        ?.keyframes?.map((k) => k.time),
    ).toEqual([0, 1]);
    expect(live()).toEqual(before);

    const full = Array.from({ length: 64 }, (_, i) => ({
      name: String(i),
      start: 0,
      end: 1,
    }));
    await expect(importModels(input, full)).rejects.toThrow(
      /64 animation clips/,
    );
    expect(live()).toEqual(before);
  });
  it.each([
    { surface: {}, size: 3, attenuated: false },
    { surface: { sizeAttenuation: true }, size: 0.05, attenuated: true },
    {
      surface: { sizeAttenuation: false, pointSize: 12 },
      size: 12,
      attenuated: false,
    },
  ])(
    "reimports indexed Object JSON point draws with $size units and attenuation $attenuated",
    async ({ surface, size, attenuated }) => {
      const item = object("Mesh", [0, 0, 0], "#00ff00");
      item.mesh = {
        mode: "points",
        positions: [0, 0, 0, 1, 2, 3, 4, 5, 6],
        indices: [2, 0],
        colors: [1, 0, 0, 0.5, 0, 1, 0, 1, 0, 0, 1, 1],
      };
      item.surface = surface;
      const branch = buildImportedMesh(item);
      branch.metadata.editorId = item.id;
      const draw = branch.children[0];
      if (!(draw instanceof Mesh)) throw Error("Missing point draw.");
      draw.position.set(2, 4, 6);
      try {
        const doc = exportModel(branch, "json", [item]);
        const serialized = JSON.parse(await doc.text());
        expect(serialized.materials[0]).toMatchObject({
          type: "PointsMaterial",
          size,
          sizeAttenuation: attenuated,
        });
        const items = await importModels([new File([doc], "cloud.json")]);
        const restored = load(save({ name: "Cloud", items })).items.find(
          (i) => i.mesh?.mode === "points",
        )!;
        expect(restored.position).toEqual([2, 4, 6]);
        expect(restored.mesh!.positions).toEqual(item.mesh.positions);
        expect(restored.mesh!.indices).toEqual(item.mesh.indices);
        expect(restored.mesh!.colors).toEqual(item.mesh.colors);
        expect(restored.surface).toMatchObject({
          pointSize: size,
          sizeAttenuation: attenuated,
        });
        expect(restored.color).toBe("#00ff00");
      } finally {
        draw.bindGeometry.dispose();
        draw.material.dispose();
        draw.dispose();
      }
    },
  );

  it.each(["json", "glb", "gltf"])(
    "keeps cutout opacity separate from blending in %s",
    async (ext) => {
      const { root, dispose } = model();
      const lines = new Mesh(
        new BufferGeometry({
          positions: new Float32Array([0, 0, 0, 1, 1, 1]),
          mode: "lines",
        }),
        new StandardMaterial(),
      );
      try {
        const box = root.children[0];
        if (
          !(box instanceof Mesh) ||
          !(box.material instanceof StandardMaterial)
        )
          throw Error("Missing surface.");
        const paint = box.material;
        paint.opacity = 0.75;
        paint.transparent = false;
        paint.alphaCutoff = 0.4;
        paint.depthWrite = true;
        paint.depthTest = false;
        paint.forceSinglePass = true;
        paint.clearcoat = 0.6;
        paint.setEmissive(0, 3, 0);
        if (ext === "json") root.add(lines);
        const blob = exportModel(root, ext);
        const items = await importModels([new File([blob], "cutout." + ext)]);
        const item = load(save({ name: "Cutout", items })).items.find(
          (i) => i.name === "Box",
        )!;
        expect(item.opacity).toBeCloseTo(0.75);
        expect(item.surface?.alphaTest).toBeCloseTo(0.4);
        expect(item.surface?.transparent).toBe(false);
        expect(item.surface?.clearcoat).toBeCloseTo(0.6);
        expect(item.emissive).toBe("#00ff00");
        expect(item.surface?.emissiveIntensity).toBeCloseTo(3);
        if (ext === "json") {
          expect(item.surface?.depthTest).toBe(false);
          expect(item.surface?.depthWrite).toBe(true);
          expect(item.surface?.forceSinglePass).toBe(true);
        }
      } finally {
        lines.material.dispose();
        lines.bindGeometry.dispose();
        lines.dispose();
        dispose();
      }
    },
  );

  it.each(["json", "glb", "gltf"])(
    "restores the authored orthographic bounds independent of viewport aspect in %s",
    async (ext) => {
      const { root, dispose } = model();
      const shifted = ext === "json";
      const lens = {
        left: shifted ? -2 : -6,
        right: 6,
        top: 4,
        bottom: shifted ? -1 : -4,
        near: 0.5,
        far: 123,
        zoom: 2,
      };
      const camera = new OrthographicCamera(lens);
      camera.name = "Survey";
      camera.position.set(3, 4, 5);
      root.add(camera);
      try {
        if (shifted) {
          expect(() => exportModel(root, "gltf")).toThrow(
            /centered bounds.*Object JSON/,
          );
          expect(() => exportModel(root, "glb")).toThrow(
            /centered bounds.*Object JSON/,
          );
        }
        const blob = exportModel(root, ext);
        const items = await importModels([new File([blob], "view." + ext)]);
        const item = load(save({ name: "View", items })).items.find(
          (i) => i.name === "Survey",
        )!;
        expect(item.position).toEqual([3, 4, 5]);
        for (const aspect of [0.5, 2]) {
          const actual = cameraLens(item.camera, aspect);
          expect(actual.customFrustum).toBe(true);
          expect(actual.near).toBeCloseTo(lens.near);
          expect(actual.far).toBeCloseTo(lens.far);
          if (shifted) expect(actual).toMatchObject(lens);
          else {
            // glTF stores the projected dimensions, folding zoom into xmag/ymag.
            for (const edge of ["left", "right", "top", "bottom"] as const)
              expect(actual[edge] / actual.zoom).toBeCloseTo(
                lens[edge] / lens.zoom,
              );
          }
        }
      } finally {
        dispose();
      }
    },
  );

  it.each(["glb", "gltf", "json"])(
    "round trips physical material and transparency through %s",
    async (ext) => {
      const { root, dispose } = model();
      try {
        const [node] = root.children;
        if (
          !(node instanceof Mesh) ||
          !(node.material instanceof StandardMaterial)
        )
          throw Error("Missing material.");
        node.material.opacity = 0.45;
        node.material.transparent = true;
        node.material.clearcoat = 0.7;
        node.material.transmission = 0.25;
        const blob = exportModel(root, ext);
        const items = await importModels([new File([blob], "clear." + ext)]);
        const box = items.find((item) => item.kind === "Mesh");
        expect(box?.opacity).toBeCloseTo(0.45);
        expect(box?.material).toBe("physical");
        expect(box?.surface?.clearcoat).toBeCloseTo(0.7);
        expect(box?.surface?.transmission).toBeCloseTo(0.25);
      } finally {
        dispose();
      }
    },
  );
  it.each(["glb", "gltf", "json"])(
    "relinks skin weights to the restored joints in %s",
    async (ext) => {
      const root = new Group();
      const geometry = new BufferGeometry({
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        joints: new Uint16Array(12),
        weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
      });
      const mesh = new Mesh(geometry, new StandardMaterial());
      const bone = new Bone();
      root.add(mesh);
      root.add(bone);
      mesh.skeleton = new Skeleton([bone]);
      try {
        const blob = exportModel(root, ext);
        const imported = await importModels([new File([blob], "rig." + ext)]);
        const { items } = load(save({ name: "Rig", items: imported }));
        const joint = items.find((item) => item.bone)!;
        const source = items.find((item) => item.mesh)!;
        expect(source.mesh?.skin?.bones).toEqual([joint.id]);
        const branch = buildImportedMesh(source);
        const moved = new Bone();
        moved.position.set(4, 0, 0);
        bindSkins(items, (id) => (id === joint.id ? moved : branch));
        const [child] = branch.children;
        if (!(child instanceof Mesh)) throw Error("Missing mesh.");
        expect(child.geometry.positions[0]).toBeCloseTo(4);
        moved.position.set(2, 0, 0);
        expect(child.geometry.positions[0]).toBeCloseTo(2);
        if (child.material instanceof StandardMaterial)
          child.material.dispose();
        child.bindGeometry.dispose();
        child.dispose();
        expect(() =>
          load(
            save({ name: "Broken", items: items.filter((i) => i !== joint) }),
          ),
        ).toThrow(/bone/);
        source.mesh!.skin!.joints[0] = 1;
        expect(() => load(save({ name: "Broken", items }))).toThrow(/joint/);
      } finally {
        geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
    },
  );
  it("reads plain JSON in .js, preserving the app camera and consecutive clips", async () => {
    const data = {
      metadata: { type: "App" },
      scene: {
        object: {
          type: "Scene",
          uuid: "root",
          children: [
            {
              type: "PerspectiveCamera",
              name: "Lens",
              uuid: "lens",
              fov: 45,
              near: 0.2,
              far: 900,
              aspect: 1,
            },
          ],
          animations: ["first", "second"],
        },
        animations: [
          {
            uuid: "first",
            name: "Slide",
            duration: 2,
            tracks: [
              {
                name: "Lens.position",
                type: "vector",
                times: [0, 2],
                values: [0, 1, 0, 8, 1, 0],
              },
            ],
          },
          {
            uuid: "second",
            name: "Pan",
            duration: 3,
            tracks: [
              {
                name: "Lens.rotation[y]",
                type: "number",
                times: [0, 3],
                values: [1, 2],
              },
            ],
          },
        ],
      },
      camera: {
        object: {
          type: "PerspectiveCamera",
          uuid: "other",
          fov: 57,
          near: 0.2,
          far: 900,
          aspect: 1,
        },
      },
    };
    const ranges: ClipRange[] = [{ name: "Slide", start: 0, end: 1 }];
    const source = new File([JSON.stringify(data)], "app.js");
    const items = await importModels([source], ranges);
    expect(ranges).toEqual([
      { name: "Slide", start: 0, end: 1 },
      { name: "Slide (2)", start: 0, end: 2 },
      { name: "Pan", start: 2.001, end: 2.001 + 3 },
    ]);
    const full = Array.from({ length: 63 }, (_, i) => ({
      name: String(i),
      start: 0,
      end: 1,
    }));
    await expect(importModels([source], full)).rejects.toThrow(
      /64 animation clips/,
    );
    expect(full).toHaveLength(63);
    const lens = items.find((it) => it.name === "Lens");
    expect(
      lens?.keyframes?.map((frame) => Math.round(frame.time * 1000)),
    ).toEqual([0, 2000, 2001, 5001]);
    expect(lens?.keyframes?.[1].position).toEqual([8, 1, 0]);
    expect(lens?.keyframes?.at(-1)?.rotation[1]).toBeCloseTo(360 / Math.PI);
    expect(
      items.find((it) => it.name === "Editor camera")?.camera?.fov,
    ).toBeCloseTo(57);
    await expect(
      importModels([new File(["postMessage({})"], "unsafe.js")]),
    ).rejects.toThrow(/JSON/);
  });

  it("exports only the selected OBJ subtree including parent transforms", async () => {
    const scene = new Group();
    const left = model(),
      right = model();
    try {
      left.root.metadata.editorId = "target";
      left.root.position.set(10, 0, 0);
      right.root.children[0].name = "Other";
      scene.add(left.root);
      scene.add(right.root);
      const blob = exportModel(scene, "obj", [], "target");
      const text = await blob.text();
      expect(text).not.toContain("Other");
      const items = await importModels([new File([blob], "selection.obj")]);
      const mesh = items.find((item) => item.kind === "Mesh")?.mesh;
      expect(mesh?.positions[0]).toBeGreaterThan(10);
      expect(() => exportModel(scene, "obj", [], "missing")).toThrow(/Select/);
    } finally {
      left.dispose();
      right.dispose();
    }
  });
  it.each(["ext", "khr"])(
    "decodes %s meshopt geometry and animation from a local GLB",
    async (mode) => {
      const bytes = await readFile(
        new URL(
          "../fixtures/gltf/meshopt/" + mode + "-cube.glb",
          import.meta.url,
        ),
      );
      const items = await importModels([
        new File([Uint8Array.from(bytes)], "cube.glb"),
      ]);
      const mesh = items.find((item) => item.mesh);
      expect(mesh?.mesh?.positions.length).toBe(72);
      expect(mesh?.mesh?.indices?.length).toBe(36);
      expect(mesh?.keyframes?.map((k) => k.time)).toEqual([0, 1, 2]);
    },
  );
  it.each(["gltf", "glb"])(
    "keeps named morph targets separate from a posed skeleton in %s",
    async (ext) => {
      const root = new Group();
      const geometry = new BufferGeometry({
        positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
        positions1: Float32Array.of(0, 2, 0, 1, 2, 0, 0, 3, 0),
        joints: new Uint16Array(12),
        weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
      });
      const mesh = new Mesh(geometry, new StandardMaterial());
      const bone = new Bone();
      root.add(mesh);
      root.add(bone);
      mesh.addComponent(new MorphWeights([0.5], ["Rise"]));
      mesh.skeleton = new Skeleton([bone]);
      try {
        const bytes = exportModel(root, ext);
        const items = await importModels([new File([bytes], "morph." + ext)]);
        const original = items.find((it) => it.mesh)!;
        expect(original.mesh?.positions[1]).toBe(0);
        expect(original.mesh?.morphs?.[0]).toMatchObject({
          name: "Rise",
          weight: 0.5,
        });
        expect(original.mesh?.morphs?.[0].positions[1]).toBe(2);
        const branch = buildImportedMesh(original);
        bindSkins(items, (id) => (id === original.id ? branch : bone));
        const [child] = branch.children;
        if (!(child instanceof Mesh)) throw Error("Missing mesh.");
        expect(child.geometry.positions[1]).toBeCloseTo(1);
        expect(child.bindGeometry.positions[1]).toBe(0);
        if (child.material instanceof StandardMaterial)
          child.material.dispose();
        child.bindGeometry.dispose();
        child.dispose();
      } finally {
        mesh.dispose();
        mesh.material.dispose();
        geometry.dispose();
      }
    },
  );
  it.each(exportExtensions)(
    "round trips a mesh through %s and editable project JSON",
    async (ext) => {
      const { root, dispose } = model();
      try {
        const blob = exportModel(root, ext);
        const name =
          ext === "obj-mtl" ? "export.zip" : "export." + ext.split("-")[0];
        const items = await importModels([new File([blob], name)]);
        const restored = load(save({ name: "Edited", items }));
        const box = restored.items.find((it) => it.kind === "Mesh")!;
        expect(box.mesh?.positions.length).toBeGreaterThan(0);
        if (["glb", "gltf", "json"].includes(ext)) {
          expect(box.position).toEqual([3, 0, 0]);
          expect(restored.items.find((i) => i.id === box.parentId)?.name).toBe(
            "Shelf",
          );
          expect(box.color).toBe("#ff0000");
          expect(box.roughness).toBeCloseTo(0.37);
        }
        const group = buildImportedMesh(box);
        const node = group.children[0];
        expect(node.name).toBe("Paint");
        if (!(node instanceof Mesh)) throw Error("Expected a renderable mesh.");
        expect(node.geometry.normals?.length).toBe(
          node.geometry.positions.length,
        );
        node.geometry.dispose();
        if (node.material instanceof StandardMaterial) node.material.dispose();
        node.dispose();
      } finally {
        dispose();
      }
    },
  );
  it("loads a dropped material library and the same pair inside a ZIP", async () => {
    const files = [
      new File([triangle], "shape.OBJ"),
      new File([red], "shape.mtl"),
    ];
    const bytes = writeModelArchive([
      { name: "shapes/shape.obj", data: new TextEncoder().encode(triangle) },
      { name: "shapes/shape.mtl", data: new TextEncoder().encode(red) },
    ]);
    for (const selection of [files, [new File([bytes], "set.zip")]]) {
      const items = await importModels(selection);
      expect(items.find((item) => item.name === "Triangle")?.color).toBe(
        "#ff0000",
      );
    }
  });

  it("resolves local glTF buffers and rejects remote URLs without fetching", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const data = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const model = await importModels([
      gltf("data/one%20part.bin"),
      new File([data], "one part.bin"),
    ]);
    expect(model.find((item) => item.kind === "Mesh")?.mesh?.positions).toEqual(
      Array.from(data),
    );
    await expect(
      importModels([gltf("https://remote.example/file.bin")]),
    ).rejects.toThrow();
    await expect(importModels([gltf("data.bin")])).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps URL-encoded Unicode resource paths distinct across ZIP subfolders", async () => {
    const source = await gltf("../buffers/t%C3%A9st%20file.bin").arrayBuffer();
    const positions = (x: number) => [0, 0, 0, x, 0, 0, 0, 1, 0];
    const zip = writeModelArchive(
      ["A", "B"].flatMap((dir, i) => [
        { name: dir + "/models/scene.gltf", data: new Uint8Array(source) },
        {
          name: dir + "/buffers/TE\u0301st file.bin",
          data: new Uint8Array(new Float32Array(positions(i + 1)).buffer),
        },
      ]),
    );
    const items = await importModels([new File([zip], "scenes.zip")]);
    expect(items.filter((i) => i.mesh).map((i) => i.mesh?.positions)).toEqual([
      positions(1),
      positions(2),
    ]);
    expect(save({ name: "Collection", items })).not.toContain("models/");
  });

  it("rejects malformed, ambiguous or escaping paths without searching other folders", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const file = (name: string) => located(new File([], "a.obj"), name);
    await expect(
      importModels([file("A/Café.obj"), file("a/cafe\u0301.OBJ")]),
    ).rejects.toThrow(/distinct/);
    for (const name of [
      "a/../b.obj",
      "a//b.obj",
      "/b.obj",
      "a/\ud800.obj",
      "a/\u0000.obj",
      "C:\\private\\b.obj",
      "x".repeat(4097),
      "é".repeat(2049),
    ])
      await expect(importModels([file(name)])).rejects.toThrow(/path|Unicode/);
    const valid = new File(
      [new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])],
      "valid.bin",
    );
    for (const uri of [
      "../../valid.bin",
      "..%2fvalid.bin",
      "%2E%2E/%2e%2E/valid.bin",
      "nested/valid.bin",
      "../%FF.bin",
      "//host/valid.bin",
      "https://example.com/valid.bin",
    ]) {
      await expect(
        importModels([
          located(gltf(uri), "set/model.gltf"),
          located(valid, "valid.bin"),
        ]),
      ).rejects.toThrow();
    }
    await expect(
      importModels([
        located(gltf("\ud800.bin"), "set/model.gltf"),
        located(valid, "set/\ufffd.bin"),
      ]),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads every directory batch in a drop and resolves MTLs beside each model", async () => {
    const child = (name: string, data: string) => ({
      name,
      isFile: true,
      file: (resolve: (file: File) => void) => resolve(new File([data], name)),
    });
    const directory = (name: string, ...batches: unknown[][]) => ({
      name,
      isDirectory: true,
      createReader: () => ({
        readEntries: (resolve: (entries: unknown[]) => void) =>
          resolve(batches.shift() ?? []),
      }),
    });
    const transfer = (entry: unknown) =>
      ({
        files: [],
        items: [{ kind: "file", webkitGetAsEntry: () => entry }],
      }) as unknown as DataTransfer;
    const model = child("shape.obj", triangle.replace("mtllib shape.mtl", ""));
    const set = directory(
      "Kit",
      [directory("first", [model], [child("shape.mtl", red)])],
      [
        directory("second", [
          model,
          child("shape.mtl", red.replace("1 0 0", "0 1 0")),
        ]),
      ],
      [directory(".hidden", [child("bad.js", "bad")])],
    );
    const items = await importModels(await droppedFiles(transfer(set)));
    expect(items.filter((i) => i.mesh).map((i) => i.color)).toEqual([
      "#ff0000",
      "#00ff00",
    ]);
    await expect(
      droppedFiles(transfer(directory("bad", [model], [null]))),
    ).rejects.toThrow(/read/);
    const many = (length: number) =>
      transfer(
        directory(
          "many",
          Array.from({ length }, () => model),
        ),
      );
    await expect(droppedFiles(many(257))).rejects.toThrow(/256/);
    await expect(droppedFiles(many(4096))).rejects.toThrow(/4096/);
    let deep = directory("root");
    for (let i = 0; i < 65; i++) deep = directory("child", [deep]);
    await expect(droppedFiles(transfer(deep))).rejects.toThrow(/64/);
  });

  it("keeps scene data from Three editor files and leaves script records behind", async () => {
    const { root, dispose } = model();
    try {
      const scene: unknown = JSON.parse(await exportModel(root, "json").text());
      const file = new File(
        [
          JSON.stringify({
            metadata: { type: "App" },
            scene,
            scripts: { box: [{ source: "throw Error('unexpected')" }] },
          }),
        ],
        "app.json",
      );
      const items = await importModels([file]);
      expect(items.some((item) => item.name === "Box")).toBe(true);
      expect(items.every((item) => item.scripts === undefined)).toBe(true);
    } finally {
      dispose();
    }
  });
  it("preserves point clouds and tessellates SVG fills and strokes", async () => {
    const svg =
      '<svg><path d="M0 0 L10 0 L10 10 Z" fill="#aabbcc"/><path d="M1 1 L6 3" fill="none" stroke="red"/></svg>';
    const items = await importModels([
      new File([svg], "paths.svg"),
      new File(["1 2 3\n4 5 6"], "cloud.xyz"),
    ]);
    expect(
      items.filter((i) => i.mesh?.mode === "triangles").map((it) => it.color),
    ).toEqual(["#aabbcc", "#ff0000"]);
    expect(
      items.find((i) => i.mesh?.mode === "points")?.mesh?.positions,
    ).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("rejects ambiguous, malformed and oversized selections before applying edits", async () => {
    await expect(
      importModels([new File(["bad"], "mesh.glb")]),
    ).rejects.toThrow();
    await expect(importModels([new File([], "file.js")])).rejects.toThrow();
    await expect(
      importModels([new File([], "a.obj"), new File([], "A.obj")]),
    ).rejects.toThrow(/distinct/);
    await expect(
      importModels(
        Array.from({ length: 257 }, (_, i) => new File([], i + ".obj")),
      ),
    ).rejects.toThrow(/256/);
    const zip = writeModelArchive([
      { name: "nest.zip", data: new Uint8Array() },
    ]);
    await expect(importModels([new File([zip], "file.zip")])).rejects.toThrow(
      /Nested/,
    );
    expect(() => exportModel(new Group(), "unknown")).toThrow(/Unsupported/);
  });
});
