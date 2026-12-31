import { describe, expect, it } from "vitest";
import * as F from "../src/compat/three.js";
import * as SkeletonUtils from "../src/compat/addons/utils/SkeletonUtils.js";
import * as SceneUtils from "../src/compat/addons/utils/SceneUtils.js";
import { SimplifyModifier } from "../src/compat/addons/modifiers/SimplifyModifier.js";
import { TessellateModifier } from "../src/compat/addons/modifiers/TessellateModifier.js";
import { EdgeSplitModifier } from "../src/compat/addons/modifiers/EdgeSplitModifier.js";
import { RectAreaLightHelper } from "../src/compat/addons/helpers/RectAreaLightHelper.js";

function makeRig(namePrefix = "", boneLength = 1) {
  const root = new F.Group();
  root.name = namePrefix + "root";
  const hips = new F.Bone();
  hips.name = "hips";
  const spine = new F.Bone();
  spine.name = "spine";
  spine.position.set(0, boneLength, 0);
  hips.add(spine);

  const geom = new F.BoxGeometry(0.5, 1, 0.5);
  const count = geom.getAttribute("position").count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const y = geom.getAttribute("position").getY(i);
    skinIndices[i * 4] = y > 0 ? 1 : 0;
    skinWeights[i * 4] = 1;
  }
  geom.setAttribute("skinIndex", new F.BufferAttribute(skinIndices, 4));
  geom.setAttribute("skinWeight", new F.BufferAttribute(skinWeights, 4));

  const mat = new F.MeshBasicMaterial({ color: 0xffffff });
  const mesh = new F.SkinnedMesh(geom, mat);
  mesh.name = namePrefix + "mesh";
  mesh.add(hips);
  const skeleton = new F.Skeleton([hips, spine]);
  mesh.bind(skeleton);
  root.add(mesh);
  root.updateMatrixWorld(true);
  return { root, mesh, hips, spine, skeleton };
}

describe("SkeletonUtils compat add-on", () => {
  it("clones SkinnedMesh hierarchies with rebound independent Skeletons", () => {
    const src = makeRig("src_");
    const cloned = SkeletonUtils.clone(src.root);
    const clonedMesh = cloned.getObjectByName("src_mesh");
    expect(clonedMesh).toBeInstanceOf(F.SkinnedMesh);
    expect(clonedMesh).not.toBe(src.mesh);
    expect(clonedMesh.skeleton).not.toBe(src.skeleton);
    expect(clonedMesh.skeleton.bones).toHaveLength(2);
    expect(clonedMesh.skeleton.bones[0]).not.toBe(src.hips);
    expect(clonedMesh.skeleton.bones[1]).not.toBe(src.spine);
    expect(clonedMesh.skeleton.bones[0].name).toBe("hips");
    expect(clonedMesh.skeleton.bones[1].parent).toBe(
      clonedMesh.skeleton.bones[0],
    );

    // Rotating the clone's spine does not affect the source rig
    clonedMesh.skeleton.bones[1].rotation.z = Math.PI / 4;
    expect(src.spine.rotation.z).toBeCloseTo(0, 6);

    src.mesh.geometry.dispose();
    src.mesh.material.dispose();
    src.skeleton.dispose();
    clonedMesh.skeleton.dispose();
  });

  it("retargets live poses and animation clips across rigs using native SkeletonRetarget", () => {
    const source = makeRig("a_", 1);
    const target = makeRig("b_", 2);
    source.spine.rotation.z = Math.PI / 3;
    source.hips.position.set(1, 0.5, 0);
    source.root.updateMatrixWorld(true);

    SkeletonUtils.retarget(target.mesh, source.mesh, {
      hip: "hips",
      preserveHipPosition: true,
      scale: 2,
    });
    expect(
      target.spine.quaternion.angleTo(source.spine.quaternion),
    ).toBeLessThan(1e-4);
    expect(target.hips.position.x).toBeCloseTo(2, 4);

    // Reset source and retarget an AnimationClip
    source.spine.rotation.set(0, 0, 0);
    source.hips.position.set(0, 0, 0);
    target.spine.rotation.set(0, 0, 0);
    target.hips.position.set(0, 0, 0);
    source.root.updateMatrixWorld(true);
    target.root.updateMatrixWorld(true);

    const q0 = new F.Quaternion();
    const q1 = new F.Quaternion().setFromAxisAngle(
      new F.Vector3(0, 0, 1),
      Math.PI / 2,
    );
    const clip = new F.AnimationClip("wave", 0.5, [
      new F.QuaternionKeyframeTrack(
        "spine.quaternion",
        [0, 0.5],
        [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w],
      ),
    ]);
    const retargeted = SkeletonUtils.retargetClip(
      target.mesh,
      source.mesh,
      clip,
      {
        fps: 10,
        hip: "hips",
      },
    );
    expect(retargeted).toBeInstanceOf(F.AnimationClip);
    expect(retargeted.duration).toBeCloseTo(0.5);
    const spineTrack = retargeted.tracks.find((t) =>
      t.name.includes("spine.quaternion"),
    );
    expect(spineTrack).toBeDefined();
    const endQ = new F.Quaternion().fromArray(
      spineTrack.values,
      spineTrack.values.length - 4,
    );
    expect(endQ.angleTo(q1)).toBeLessThan(1e-3);

    source.mesh.geometry.dispose();
    source.mesh.material.dispose();
    source.skeleton.dispose();
    target.mesh.geometry.dispose();
    target.mesh.material.dispose();
    target.skeleton.dispose();
  });
});

