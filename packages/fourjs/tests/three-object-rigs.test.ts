import { expect, it } from "vitest";
import { Mesh, buildRenderList } from "@fourjs/render";
import {
  Bone,
  Group,
  resolveWorldTransform,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { UnlitMaterial, StandardMaterial } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import { parseThreeObject, writeThreeObject } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";
import { numberIds } from "./numbered-ids.mjs";

const reference = recorded(import.meta.url);
/** An r187 scene with an attached mesh, a detached mesh and the two bones they share */
function skinned() {
  const wire = reference("skinned scene");
  const [a, b, root] = wire.object.children;
  return { wire, a, b, tip: root.children[0], skeleton: wire.skeletons[0] };
}
type Point = [number, number, number];
it("resolves later joint UUIDs and matches r187 bone transforms for shared attached and detached skin binds", () => {
  const p = skinned(),
    asset = parseThreeObject(p.wire);
  const nativeA = asset.nodes.get(p.a.uuid) as Mesh,
    nativeB = asset.nodes.get(p.b.uuid) as Mesh;
  const tip = asset.nodes.get(p.tip.uuid) as Bone;
  expect(tip).toBeInstanceOf(Bone);
  expect(nativeA.skeleton).toBe(asset.skeletons.get(p.skeleton.uuid));
  expect(nativeB.skeleton).toBe(nativeA.skeleton);
  const moved = [nativeA, nativeB];
  const { bones, boneInverses } = reference("reloaded skeleton");
  expect(nativeA.skeleton!.bones.map((bone) => bone.id)).toEqual(bones);
  expect(nativeA.skeleton!.inverseBindMatrices).toEqual(boneInverses);
  for (const t of [0, 0.5, 1]) {
    tip.rotation.setFromAxisAngle(new Vector3(0, 0, 1), t);
    moved.forEach((n, i) => n.position.set(0.2 + i + t, 0.1, -0.3));
    resolveWorldTransforms(asset.root);
    // World matrix of the tip and world positions of each mesh's vertices
    const expected = reference(`tip angle ${t}`);
    expected.tip.forEach((v: number, i: number) =>
      expect(tip.transform.worldMatrix.elements[i]).toBeCloseTo(v, 5),
    );
    const items = buildRenderList(asset.root, []);
    expect(items.length).toBe(2);
    for (let i = 0; i < 2; i++)
      for (let v = 0; v < 3; v++) {
        const actual = new Vector3()
          .fromArray(
            moved[i].updateCpuGeometry(undefined, undefined, true).positions,
            3 * v,
          )
          .applyMatrix4(resolveWorldTransform(moved[i]));
        [actual.x, actual.y, actual.z].forEach((x, j) =>
          expect(x).toBeCloseTo(expected.vertices[i][v][j], 5),
        );
      }
  }
  asset.dispose();
  expect(nativeA.bindGeometry.disposed).toBe(true);
});
it("restores active instance count, exact transforms and linear material tints with shared geometry", () => {
  // An InstancedMesh with two materials, and for each active instance the world
  // position of `point` and both tinted material colors
  const { wire, instances } = reference("instances");
  const asset = parseThreeObject(wire),
    group = asset.nodes.get(wire.object.children[0].uuid) as Group,
    meshes = group.children as readonly Mesh<
      readonly (StandardMaterial | UnlitMaterial)[]
    >[];
  expect(meshes).toHaveLength(3);
  expect(meshes[0].material[0]).toBe(
    asset.materials.get(wire.materials[0].uuid)?.material,
  );
  expect(meshes[1].material[0]).toBe(meshes[2].material[0]);
  expect(meshes[0].geometry).toBe(meshes[2].geometry);
  const point = new Vector3(0.2, 0.1, -0.4);
  for (let i = 0; i < 3; i++) {
    const { point: want, tints } = instances[i];
    const a = new Vector3(point.x, point.y, point.z).applyMatrix4(
      resolveWorldTransform(meshes[i]),
    );
    expect(a.x).toBeCloseTo(want[0], 5);
    expect(a.y).toBeCloseTo(want[1], 5);
    expect(a.z).toBeCloseTo(want[2], 5);
    expect(meshes[i].layers).toBe(8);
    expect(meshes[i].castShadow).toBe(true);
    for (let k = 0; k < 2; k++) {
      const mat = meshes[i].material[k],
        rgb = mat instanceof StandardMaterial ? mat.baseColor : mat.color;
      tints[k].forEach((v: number, j: number) =>
        expect(rgb[j]).toBeCloseTo(v, 5),
      );
    }
  }
  expect(buildRenderList(asset.root, [])).toHaveLength(6);
  asset.dispose();
  expect(meshes[1].material[1].disposed).toBe(true);
});

it("rejects invalid skeleton dictionaries, missing mesh bindings and invalid palettes", () => {
  const p = skinned(),
    { wire, skeleton: sk } = p;
  for (const edit of [
    { bones: [p.a.uuid, p.tip.uuid] },
    { bones: ["missing", p.tip.uuid] },
    { boneInverses: [] },
    { boneInverses: [[0], new Matrix4().toArray()] },
  ])
    expect(() =>
      parseThreeObject({ ...wire, skeletons: [{ ...sk, ...edit }] }),
    ).toThrow();
  expect(() => parseThreeObject({ ...wire, skeletons: [] })).toThrow(/Missing/);
  for (const d of [{ bindMode: "other" }, { bindMatrix: [0] }]) {
    const object = {
      ...wire.object,
      children: wire.object.children.map((n: { uuid: string }) =>
        n.uuid === p.a.uuid ? { ...n, ...d } : n,
      ),
    };
    expect(() => parseThreeObject({ ...wire, object })).toThrow();
  }
  wire.geometries[0].data.attributes.skinIndex.array[0] = 9;
  expect(() => parseThreeObject(wire)).toThrow(/joint/);
});

it("validates instance stream capacities and skips inactive matrix slots", () => {
  const wire = reference("two instances");
  for (const edit of [
    { count: -1 },
    { count: 3 },
    { instanceMatrix: { itemSize: 3, array: [] } },
    { instanceMatrix: { itemSize: 16, array: [0] } },
    { instanceColor: { itemSize: 4, array: [] } },
    { instanceColor: { itemSize: 3, array: [1] } },
    { instanceColor: { itemSize: 3, array: [] } },
  ])
    expect(() =>
      parseThreeObject({ ...wire, object: { ...wire.object, ...edit } }),
    ).toThrow(/instance/);
  expect(
    parseThreeObject({ ...wire, object: { ...wire.object, count: 0 } }).root
      .children,
  ).toHaveLength(0);
  const asset = parseThreeObject(reference("two instances, one colored"));
  expect(asset.root.children).toHaveLength(2);
  asset.dispose();
});

it("writes shared attached and detached skin bindings that upstream r187 reposes identically", () => {
  const fixture = skinned(),
    asset = parseThreeObject(fixture.wire);
  const encoded = numberIds(writeThreeObject(asset.root));
  // `vertices` holds the first vertex of both meshes at each tip angle.
  const loaded = readByThree(reference, "shared skin export", encoded);
  expect(loaded.sharedSkeleton).toBe(true);
  expect(loaded.tipIsSecondBone).toBe(true);
  expect(loaded.sharedGeometry).toBe(true);
  expect(loaded.sharedMaterial).toBe(true);
  expect(loaded.bindMode).toBe("detached");
  for (const [step, angle] of [0, 0.7].entries()) {
    // First vertex of the original r187 meshes, in mesh space
    const expected: Point[] = reference(`posed vertex ${angle}`);
    for (const [index, source] of expected.entries()) {
      const actual = new Vector3().fromArray(loaded.vertices[step][index]);
      expect(actual.distanceTo(new Vector3(...source))).toBeLessThan(1e-6);
    }
  }
  expect(() => writeThreeObject(asset.nodes.get(fixture.a.uuid)!)).toThrow(
    /outside/,
  );
  asset.dispose();
});

it("reassembles active instance matrices and linear tints with shared outer geometry and material", () => {
  // A group holding a two-instance batch and a plain mesh
  const source = reference("instance batch");
  const asset = parseThreeObject(source),
    group = asset.nodes.get(source.object.children[0].children[0].uuid)!;
  group.children[1].transform.setLocalMatrix(
    new Matrix4().makeTranslation(-3, 4, 5),
  );
  const wire = numberIds(writeThreeObject(asset.root));
  // `color` and `position` belong to the second instance.
  const instances = readByThree(reference, "instanced export", wire);
  expect(instances.isInstancedMesh).toBe(true);
  expect(instances.count).toBe(2);
  expect(instances.sharedGeometry).toBe(true);
  expect(instances.sharedMaterial).toBe(true);
  expect(instances.color).toEqual([0.25, 0.5, 1]);
  expect(instances.position).toEqual([-3, 4, 5]);
  group.children[0].visible = false;
  const hidden = numberIds(writeThreeObject(asset.root));
  const restoredGroup = readByThree(
    reference,
    "expanded instances export",
    hidden,
  );
  const expanded = restoredGroup.children[0];
  // An expanded instance batch inherits its parent order in the original renderer.
  expect(restoredGroup.renderOrder).toBe(4);
  expect(expanded.type).toBe("Object3D");
  expect(
    expanded.children.map((child: { visible: boolean }) => child.visible),
  ).toEqual([false, true]);
  asset.dispose();
});
