import { readFile } from "node:fs/promises";
import {
  AnimationClip,
  AnimationTrack,
  numberAdapter,
  vector3Adapter,
} from "@fourjs/animation";
import { createUsdLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Bone, Group, MorphWeights, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/usd.js";
import { exportMeshSceneUsdz } from "../src/usdz.js";

function fixture(skin: boolean) {
  const positions = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    normals = Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1);
  const g = new BufferGeometry({
    positions,
    normals,
    indices: Uint16Array.of(0, 1, 2, 2, 0, 1),
    positions1: positions.map((v, i) => v + (i % 3 === 2 ? 1 : 0)),
    normals1: normals.map((v, i) => v + (i % 3 === 1 ? 0.5 : 0)),
    extraMorphTargets: [
      { positions: positions.map((v, i) => v + (i % 3 === 0 ? 2 : 0)) },
    ],
    joints: skin ? new Uint16Array(12) : undefined,
    weights: skin
      ? Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
      : undefined,
  });
  g.addGroup(0, 3, 0);
  g.addGroup(3, 3, 1);
  const mesh = new Mesh(g, [new StandardMaterial(), new StandardMaterial()]);
  mesh.addComponent(new MorphWeights([0, 0.25]));
  const root = new Group();
  root.add(mesh);
  const b = new Bone();
  if (skin) {
    root.add(b);
    mesh.skeleton = new Skeleton([b]);
  }
  const clip = new AnimationClip({
    name: "expression",
    tracks: [
      ...(skin
        ? [
            new AnimationTrack({
              path: "nodes.0.transform.position",
              adapter: vector3Adapter,
              times: [0, 1],
              values: [new Vector3(), new Vector3(0, 2, 0)],
            }),
          ]
        : []),
      new AnimationTrack({
        path: "morphTargetWeights.0",
        adapter: numberAdapter,
        times: [0, 1],
        values: [0, 1],
      }),
    ],
  });
  return exportMeshSceneUsdz(root, {
    animation: { clip, target: mesh, nodes: [b] },
  });
}

it.each([false, true])(
  "round-trips two weighted material draws with normal offsets and optional joint binding (%s)",
  async (skin) => {
    const bytes = fixture(skin);
    const scene = instantiateUsd(
      await createUsdLoader().load(new Response(bytes), "expression.usdz"),
    );
    expect(scene.meshes).toHaveLength(2);
    scene.timeline.setTime(0.5);
    for (const m of scene.meshes) {
      expect([...m.morphTargetWeights!]).toEqual([0.5, 0.25]);
      expect(m.bindGeometry.positions1![2]).toBe(1);
      expect(m.bindGeometry.normals1![1]).toBe(0.5);
      expect(m.bindGeometry.extraMorphTargets![0].positions[0]).toBe(
        m.bindGeometry.positions[0] + 2,
      );
      expect([...m.geometry.positions]).toEqual(
        Array.from(
          m.bindGeometry.positions,
          (v, i) => v + (i % 3 === 1 ? Number(skin) : 0.5),
        ),
      );
      expect(!!m.skeleton).toBe(skin);
    }
    scene.dispose();
  },
);

const sparse = await readFile(
  new URL("./fixtures/usd/sparse-shapes.usda", import.meta.url),
  "utf8",
);
const load = async (text: string) =>
  instantiateUsd(
    await createUsdLoader().load(new Response(text), "sparse.usda"),
  );
it("reads an OpenUSD-authored sparse target and remaps the animation token order", async () => {
  const scene = await load(sparse);
  scene.timeline.setTime(0.75);
  const m = scene.meshes[0];
  expect([...m.morphTargetWeights!]).toEqual([0.75]);
  expect([...m.bindGeometry.positions1!]).toEqual([0, 1, 0, 0, 0, 0, 1, 2, 0]);
  expect(m.metadata.usdBlendShapes).toEqual(["Smile"]);
  const archived = exportMeshSceneUsdz(scene.scene);
  const reload = instantiateUsd(
    await createUsdLoader().load(new Response(archived), "static.usdz"),
  );
  expect(reload.meshes[0].metadata.usdBlendShapes).toEqual(["Smile"]);
  expect([...reload.meshes[0].morphTargetWeights!]).toEqual([0.75]);
  scene.dispose();
  reload.dispose();
});