describe("SceneUtils compat add-on", () => {
  it("expands InstancedMesh, multi-material meshes, reduces world vertices, sorts instances, and yields traversals", () => {
    const box = new F.BoxGeometry(1, 1, 1);
    const mat = new F.MeshBasicMaterial({ color: 0xffffff });
    const inst = new F.InstancedMesh(box, mat, 3);
    inst.setMatrixAt(0, new F.Matrix4().makeTranslation(3, 0, 0));
    inst.setMatrixAt(1, new F.Matrix4().makeTranslation(1, 0, 0));
    inst.setMatrixAt(2, new F.Matrix4().makeTranslation(2, 0, 0));
    inst.setColorAt(0, new F.Color(0xff0000));
    inst.setColorAt(1, new F.Color(0x00ff00));
    inst.setColorAt(2, new F.Color(0x0000ff));

    // Sort instances by X ascending
    const mA = new F.Matrix4();
    const mB = new F.Matrix4();
    SceneUtils.sortInstancedMesh(inst, (a, b) => {
      inst.getMatrixAt(a, mA);
      inst.getMatrixAt(b, mB);
      return mA.elements[12] - mB.elements[12];
    });
    const out = new F.Matrix4();
    const xs = [0, 1, 2].map((i) => {
      inst.getMatrixAt(i, out);
      return out.elements[12];
    });
    expect(xs).toEqual([1, 2, 3]);
    const c0 = new F.Color();
    inst.getColorAt(0, c0);
    expect(c0.getHex()).toBe(0x00ff00);

    const group = SceneUtils.createMeshesFromInstancedMesh(inst);
    expect(group.children).toHaveLength(3);
    expect(group.children[0].position.x).toBe(1);
    expect(group.children[0].material.color.getHex()).toBe(0x00ff00);

    const m1 = new F.MeshBasicMaterial({ color: 0x111111 });
    const m2 = new F.MeshBasicMaterial({ color: 0x222222 });
    const multi = SceneUtils.createMultiMaterialObject(box, [m1, m2]);
    expect(multi.children).toHaveLength(2);
    expect(multi.children[1].material).toBe(m2);

    const singleMulti = new F.Mesh(box, [m1, m2]);
    const split = SceneUtils.createMeshesFromMultiMaterialMesh(singleMulti);
    expect(split.children).toHaveLength(2);

    const translated = new F.Mesh(box, m1);
    translated.position.set(10, 0, 0);
    translated.updateMatrixWorld(true);
    const maxX = SceneUtils.reduceVertices(
      translated,
      (acc, v) => Math.max(acc, v.x),
      -Infinity,
    );
    expect(maxX).toBeCloseTo(10.5);

    const root = new F.Group();
    root.name = "r";
    const vis = new F.Group();
    vis.name = "v";
    const hid = new F.Group();
    hid.name = "h";
    hid.visible = false;
    const leaf = new F.Group();
    leaf.name = "leaf";
    hid.add(leaf);
    root.add(vis, hid);

    expect([...SceneUtils.traverseGenerator(root)].map((o) => o.name)).toEqual([
      "r",
      "v",
      "h",
      "leaf",
    ]);
    expect(
      [...SceneUtils.traverseVisibleGenerator(root)].map((o) => o.name),
    ).toEqual(["r", "v"]);
    expect(
      [...SceneUtils.traverseAncestorsGenerator(leaf)].map((o) => o.name),
    ).toEqual(["h", "r"]);

    box.dispose();
    mat.dispose();
    m1.dispose();
    m2.dispose();
    for (const child of group.children) child.material.dispose();
  });
});

