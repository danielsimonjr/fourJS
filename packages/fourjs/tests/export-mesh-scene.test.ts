import {
  AnimationClip,
  AnimationTrack,
  vector3Adapter,
  numberAdapter,
} from "@fourjs/animation";
import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Bone, Group, MorphWeights, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";
import { exportMeshSceneGlb } from "../src/export-mesh-scene.js";

it("exports per-node morph weights and excludes skinned bind poses", () => {
  const root = new Group();
  const positions = new Float32Array(9);
  const geometry = new BufferGeometry({ positions, positions1: positions });
  const mesh = new Mesh(geometry, new StandardMaterial());
  mesh.name = "morph";
  mesh.addComponent(new MorphWeights([0.75]));
  root.add(mesh);
  const bytes = exportMeshSceneGlb(root);
  const json = new TextDecoder().decode(
    new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
  );
  expect(JSON.parse(json)).toMatchObject({
    nodes: [{ children: [1] }, { name: "morph", weights: [0.75] }],
  });
  mesh.skeleton = new Skeleton(
    [new Bone()],
    new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  );
  expect(() => exportMeshSceneGlb(root)).toThrow(/skeleton/);
});

it("captures shared standard factors and rejects unsupported image and blending state", () => {
  const g = new BufferGeometry({ positions: new Float32Array(9) });
  const m = new StandardMaterial({ emissive: [0, 3, 0], ior: 1.8 });
  const group = new Group();
  group.add(new Mesh(g, m), new Mesh(g, m));
  const bytes = exportMeshSceneGlb(group, { materials: true });
  const data = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(data).toMatchObject({
    materials: [
      {
        emissiveFactor: [0, 1, 0],
        extensions: {
          KHR_materials_ior: { ior: 1.8 },
          KHR_materials_emissive_strength: { emissiveStrength: 3 },
        },
      },
    ],
  });
  m.transparent = true;
  m.blendMode = "additive";
  expect(() => exportMeshSceneGlb(group, { materials: true })).toThrow(
    /blending/,
  );
});

it("exports Hermite derivatives and rejects tracks whose glTF representation would change playback", () => {
  const root = new Group();
  const v = new Vector3(1, 2, 3);
  const options = {
    path: "transform.position",
    adapter: vector3Adapter,
    times: [0, 1],
    values: [new Vector3(), v],
  };
  const hermite = new AnimationTrack({
    ...options,
    interpolation: "hermite",
    inTangents: [v, v],
    outTangents: [v, v],
  });
  const clip = new AnimationClip({ name: "move", tracks: [hermite] });
  const encode = () => exportMeshSceneGlb(root, { animations: [{ clip }] });
  const bytes = encode();
  const json = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(json.animations[0].samplers[0].interpolation).toBe("CUBICSPLINE");
  expect(json.nodes[0].matrix).toBeUndefined();
  root.transform.pivot.x = 1;
  expect(encode).toThrow(/pivot/);
  root.transform.pivot.x = 0;
  for (const track of [
    new AnimationTrack({ ...options, interpolation: "cubic" }),
    new AnimationTrack({ ...options, path: "opacity" }),
    new AnimationTrack({ ...options, path: "nodes.2.transform.scale" }),
    new AnimationTrack({
      path: "transform.rotation",
      adapter: numberAdapter,
      times: [0, 1],
      values: [1, 1],
    }),
  ]) {
    expect(() =>
      exportMeshSceneGlb(root, {
        animations: [
          { clip: new AnimationClip({ name: "bad", tracks: [track] }) },
        ],
      }),
    ).toThrow();
  }
  clip.duration = 2;
  expect(encode).toThrow(/duration/);
});