it.each([
  ["pointIndices = [1]", "pointIndices = [3]", "point indices"],
  ["offsets = [(0, 2, 0)]", "offsets = []", "offset count"],
  [
    "skel:blendShapeTargets = </Actor/Smile>",
    "skel:blendShapeTargets = </Actor/Absent>",
    "Missing USD BlendShape",
  ],
  [
    'skel:blendShapes = ["Smile"]',
    'skel:blendShapes = ["Smile","Smile"]',
    "count or ordering",
  ],
  [
    "uniform int[] pointIndices = [1]",
    "float inbetweens:half = 0.5",
    "in-between",
  ],
])(
  "rejects malformed or unrepresentable authored shape data (%s)",
  async (from, to, message) => {
    await expect(load(sparse.replace(from, to))).rejects.toThrow(message);
  },
);

it("preserves mixed stepped and curved channels on a shared weight timeline", async () => {
  const scene = await load(sparse);
  const m = scene.meshes[0];
  const make = (interpolation: "step" | "cubic") =>
    new AnimationClip({
      name: "motion",
      tracks: [
        new AnimationTrack({
          path: "morphTargetWeights.0",
          adapter: numberAdapter,
          interpolation,
          times: [0, 1, 2],
          values: [0, 1, 0.5],
        }),
      ],
    });
  for (const mode of ["step", "cubic"] as const) {
    const clip = make(mode);
    const bytes = exportMeshSceneUsdz(m, {
      animation: { clip },
      animationSampleRate: 4,
    });
    const out = instantiateUsd(
      await createUsdLoader().load(new Response(bytes), "weight.usdz"),
    );
    out.timeline.setTime(0.75);
    expect(out.meshes[0].morphTargetWeights![0]).toBeCloseTo(
      Number(clip.tracks[0].sample(0.75, 0)),
    );
    out.dispose();
  }
  expect(() =>
    exportMeshSceneUsdz(m, {
      animation: { clip: make("cubic") },
      animationSampleRate: 1e8,
    }),
  ).toThrow("sample limit");
  m.metadata.usdBlendShapes = ["Smile", "Duplicate"];
  expect(() => exportMeshSceneUsdz(m)).toThrow("shape names");
  scene.dispose();
});

it("keeps unanimated targets available with zero influence when no source is bound", async () => {
  const asset = await load(
    sparse.replace("rel skel:animationSource = </Actor/Animation>", ""),
  );
  expect([...asset.meshes[0].morphTargetWeights!]).toEqual([0]);
  asset.dispose();
});