describe("Geometry modifiers and RectAreaLightHelper compat add-ons", () => {
  it("runs SimplifyModifier, TessellateModifier, and EdgeSplitModifier on native @fourjs/geometry", () => {
    const sphere = new F.SphereGeometry(1, 16, 12);
    const origTris = sphere.getIndex().count / 3;
    const simplified = new SimplifyModifier().modify(
      sphere,
      Math.floor(sphere.getAttribute("position").count * 0.4),
    );
    expect(simplified).toBeInstanceOf(F.BufferGeometry);
    const simpTris =
      (simplified.getIndex()?.count ??
        simplified.getAttribute("position").count) / 3;
    expect(simpTris).toBeLessThan(origTris);
    expect(simpTris).toBeGreaterThan(0);

    const plane = new F.PlaneGeometry(4, 4, 1, 1);
    const tessellated = new TessellateModifier(1.5, 2).modify(plane);
    expect(tessellated.getAttribute("position").count).toBeGreaterThan(
      plane.getAttribute("position").count,
    );

    const box = new F.BoxGeometry(1, 1, 1);
    const split = new EdgeSplitModifier().modify(box, Math.PI / 4, true);
    expect(split).toBeInstanceOf(F.BufferGeometry);
    expect(split.getAttribute("position").count).toBeGreaterThanOrEqual(24);

    sphere.dispose();
    simplified.dispose();
    plane.dispose();
    tessellated.dispose();
    box.dispose();
    split.dispose();
  });

  it("RectAreaLightHelper tracks light size, matrixWorld, color, and disposes owned resources", () => {
    const light = new F.RectAreaLight(0xff4400, 3, 4, 2);
    light.position.set(1, 2, 3);
    light.updateMatrixWorld(true);

    const helper = new RectAreaLightHelper(light);
    expect(helper).toBeInstanceOf(F.Line);
    expect(helper.children).toHaveLength(1);
    helper.updateMatrixWorld(true);
    expect(helper.material.color.getHex()).toBe(0xff4400);
    expect(helper.matrixWorld.elements[12]).toBeCloseTo(1);
    expect(helper.matrixWorld.elements[0]).toBeCloseTo(2); // 0.5 * width
    expect(helper.matrixWorld.elements[5]).toBeCloseTo(1); // 0.5 * height

    const customHelper = new RectAreaLightHelper(light, 0x00aaff);
    customHelper.updateMatrixWorld(true);
    expect(customHelper.material.color.getHex()).toBe(0x00aaff);

    const nativeGeom = helper.geometry.native;
    const nativeMat = helper.material.native;
    helper.dispose();
    customHelper.dispose();
    expect(nativeGeom.disposed).toBe(true);
    expect(nativeMat.disposed).toBe(true);
  });
});
