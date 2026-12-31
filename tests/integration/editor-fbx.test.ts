import { expect, it } from "vitest";
import { liveGeometryCount } from "fourJS/geometry";
import { liveMaterialCount } from "fourJS/materials";
import { importModels, exportModel } from "../../examples/editor/formats.js";
import { load, save } from "../../examples/editor/project.js";
import { readFileSync } from "node:fs";
import {
  initialSettings,
  type ClipRange,
  type Item,
} from "../../examples/editor/types.js";
import { pose, rotationQuaternion } from "../../examples/editor/motion.js";
import {
  bindSkins,
  buildImportedMesh,
} from "../../examples/editor/imported-mesh.js";
import { Group, Bone, resolveWorldTransform } from "fourJS/scene";
import { Vector3 } from "fourJS/math";
import { Mesh } from "fourJS/render";

// Rebuild the viewport hierarchy and its skin references from the project IDs.
function graph(items: Item[]) {
  const root = new Group(),
    nodes = new Map<string, Group>();
  for (const item of items) {
    const node = item.mesh
      ? buildImportedMesh(item)
      : item.bone
        ? new Bone()
        : new Group();
    node.name = item.name;
    node.metadata.editorId = item.id;
    nodes.set(item.id, node);
    (item.parentId ? nodes.get(item.parentId)! : root).add(node);
  }
  function seek(time?: number) {
    for (const item of items) {
      const node = nodes.get(item.id)!;
      const p = time === undefined ? item : pose(item, time);
      node.position.set(...p.position);
      node.rotation.copy(rotationQuaternion(p.rotation));
      node.scale.set(...p.scale);
    }
  }
  seek();
  bindSkins(items, (id) => nodes.get(id));
  return {
    root,
    nodes,
    seek,
    dispose() {
      root.traverse((node) => {
        if (node instanceof Mesh) {
          node.bindGeometry.dispose();
          node.material.dispose();
          node.dispose();
        }
      });
    },
  };
}
const fixture = new URL(
  "../../packages/assets/tests/fixtures/fbx/",
  import.meta.url,
);
function binary(name: string) {
  return new File([new Uint8Array(readFileSync(new URL(name, fixture)))], name);
}

function reopen(items: Item[], clips: ClipRange[]) {
  const settings = {
    ...initialSettings,
    clips,
    activeClip: clips[0].name,
    duration: Math.max(...clips.map((c) => c.end)),
  };
  const project = load(save({ name: "Takes", items, settings }));
  expect(project.settings?.clips).toEqual(clips);
  return project.items;
}

// Probe the saved project and then the source and reversed takes in one GLB.
async function checkTake(
  name: string,
  expected: ClipRange,
  keyed: number,
  check: (mesh: Mesh, seek: (time: number) => void) => void,
) {
  const clips: ClipRange[] = [];
  const items = await importModels([binary(name)], clips);
  expect(clips).toEqual([expected]);
  expect(items.filter((i) => i.keyframes)).toHaveLength(keyed);
  clips.push({
    ...expected,
    name: "Reversed",
    layers: [
      { source: expected.name, from: 1, to: 0, startWeight: 1, endWeight: 1 },
    ],
  });
  const restored = reopen(items, clips);
  function verify(doc: Item[], ranges: ClipRange[], bake: boolean) {
    const scene = graph(doc);
    try {
      const target = doc.find((i) => i.mesh)!;
      const mesh = scene.nodes.get(target.id)!.children[0];
      if (!(mesh instanceof Mesh)) throw Error("Expected a mesh.");
      for (const range of ranges)
        check(mesh, (t) =>
          scene.seek(
            range.name === "Reversed" ? range.end - t : range.start + t,
          ),
        );
      if (bake) {
        scene.seek();
        return exportModel(scene.root, "glb-baked", doc, undefined, clips);
      }
    } finally {
      scene.dispose();
    }
  }
  const file = verify(restored, [expected], true)!;
  const ranges: ClipRange[] = [];
  const animated = await importModels([new File([file], "takes.glb")], ranges);
  expect(ranges.map((c) => c.name)).toEqual([expected.name, "Reversed"]);
  verify(animated, ranges, false);
}

