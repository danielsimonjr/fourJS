import { expect, it, vi } from "vitest";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { Bone as NativeBone } from "@fourjs/scene";
import { buildRenderList, Mesh as NativeMesh } from "@fourjs/render";
import { createGltfLoader } from "@fourjs/assets";
import { instantiateGltf } from "../src/gltf.js";
import { exportMeshSceneGlb } from "../src/export-mesh-scene.js";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

const reference = recorded(
  new URL("./r187-pose-picking.test.mjs", import.meta.url),
);
const streams = recorded(
  new URL("../../geometry/tests/r187-draw-streams.test.mjs", import.meta.url),
);

function geometry() {
  return new F.BufferGeometry()
    .setAttribute(
      "position",
      new F.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    )
    .setAttribute(
      "skinIndex",
      new F.Uint16BufferAttribute([0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    )
    .setAttribute(
      "skinWeight",
      new F.Float32BufferAttribute(
        [0.25, 0.75, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        4,
      ),
    );
}
function cleanup(mesh) {
  mesh.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.skeleton?.dispose();
}

it("matches r187 world binds, restores local poses and publishes a real RGBA32F palette", () => {
  const arm = new F.Bone();
  const finger = new F.Bone();
  arm.name = "arm";
  finger.name = "finger";
  arm.position.set(2, 2, 3);
  finger.position.y = 1;
  arm.add(finger);
  const rig = new F.Skeleton([arm, finger]);
  expect(rig.native.bones[1]).toBeInstanceOf(NativeBone);
  expect(rig.boneInverses.flatMap((m) => m.toArray())).toEqual(
    reference("inverse bind matrices"),
  );
  const other = rig.clone();
  expect(other.getBoneByName("finger")).toBe(finger);
  expect(other.getBoneByName("missing")).toBeUndefined();
  expect(other.boneMatrices).not.toBe(rig.boneMatrices);
  expect(other.boneInverses[0]).not.toBe(rig.boneInverses[0]);
  expect(rig.boneMatrices).toHaveLength(32);
  expect(rig.computeBoneTexture()).toBe(rig);
  const texture = rig.boneTexture;
  expect(texture.image.data).toBe(rig.boneMatrices);
  expect(texture.native.format).toBe("rgba32float");
  expect(texture.image.width).toBe(4);
  expect(texture.type).toBe(F.FloatType);
  const allocated = texture.version;
  texture.needsUpdate = false;
  expect(texture.version).toBe(allocated);
  expect(texture.native.source.data.buffer).toBe(rig.boneMatrices.buffer);
  for (const step of [0.3, 0.75]) {
    finger.position.y = 1 + step;
    arm.rotation.z = step;
    const version = texture.version;
    rig.update();
    expect(texture.version).toBeGreaterThan(version);
    const palette = reference("bone texture " + String(step));
    palette.forEach((n, i) => expect(rig.boneMatrices[i]).toBeCloseTo(n, 5));
  }
  rig.pose();
  const pose = reference("restored pose");
  expect(arm.position.toArray()).toEqual(pose.arm);
  expect(arm.quaternion.toArray()).toEqual(pose.rotation);
  expect(finger.position.toArray()).toEqual(pose.finger);
  rig.computeBoneTexture();
  expect(texture.native.disposed).toBe(true);
  rig.dispose();
  expect(rig.boneTexture).toBeNull();
  expect(finger.parent).toBe(arm);
});

it("round trips the r187 hierarchy, poses the native draw, computes bounds and picks a skinned triangle", () => {
  const asset = reference("skinned scene");
  const scene = new F.ObjectLoader().parse(asset.scene);
  const mesh = scene.getObjectByProperty("uuid", asset.mesh);
  const finger = scene.getObjectByProperty("uuid", asset.tip);
  expect(mesh).toBeInstanceOf(F.SkinnedMesh);
  expect(finger.isBone).toBe(true);
  expect(mesh.isSkinnedMesh).toBe(true);
  expect(mesh.skeleton.toJSON()).toEqual(asset.skeleton);
  const dictionary = Object.fromEntries(
    mesh.skeleton.bones.map((b) => [b.uuid, b]),
  );
  expect(new F.Skeleton().fromJSON(asset.skeleton, dictionary).bones).toEqual(
    mesh.skeleton.bones,
  );
  finger.position.z = 0.5;
  scene.updateMatrixWorld();
  mesh.syncResources();
  const bind = mesh.native.bindGeometry;
  const posed = mesh.native.geometry;
  const vertices = reference("posed vertices");
  expect([...bind.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  expect([...posed.positions]).toEqual(vertices.flat());
  const [draw] = buildRenderList(scene.native, []);
  expect(draw.geometry).toBe(posed);
  mesh.syncResources();
  expect(mesh.native.geometry).toBe(posed);
  for (const [i, v] of vertices.entries()) {
    const input = new F.Vector3().fromArray(bind.positions, 3 * i);
    expect(mesh.applyBoneTransform(i, input).toArray()).toEqual(v);
    expect(mesh.getVertexPosition(i, new F.Vector3()).toArray()).toEqual(v);
  }
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  expect(mesh.boundingBox.toJSON()).toEqual(reference("posed bounds"));
  for (const v of vertices)
    expect(mesh.boundingSphere.containsPoint(new F.Vector3(...v))).toBe(true);
  mesh.computeBoundingSphere();
  expect(mesh.boundingSphere.isEmpty()).toBe(false);
  const clone = mesh.clone();
  expect(clone.boundingBox).not.toBe(mesh.boundingBox);
  expect(clone.boundingSphere).not.toBe(mesh.boundingSphere);
  expect(clone.skeleton).toBe(mesh.skeleton);
  const ray = new F.Raycaster(
    new F.Vector3(0.25, 0.25, 2),
    new F.Vector3(0, 0, -1),
  );
  const hits = ray.intersectObject(clone);
  expect(hits[0].object).toBe(clone);
  expect(hits[0].distance).toBeCloseTo(reference("posed hit distance"), 5);
  scene.add(clone);
  const data = scene.toJSON();
  expect(data.skeletons).toHaveLength(1);
  const [restored, , copied] = new F.ObjectLoader().parse(data).children;
  expect(restored.skeleton).toBe(copied.skeleton);
  expect([...restored.native.geometry.positions]).toEqual(vertices.flat());
  restored.pose();
  expect([...restored.native.geometry.positions]).toEqual([...bind.positions]);
  copied.dispose();
  cleanup(restored);
  clone.dispose();
  expect(mesh.geometry.native.disposed).toBe(false);
  cleanup(mesh);
});

it("keeps one rig and independent mesh bind frames for attached and detached draws", () => {
  const mesh = new F.SkinnedMesh(geometry(), new F.MeshStandardMaterial());
  mesh.position.set(3, 2, 0);
  const root = new F.Bone(),
    tip = new F.Bone();
  mesh.add(root);
  root.add(tip);
  tip.position.y = 1;
  const rig = new F.Skeleton([root, tip]);
  mesh.bind(rig);
  const other = mesh.clone(false);
  other.bindMode = F.DetachedBindMode;
  other.position.set(-2, -3, 0);
  const scene = new F.Scene().add(mesh, other);
  mesh.position.x += 4;
  tip.position.z = 2;
  scene.updateMatrixWorld();
  other.syncResources();
  mesh.syncResources();
  expect(other.bindMatrixInverse.elements[12]).toBe(-3);
  expect(mesh.bindMatrixInverse.elements[12]).toBe(-7);
  const draws = buildRenderList(scene.native, []);
  expect(draws).toHaveLength(2);
  expect([...draws[0].geometry.positions.slice(0, 3)]).toEqual([0, 0, 1.5]);
  expect([...draws[1].geometry.positions.slice(0, 3)]).toEqual([4, 0, 1.5]);
  expect(other.applyBoneTransform(0, new F.Vector3(1, 2, 3)).toArray()).toEqual(
    [5, 2, 4.5],
  );
  const [restored, detached] = new F.ObjectLoader().parse(
    scene.toJSON(),
  ).children;
  expect(detached.bindMode).toBe("detached");
  detached.dispose();
  cleanup(restored);
  other.dispose();
  cleanup(mesh);
});

it("extracts only the requested fields from interleaved uint16 joint and weight data", () => {
  const g = geometry();
  const data = new F.InterleavedBuffer(
    new Uint16Array([
      1, 0, 0, 0, 1, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0,
    ]),
    8,
  );
  const joints = new F.InterleavedBufferAttribute(data, 4, 0);
  const weights = new F.InterleavedBufferAttribute(data, 4, 4, true);
  g.setAttribute("skinIndex", joints).setAttribute("skinWeight", weights);
  const mesh = new F.SkinnedMesh(g);
  mesh.normalizeSkinWeights();
  expect([...g.native.joints]).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0]);
  expect(g.native.weights[1]).toBeCloseTo(2 / 3);
  expect(weights.getX(1)).toBe(1);
  joints.setX(0, 0);
  data.needsUpdate = true;
  expect(g.native.joints[0]).toBe(0);
  const copy = new F.BufferGeometryLoader().parse(g.toJSON());
  expect(copy.native.joints).toEqual(g.native.joints);
  expect(copy.native.weights).toEqual(g.native.weights);
  copy.dispose();
  cleanup(mesh);
});

it("keeps typed weights and edited joint indices live across conversions and explicit normalization", () => {
  const g = geometry();
  const mesh = new F.SkinnedMesh(g);
  g.attributes.skinWeight.array.set([1, 2, 0, 3, 0, 0, 0, 0, -1, 3, -1, 0]);
  mesh.normalizeSkinWeights();
  expect(g.native.weights).toEqual(streams("normalized weights"));
  const slot = new F.Float32BufferAttribute(
    [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0],
    4,
  );
  const weight = new F.Uint8BufferAttribute(
    [1, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0],
    4,
    true,
  );
  g.setAttribute("skinIndex", slot).setAttribute("skinWeight", weight);
  mesh.normalizeSkinWeights();
  expect([...weight.array.slice(0, 8)]).toEqual([85, 170, 0, 0, 255, 0, 0, 0]);
  expect(g.native.weights[1]).toBeCloseTo(2 / 3);
  slot.setX(0, 1);
  expect(g.native.joints[0]).toBe(1);
  const restored = new F.BufferGeometryLoader().parse(g.toJSON());
  expect(restored.attributes.skinIndex.array).toBeInstanceOf(Float32Array);
  expect(restored.attributes.skinWeight.array).toBeInstanceOf(Uint8Array);
  expect(restored.native.joints).toEqual(g.native.joints);
  expect(restored.native.weights).toEqual(g.native.weights);
  slot.setX(0, 65536);
  expect(() => g.native).toThrow(/uint16/);
  restored.dispose();
  cleanup(mesh);
});

it("keeps split wireframe corners attached through weight edits and raycasts", () => {
  const g = geometry();
  const mesh = new F.SkinnedMesh(
    g,
    new F.MeshBasicMaterial({ wireframe: true }),
  );
  const tip = new F.Bone();
  mesh.bind(new F.Skeleton([new F.Bone(), tip]));
  tip.position.z = 2;
  const posed = mesh.native.geometry;
  expect(posed.mode).toBe("lines");
  expect([...posed.indices]).toEqual([0, 1, 1, 2, 2, 0]);
  expect(posed.positions[2]).toBe(1.5);
  const hits = new F.Raycaster(
    new F.Vector3(0.25, 0.25, 3),
    new F.Vector3(0, 0, -1),
  ).intersectObject(mesh);
  expect(hits).toHaveLength(1);
  expect(mesh.native.geometry.mode).toBe("lines");
  g.setIndex([1, 2, 0]);
  g.attributes.skinWeight.setXYZW(0, 1, 0, 0, 0);
  mesh.syncResources();
  expect([...mesh.native.geometry.indices]).toEqual([1, 2, 2, 0, 0, 1]);
  expect(mesh.native.geometry.positions[2]).toBe(0);
  cleanup(mesh);
});

it("refuses malformed rig data and maintains a usable empty skeleton during authoring", () => {
  const mesh = new F.SkinnedMesh();
  mesh.syncResources();
  const empty = new F.Skeleton();
  empty.pose();
  empty.update();
  empty.calculateInverses();
  expect(() => mesh.bind(empty)).toThrow(/bone/);
  expect(() => mesh.normalizeSkinWeights()).toThrow();
  const a = new F.Bone(),
    b = new F.Bone();
  const rig = new F.Skeleton([a, b]);
  expect(() => new F.Skeleton([a, a])).toThrow();
  expect(() => new F.Skeleton([a, b], [new F.Matrix4()])).toThrow();
  expect(
    () => new F.Skeleton([a], [new F.Matrix4().makeScale(0, 1, 1)]),
  ).toThrow();
  expect(
    () => new F.Skeleton([a], [new F.Matrix4().makeScale(1e80, 1, 1)]),
  ).toThrow();
  expect(() => new F.Skeleton(new Array(65537))).toThrow();
  rig.bones.push(new F.Bone());
  expect(() => rig.update()).toThrow(/Reinitialize/);
  rig.bones.pop();
  rig.bones.reverse();
  expect(() => rig.update()).toThrow(/Reinitialize/);
  rig.bones.reverse();
  expect(() => empty.fromJSON(rig.toJSON(), {})).toThrow(/Bone/);
  expect(
    () => new F.Skeleton([a], [new F.Matrix4().makeScale(1e-80, 1, 1)]),
  ).toThrow();
  expect(
    () => new F.Skeleton([a], [new F.Matrix4().makeTranslation(0, 1e80, 0)]),
  ).toThrow();
  const points = new F.SkinnedMesh(
    new F.BufferGeometry(
      new NativeGeometry({ positions: new Float32Array(3), mode: "points" }),
    ),
  );
  expect(() => points.bind(rig)).toThrow(/triangle/);
  cleanup(points);
  const g = geometry();
  mesh.geometry.dispose();
  mesh.geometry = g;
  expect(() => mesh.bind(new F.Skeleton([a]))).toThrow(/joint/);
  mesh.bind(rig);
  expect(() => mesh.applyBoneTransform(3, new F.Vector3())).toThrow(/bounds/);
  mesh.bindMode = "wrong";
  expect(() => mesh.syncResources()).toThrow(/mode/);
  g.setAttribute("skinWeight", new F.Uint8BufferAttribute(12, 4));
  expect(() => mesh.normalizeSkinWeights()).toThrow(/normalized/);
  g.setAttribute("skinIndex", new F.Uint16BufferAttribute(12, 4, true));
  expect(() => g.native).toThrow(/normalized/);
  cleanup(mesh);
  const onLoad = vi.fn();
  for (const change of [
    (d) => (d.object.children[0].bindMode = "unknown"),
    (d) => (d.skeletons[0].bones[0] = "missing"),
    (d) => (d.skeletons[0].boneInverses = []),
    (d) => d.skeletons.push(d.skeletons[0]),
  ]) {
    const d = structuredClone(reference("skinned scene").scene);
    change(d);
    expect(() => new F.ObjectLoader().parse(d, onLoad)).toThrow();
  }
  expect(onLoad).not.toHaveBeenCalled();
});

it("keeps high joint-influenced corner numbers in indexed wireframe geometry", () => {
  const count = 65537;
  const g = new F.BufferGeometry()
    .setAttribute("position", new F.Float32BufferAttribute(3 * count, 3))
    .setAttribute("skinIndex", new F.Uint16BufferAttribute(4 * count, 4))
    .setAttribute("skinWeight", new F.Float32BufferAttribute(4 * count, 4))
    .setIndex([0, 1, count - 1]);
  const mesh = new F.SkinnedMesh(
    g,
    new F.MeshBasicMaterial({ wireframe: true }),
  );
  mesh.bind(new F.Skeleton([new F.Bone()]));
  expect(mesh.native.bindGeometry.indices).toEqual(
    new Uint32Array([0, 1, 1, 65536, 65536, 0]),
  );
  cleanup(mesh);
});

it("resolves skinned, instanced and ordinary meshes and shared material IDs in one scene", () => {
  const skin = new F.SkinnedMesh(geometry());
  const tip = new F.Bone(),
    root = new F.Bone();
  skin.add(root);
  root.add(tip);
  skin.bind(new F.Skeleton([root, tip]));
  tip.position.z = 2;
  const plain = new F.Mesh(new F.BoxGeometry(), skin.material);
  const batch = new F.InstancedMesh(plain.geometry, skin.material, 2);
  batch.setMatrixAt(1, new F.Matrix4().makeTranslation(2, 0, 0));
  const scene = new F.Scene().add(batch, skin, plain);
  scene.updateMatrixWorld();
  const [instances, posed, rigid] = new F.ObjectLoader().parse(
    scene.toJSON(),
  ).children;
  expect(instances.isInstancedMesh).toBe(true);
  expect(instances.count).toBe(2);
  expect(instances.material).toBe(posed.material);
  expect(instances.geometry).toBe(rigid.geometry);
  expect(posed.native.geometry.positions[2]).toBe(1.5);
  expect(rigid.type).toBe("Mesh");
  for (const mesh of [batch, instances]) mesh.dispose();
  for (const mesh of [rigid, plain]) {
    mesh.geometry.dispose();
    mesh.dispose();
  }
  cleanup(posed);
  cleanup(skin);
});

it("bakes attached bind frames once for glTF, preserving posed vertices on a native re-export", async () => {
  const skin = new F.SkinnedMesh(geometry());
  const tip = new F.Bone(),
    root = new F.Bone();
  skin.name = "primary";
  skin.position.set(3, 4, 0);
  skin.scale.set(2, 3, 1);
  root.position.set(2, 1, 0);
  tip.position.y = 1;
  skin.add(root);
  root.add(tip);
  skin.bind(new F.Skeleton([root, tip]));
  const other = skin.clone(false);
  other.name = "secondary";
  other.bind(skin.skeleton, new F.Matrix4().makeTranslation(-2, 0, 0));
  tip.position.z = 2;
  const scene = new F.Scene().add(skin, other);
  const exporter = new GLTFExporter();
  const original = skin.skeleton.native.inverseBindMatrices.slice();
  let bytes = await exporter.parseAsync(scene, { binary: true });
  expect(skin.skeleton.native.inverseBindMatrices).toEqual(original);
  for (let pass = 0; pass < 2; pass++) {
    const asset = await createGltfLoader().load(new Response(bytes), "rig.glb");
    const imported = instantiateGltf(asset);
    for (const mesh of [skin, other]) {
      const actual = imported.nodes.find((n) => n.name === mesh.name);
      actual.skinningMode = "cpu";
      const positions = actual.geometry.positions;
      mesh.native.geometry.positions.forEach((v, i) =>
        expect(positions[i]).toBeCloseTo(v, 5),
      );
    }
    if (pass === 0) bytes = exportMeshSceneGlb(imported.scene);
    for (const node of imported.nodes) {
      if (node instanceof NativeMesh) {
        node.bindGeometry.dispose();
        node.dispose();
      }
    }
    for (const material of imported.materials) material.dispose();
  }
  other.bindMode = F.DetachedBindMode;
  await expect(exporter.parseAsync(scene)).rejects.toThrow(
    /Rebind the detached mesh/,
  );
  other.dispose();
  cleanup(skin);
});

it("preserves authored skin streams on a parametric surface in Object JSON", () => {
  const box = new F.BoxGeometry();
  const count = box.attributes.position.count;
  box.setAttribute("skinIndex", new F.Uint16BufferAttribute(4 * count, 4));
  box.setAttribute("skinWeight", new F.Float32BufferAttribute(4 * count, 4));
  const mesh = new F.SkinnedMesh(box);
  mesh.normalizeSkinWeights();
  const bone = new F.Bone();
  mesh.add(bone);
  mesh.bind(new F.Skeleton([bone]));
  bone.position.z = 2;
  mesh.updateMatrixWorld();
  const json = mesh.toJSON();
  expect(box.type).toBe("BoxGeometry");
  expect(json.geometries[0]).toMatchObject({
    type: "BufferGeometry",
    uuid: box.uuid,
  });
  const restored = new F.ObjectLoader().parse(json);
  expect(restored.native.geometry.positions).toEqual(
    mesh.native.geometry.positions,
  );
  expect(restored.geometry.groups).toEqual(box.groups);
  cleanup(mesh);
  cleanup(restored);
});