it("exports a normal-only target with implicit zero weights and detects unsupported streams", async () => {
  const g = new BufferGeometry({
    positions: new Float32Array(9),
    normals: new Float32Array(9),
    normals1: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0),
    tangents: Float32Array.of(1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1),
  });
  const m = new Mesh(g, new StandardMaterial());
  const bytes = exportMeshSceneUsdz(m);
  const out = instantiateUsd(
    await createUsdLoader().load(new Response(bytes), "normals.usdz"),
  );
  expect([...out.meshes[0].morphTargetWeights!]).toEqual([0]);
  expect([...out.meshes[0].bindGeometry.normals1!]).toEqual([...g.normals1!]);
  m.addComponent(new MorphWeights(2));
  expect(() => exportMeshSceneUsdz(m)).toThrow("target count");
  g.tangents1 = new Float32Array(9);
  expect(() => exportMeshSceneUsdz(m)).toThrow("tangent offsets");
  out.dispose();
});
it.each([
  ["pointIndices = [1]", "pointIndices = [1,1]", "point indices"],
  ["pointIndices = [1]", "pointIndices = [-1]", "point indices"],
  ['uniform token[] skel:blendShapes = ["Smile"]', "", "shape binding"],
  ['skel:blendShapes = ["Smile"]', "skel:blendShapes = []", "count"],
])(
  "rejects malformed sparse indices or absent binding token arrays (%s)",
  async (from, to, message) => {
    await expect(load(sparse.replace(from, to))).rejects.toThrow(message);
  },
);
it("reads shapes without position offsets and leaves unmatched animation tokens at zero", async () => {
  const scene = await load(
    sparse
      .replace("uniform vector3f[] offsets = [(0, 2, 0)]", "")
      .replace('["Extra", "Smile"]', '["Extra", "Other"]')
      .replace(
        "rel skel:skeleton = </Actor/Rig>",
        "rel skel:animationSource = </Actor/Animation>",
      ),
  );
  scene.timeline.setTime(0.5);
  expect([...scene.meshes[0].morphTargetWeights!]).toEqual([0]);
  expect([...scene.meshes[0].bindGeometry.positions1!]).toEqual([
    ...scene.meshes[0].bindGeometry.positions,
  ]);
  scene.dispose();
});

it("exports a position-only target and round-trips its offsets", async () => {
  const positions = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0);
  const g = new BufferGeometry({
    positions,
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
    positions1: positions.map((v, i) => v + (i % 3 === 2 ? 1 : 0)),
  });
  const m = new Mesh(g, new StandardMaterial());
  m.addComponent(new MorphWeights([0.5]));
  const out = instantiateUsd(
    await createUsdLoader().load(
      new Response(exportMeshSceneUsdz(m)),
      "positions.usdz",
    ),
  );
  expect([...out.meshes[0].morphTargetWeights!]).toEqual([0.5]);
  expect([...out.meshes[0].bindGeometry.positions1!]).toEqual([
    ...g.positions1!,
  ]);
  out.dispose();
});

it("exports a normal-only target with a nonzero default weight and round-trips its normal offsets", async () => {
  const g = new BufferGeometry({
    positions: new Float32Array(9),
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
    normals1: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0),
  });
  const m = new Mesh(g, new StandardMaterial());
  m.addComponent(new MorphWeights([0.25]));
  const out = instantiateUsd(
    await createUsdLoader().load(
      new Response(exportMeshSceneUsdz(m)),
      "normals.usdz",
    ),
  );
  expect([...out.meshes[0].morphTargetWeights!]).toEqual([0.25]);
  expect([...out.meshes[0].bindGeometry.normals1!]).toEqual([...g.normals1!]);
  out.dispose();
});

it("pins r187 USDZExporter to writing no tangent blend-shape attribute", async () => {
  const source = await readFile(
    new URL(
      "../../../node_modules/three/examples/jsm/exporters/USDZExporter.js",
      import.meta.url,
    ),
    "utf8",
  );
  const code = source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");
  // USD attribute declarations are template properties such as
  // "normal3f[] normals = [...]" and "vector3f[] offsets = [...]"; a tangent
  // blend-shape stream would declare one the same way.
  expect(
    code.match(/[\w.]+\[\]\s*[\w.:<>"']*tangent[\w.:<>"']*\s*=/i),
    "r187 USDZExporter still writes no tangent attribute",
  ).toBeNull();
  expect(
    code
      .split("\n")
      .filter(
        (line) => /tangent/i.test(line) && /blend|morph|shape/i.test(line),
      ),
    "r187 USDZExporter keeps tangents out of blend-shape or morph context",
  ).toEqual([]);
  for (const name of ["USDAParser.js", "USDComposer.js", "USDCParser.js"]) {
    const loader = await readFile(
      new URL(
        "../../../node_modules/three/examples/jsm/loaders/usd/" + name,
        import.meta.url,
      ),
      "utf8",
    );
    expect(
      /blendshape/i.test(loader) && /tangent/i.test(loader),
      name + " keeps blend shapes and tangents disjoint",
    ).toBe(false);
  }
});