it("preserves the r187 FBX rotation matrices after project save and a reversed GLB bake", async () => {
  const rows = JSON.parse(
    readFileSync(new URL("animated-world.json", fixture), "utf8"),
  ) as { time: number; world: number[] }[];
  await checkTake(
    "RotationTest.fbx",
    { name: "Cube|CubeAction", start: 0, end: 100 / 24 },
    1,
    (mesh, seek) => {
      for (const { time, world } of rows) {
        seek(time);
        const actual = resolveWorldTransform(mesh).elements;
        world.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 4));
      }
    },
  );
});

it("rebinds animated FBX bones and preserves skinned r187 world positions after baking", async () => {
  await checkTake(
    "animation_with_skeleton.fbx",
    { name: "Armature|ArmatureAction", start: 0, end: 20 / 24 },
    15,
    (mesh, seek) => {
      expect(mesh.skeleton?.bones).toHaveLength(14);
      const p = new Vector3(),
        rest = new Vector3(-16.669551849365234, 0, -0.9166667461395264);
      const vertices = mesh.bindGeometry.positions;
      let index = 0;
      while (
        index < vertices.length &&
        !p.fromArray(vertices, index).equalsApprox(rest, 1e-5)
      )
        index += 3;
      expect(index).toBeLessThan(vertices.length);
      // Captured r187 FBXLoader world-space samples from packages/fourjs/tests/fbx-animation.test.ts.
      for (const [t, x, y, z] of [
        [0, -2104.557446, -91.66688, 0.001516],
        [0.208333328, -2097.118793, -122.538726, 0.001511],
        [0.416666657, -2073.017944, -162.406059, 0.001514],
        [0.624999985, -2068.790321, -166.935926, 0.00153],
      ]) {
        seek(t);
        p.fromArray(mesh.geometry.positions, index).applyMatrix4(
          resolveWorldTransform(mesh),
        );
        expect(p.equalsApprox(new Vector3(x, y, z), 0.0002)).toBe(true);
      }
    },
  );
});

function shapes(count = 3) {
  const ids = Array.from({ length: count }, (_, i) => 10 + i);
  return `FBXHeaderExtension:{FBXVersion:7400}
Objects:{
Model:1,"Model::Face","Mesh"{}
Geometry:2,"Geometry::Base","Mesh"{
Vertices:*9{a:0,0,0,1,0,0,0,1,0}
PolygonVertexIndex:*3{a:0,1,-3}
}
Deformer:3,"Deformer::Expressions","BlendShape"{}
Deformer:4,"SubDeformer::Smile","BlendShapeChannel"{
DeformPercent:25
FullWeights:*${count}{a:${ids.map((id) => 50 * (id - 9)).join(",")}}
}
${ids
  .map(
    (id) => `Geometry:${id},"Geometry::${id}","Shape"{
Indexes:*1{a:1}
Vertices:*3{a:0,${id - 9},0}
}`,
  )
  .join("\n")}
AnimationCurve:20,"AnimCurve::Smile","" {
KeyTime:*3{a:0,138558474000,277116948000}
KeyValueFloat:*3{a:0,150,0}
}
AnimationCurveNode:21,"AnimCurveNode::Smile","" {}
AnimationLayer:22,"AnimLayer::Face","" {}
AnimationStack:23,"AnimStack::Take","" {}
AnimationCurve:24,"AnimCurve::X","" {
KeyTime:*2{a:0,46186158000}
KeyValueFloat:*2{a:0,10}
}
AnimationCurveNode:25,"AnimCurveNode::T","" {}
AnimationLayer:26,"AnimLayer::Move","" {}
AnimationStack:27,"AnimStack::Take","" {}
}
Connections:{
C:"OO",2,1
${ids.map((id) => `C:"OO",${id},4`).join("\n")}
C:"OO",4,3
C:"OO",3,2
C:"OP",20,21,"d|DeformPercent"
C:"OP",21,4,"DeformPercent"
C:"OO",21,22
C:"OO",22,23
C:"OP",24,25,"d|X"
C:"OP",25,1,"Lcl Translation"
C:"OO",25,26
C:"OO",26,27
}`;
}

it("adds ascending and descending progressive keys and restores bind weights between stacks", async () => {
  const clips: ClipRange[] = [];
  const items = reopen(
    await importModels([new File([shapes()], "face.fbx")], clips),
    clips,
  );
  expect(clips).toEqual([
    { name: "Take", start: 0, end: 6 },
    { name: "Take (2)", start: 6.001, end: 7.001 },
  ]);
  const draw = items.find((i) => i.mesh)!;
  const parent = items.find((i) => i.id === draw.parentId)!;
  expect(draw.keyframes!.map((k) => k.time)).toEqual([
    0, 1, 2, 3, 4, 5, 6, 6.001, 7.001,
  ]);
  expect(pose(parent, 6.501).position[0]).toBeCloseTo(5);
  function check(mesh: Item) {
    expect(pose(mesh, 1.5).sampledWeights).toEqual([0.5, 0.5, 0]);
    expect(pose(mesh, 3.25).sampledWeights).toEqual([0, 0.25, 0.75]);
    expect(pose(mesh, 6.5).sampledWeights).toEqual([0.5, 0, 0]);
  }
  check(draw);
  const scene = graph(items);
  try {
    const file = exportModel(scene.root, "gltf", items, undefined, clips);
    const exported = await importModels([new File([file], "face.gltf")]);
    check(exported.find((i) => i.mesh)!);
  } finally {
    scene.dispose();
  }
});

it("keeps animated nulls and applies a shared channel to each geometry instance", async () => {
  const body = shapes()
    .replace(
      "Model:1,",
      'Model:7,"Model::Other","Mesh"{}\nModel:8,"Model::Target","Null"{}\nModel:1,',
    )
    .replace('C:"OO",2,1', 'C:"OO",2,1\nC:"OO",2,7')
    .replace('25,1,"Lcl Translation"', '25,8,"Lcl Translation"');
  const clips: ClipRange[] = [];
  const items = await importModels([new File([body], "shared.fbx")], clips);
  const draws = items.filter((item) => item.mesh);
  expect(draws).toHaveLength(2);
  for (const draw of draws)
    expect(pose(draw, 2.5).sampledWeights).toEqual([0, 0.5, 0.5]);
  const target = items.find((item) => item.name === "Target")!;
  expect(target.kind).toBe("Group");
  expect(pose(target, 6.501).position[0]).toBeCloseTo(5);
});

it("keeps percentage animation when geometry has no explicit model node", async () => {
  const source = shapes()
    .replace('Model:1,"Model::Face","Mesh"{}', "")
    .replace('C:"OO",2,1', "");
  const clips: ClipRange[] = [];
  const items = await importModels([new File([source], "bare.fbx")], clips);
  expect(clips).toEqual([{ name: "Take", start: 0, end: 6 }]);
  expect(
    pose(
      items.find((item) => item.mesh)!,
      1,
    ).sampledWeights,
  ).toEqual([1, 0, 0]);
});

it("counts progressive crossings toward the per-item timeline limit", async () => {
  const keys = Array.from({ length: 670 }, (_, i) => i);
  const source = shapes()
    .replace(
      "KeyTime:*3{a:0,138558474000,277116948000}",
      `KeyTime:*670{a:${keys.map((i) => i * 46186158000).join(",")}}`,
    )
    .replace(
      "KeyValueFloat:*3{a:0,150,0}",
      `KeyValueFloat:*670{a:${keys.map((i) => (i % 2 ? 150 : 0)).join(",")}}`,
    );
  await expect(importModels([new File([source], "dense.fbx")])).rejects.toThrow(
    /2,000 keys/,
  );
});

it("leaves static CPU poses available and rejects uneditable animated shapes atomically", async () => {
  const clips = [{ name: "Existing", start: 0, end: 1 }];
  const resources = () => [liveGeometryCount(), liveMaterialCount()];
  const baseline = resources();
  const staticShape = shapes(5).replace('C:"OO",21,22', "");
  const posed = await importModels([new File([staticShape], "rest.fbx")]);
  const staticMesh = posed.find((i) => i.mesh)!.mesh!;
  expect(staticMesh.morphs).toBeUndefined();
  expect(staticMesh.positions[4]).toBe(0.5);
  await expect(
    importModels(
      [binary("RotationTest.fbx"), new File([shapes(5)], "many.fbx")],
      clips,
    ),
  ).rejects.toThrow(/at most four targets/);
  await expect(
    importModels(
      [new File([shapes().replace("0,150,0", "0,1500,0")], "overflow.fbx")],
      clips,
    ),
  ).rejects.toThrow(/morph weights/);
  expect(clips).toEqual([{ name: "Existing", start: 0, end: 1 }]);
  expect(resources()).toEqual(baseline);
});
