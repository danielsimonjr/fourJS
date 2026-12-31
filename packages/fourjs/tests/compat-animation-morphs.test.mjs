import { afterEach, expect, it } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import * as F from "../src/compat/three.js";
import { MDDLoader } from "../src/compat/addons/loaders/MDDLoader.js";
import { GLTFLoader } from "../src/compat/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { computeMorphedAttributes } from "../src/compat/addons/utils/BufferGeometryUtils.js";

const counts = () => [liveGeometryCount(), liveMaterialCount()];
const baseline = counts();
const owned = [];
function keep(item) {
  owned.push(item);
  return item;
}
afterEach(() => {
  for (const item of owned.splice(0).reverse()) item.dispose();
  expect(counts()).toEqual(baseline);
});
const attr = (a, name = "") =>
  Object.assign(new F.Float32BufferAttribute(a, 3), { name });
const triangle = (z) => [0, 0, z, 1, 0, z, 0, 1, z];
const path = ".morphTargetInfluences";
const track = (suffix, values, mode) =>
  new F.NumberKeyframeTrack(path + suffix, [0, 1], values, mode);
const clip = (...tracks) => new F.AnimationClip("lift", 1, tracks);
function shape(count = 2, relative = false, normals = false) {
  const g = keep(new F.BufferGeometry()).setAttribute(
    "position",
    attr(triangle(0)),
  );
  g.morphTargetsRelative = relative;
  g.morphAttributes.position = Array.from({ length: count }, (_, i) =>
    attr(
      relative ? [0, 0, i + 1, 0, 0, i + 1, 0, 0, i + 1] : triangle(i + 1),
      "pose_" + i,
    ),
  );
  if (normals) {
    g.setAttribute("normal", attr([0, 0, 1, 0, 0, 1, 0, 0, 1]));
    g.morphAttributes.normal = Array.from({ length: count }, () =>
      attr([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    );
  }
  return g;
}
function mesh(count, relative, normals) {
  return keep(
    new F.Mesh(
      shape(count, relative, normals),
      keep(new F.MeshStandardMaterial()),
    ),
  );
}
const at = (item, i = 0) =>
  item.getVertexPosition(i, new F.Vector3()).toArray();

it("blends packed, named, numeric and additive tracks on the same lanes and restores the exact rest weights", () => {
  const face = mesh();
  face.morphTargetInfluences = [0.25, 0.125];
  const weights = face.morphTargetInfluences;
  expect(weights).toBe(face.native.morphTargetWeights);
  expect(face.morphTargetDictionary).toEqual({ pose_0: 0, pose_1: 1 });
  const root = new F.Group().add(face);
  const mixer = new F.AnimationMixer(root);
  const sweep = clip(
    new F.NumberKeyframeTrack(face.uuid + path, [0, 1], [1, 0, 0, 1]),
  );
  const action = mixer.clipAction(sweep).play();
  mixer.update(0.5);
  expect([...weights]).toEqual([0.5, 0.5]);
  const expression = clip(track("[pose_0]", [1, 1]));
  const second = mixer.clipAction(expression, face).play();
  mixer.update(0);
  expect(weights[0]).toBe(0.75);
  second.stop();
  mixer.update(0);
  expect(weights[0]).toBe(0.5);
  const overlay = clip(
    new F.NumberKeyframeTrack(face.uuid + path + "[pose_0]", [0, 1], [1, 1]),
  );
  const third = mixer.clipAction(overlay).play();
  mixer.update(0);
  expect([...weights]).toEqual([0.75, 0.5]);
  const add = clip(
    new F.NumberKeyframeTrack(face.uuid + path + "[0]", [0, 1], [1, 1]),
  );
  add.blendMode = F.AdditiveAnimationBlendMode;
  const fourth = mixer.clipAction(add).setEffectiveWeight(0.5).play();
  mixer.update(0);
  expect([...weights]).toEqual([1.25, 0.5]);
  fourth.stop();
  third.stop();
  mixer.update(0);
  expect(at(face)).toEqual([0, 0, 1.5]);
  expect([...face.native.geometry.positions]).toEqual(triangle(1.5));
  expect(face.geometry.attributes.position.getZ(0)).toBe(0);
  action.stop();
  expect(face.morphTargetInfluences).toBe(weights);
  expect([...weights]).toEqual([0.25, 0.125]);
  action.play();
  mixer.setTime(0.25);
  expect([...weights]).toEqual([0.75, 0.25]);
  mixer.uncacheRoot(root);
  expect([...weights]).toEqual([0.25, 0.125]);
});

it("supports packed PropertyBinding and PropertyMixer operations, including atomic rejection of invalid lanes", () => {
  const face = mesh();
  const binding = new F.PropertyBinding(face, path);
  expect(() => binding.native).toThrow(/lanes/);
  binding.setValue([9, 0.25, 0.75], 1);
  const dst = new Float32Array(3);
  binding.getValue(dst, 1);
  expect([...dst]).toEqual([0, 0.25, 0.75]);
  expect(() => binding.setValue([1, 1e60])).toThrow(/finite/);
  expect(() => binding.setValue([1])).toThrow(/finite/);
  expect([...face.morphTargetInfluences]).toEqual([0.25, 0.75]);
  expect(() => new F.PropertyMixer(binding, "number", 1)).toThrow(/width/);
  const manual = new F.PropertyMixer(binding, "number", 2);
  manual.buffer.set([1, 0]);
  manual.accumulate(0, 0.5);
  manual.apply(0);
  expect([...face.morphTargetInfluences]).toEqual([0.625, 0.375]);
  manual.buffer.set([-0.25, 1]);
  manual.accumulateAdditive(0.5);
  manual.apply(1);
  expect([...face.morphTargetInfluences]).toEqual([0.125, 1.25]);
  manual.restoreOriginalState();
  expect([...face.morphTargetInfluences]).toEqual([0.25, 0.75]);
  manual.buffer[1] = Infinity;
  expect(() => manual.accumulate(0, 1)).toThrow(/finite/);
  const one = new F.PropertyBinding(face, path + "[pose_1]");
  expect(() => one.setValue([1e50])).toThrow(/finite/);
  binding.unbind();
  face.updateMorphTargets();
  binding.setValue([0.5, -0.5]);
  expect([...face.morphTargetInfluences]).toEqual([0.5, -0.5]);
});

it("plays MDD-style one-hot samples beyond four GPU slots, including absolute normals, picking and independent clones", async () => {
  const face = mesh(6, false, true);
  const times = [0, 0.2, 0.4, 0.6, 0.8, 1];
  const values = Array.from({ length: 36 }, (_, i) => +(i % 7 === 0));
  const action = clip(new F.NumberKeyframeTrack(path, times, values));
  const mixer = new F.AnimationMixer(face);
  mixer.clipAction(action).play();
  mixer.update(0.9);
  face.syncResources();
  const posed = face.native.geometry;
  expect(posed.positions[2]).toBeCloseTo(5.5);
  expect(posed.normals[1]).toBeCloseTo(1);
  expect(posed.normals[2]).toBeCloseTo(0);
  expect(at(face, 1)[2]).toBeCloseTo(5.5);
  expect(
    computeMorphedAttributes(face).morphedPositionAttribute.getZ(1),
  ).toBeCloseTo(5.5);
  const ray = new F.Raycaster(
    new F.Vector3(0.2, 0.1, 10),
    new F.Vector3(0, 0, -1),
  );
  expect(ray.intersectObject(face)[0].distance).toBeCloseTo(4.5);
  const copy = keep(face.clone());
  expect(copy.morphTargetInfluences).not.toBe(face.morphTargetInfluences);
  copy.morphTargetInfluences.fill(0);
  expect(at(copy)).toEqual([0, 0, 0]);
  mixer.stopAllAction();
  face.syncResources();
  expect(face.native.geometry).toBe(posed);
  expect(at(face)).toEqual([0, 0, 0]);
  face.geometry.morphAttributes.position[5].setZ(0, 8);
  face.geometry.morphAttributes.position[5].needsUpdate = true;
  face.morphTargetInfluences[5] = 0.5;
  expect(at(face)).toEqual([0, 0, 4]);
  expect(posed.disposed).toBe(true);
  await expect(new GLTFExporter().parseAsync(face)).rejects.toThrow(/four/);
  face.geometry = shape(1);
  expect(() => face.syncResources()).toThrow(/palette/);
  face.updateMorphTargets();
  face.syncResources();
  expect(at(face)).toEqual([0, 0, 0]);
});

it("keeps relative morphs synchronized with base-attribute changes and non-indexed copies", () => {
  const face = mesh(2, true, true);
  face.geometry.setIndex([2, 0, 1]);
  face.morphTargetInfluences = [0.25, 0.5];
  expect(at(face, 1)).toEqual([1, 0, 1.25]);
  const position = face.geometry.attributes.position;
  position.setZ(1, 3);
  position.needsUpdate = true;
  expect(at(face, 1)).toEqual([1, 0, 4.25]);
  const expanded = keep(face.geometry.toNonIndexed());
  expect(expanded.morphTargetsRelative).toBe(true);
  expect(expanded.native.positions1[8]).toBe(4);
  const copy = keep(expanded.clone());
  expect(copy.morphAttributes.position[0].array).not.toBe(
    expanded.morphAttributes.position[0].array,
  );
  expect(copy.morphAttributes.position[0].name).toBe("pose_0");
  expect(() => copy.toJSON()).toThrow(/Morph/);
  face.material.wireframe = true;
  expect(() => face.syncResources()).toThrow(/wireframe/);
});

it("binds named and indexed bones to a validated skeleton and applies skinning after morphing", () => {
  const geometry = shape(1)
    .setAttribute(
      "skinIndex",
      new F.Uint16BufferAttribute(new Uint16Array(12), 4),
    )
    .setAttribute(
      "skinWeight",
      new F.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
  const bone = new F.Bone();
  bone.name = "Hand.R";
  const rig = keep(new F.Skeleton([bone]));
  const face = keep(
    new F.SkinnedMesh(geometry, keep(new F.MeshBasicMaterial())),
  );
  face.bind(rig);
  const mixer = new F.AnimationMixer(face);
  const action = mixer
    .clipAction(
      clip(
        new F.VectorKeyframeTrack(
          ".bones[Hand.R].position",
          [0, 1],
          [0, 0, 0, 0, 4, 0],
        ),
        new F.QuaternionKeyframeTrack(
          ".bones[0].quaternion",
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
        track("", [0, 1]),
      ),
    )
    .play();
  mixer.update(0.5);
  expect(bone.position.y).toBe(2);
  expect(at(face)).toEqual([0, 2, 0.5]);
  face.syncResources();
  expect([...face.native.geometry.positions].slice(0, 3)).toEqual([0, 2, 0.5]);
  action.stop();
  expect(at(face)).toEqual([0, 0, 0]);
  const control = new F.PropertyBinding(face, ".bones[0].rotation[x]");
  control.setValue([0.5]);
  expect(bone.rotation.x).toBeCloseTo(0.5);
  for (const selector of [
    ".bones[0].material.opacity",
    ".bones[0].visible",
    ".bones[3].position",
    ".bones[__proto__].position",
    ".bones[0].quaternion[w]",
  ])
    expect(() => new F.PropertyBinding(face, selector).bind()).toThrow();
});

it.each([false, true])(
  "round-trips animated weight channels through GLTFLoader with binary=%s",
  async (binary) => {
    const face = mesh(2, true, true);
    face.morphTargetInfluences = [0.25, 0.5];
    const animation = clip(
      track(
        "",
        [1, 0, 0, 1],
        binary ? F.InterpolateDiscrete : F.InterpolateLinear,
      ),
    );
    const doc = await new GLTFExporter().parseAsync(face, {
      binary,
      animations: [animation],
    });
    if (!binary)
      doc.meshes[0].primitives.push({ ...doc.meshes[0].primitives[0] });
    const model = keep(await new GLTFLoader().parseAsync(doc));
    const parts = [];
    model.scene.traverse((node) => {
      if (node.isMesh) parts.push(node);
    });
    expect(parts.length).toBe(binary ? 1 : 2);
    expect(model.animations[0].tracks.length).toBe(parts.length);
    const mixer = new F.AnimationMixer(model.scene);
    const action = mixer.clipAction("lift").play();
    mixer.update(0.5);
    for (const draw of parts) {
      expect(draw.morphTargetDictionary.pose_1).toBe(1);
      expect([...draw.morphTargetInfluences]).toEqual(
        binary ? [1, 0] : [0.5, 0.5],
      );
      expect(at(draw, 1)).toEqual([1, 0, binary ? 1 : 1.5]);
      expect(draw.native.geometry.positions[2]).toBe(binary ? 1 : 1.5);
    }
    action.stop();
    for (const draw of parts)
      expect([...draw.morphTargetInfluences]).toEqual([0.25, 0.5]);
  },
);

it("rejects invalid channel widths, indices, unsafe selectors and unsupported group shapes before playback", () => {
  const face = mesh();
  const mixer = new F.AnimationMixer(face);
  const before = face.morphTargetInfluences;
  for (const suffix of [
    "[__proto__]",
    "[prototype]",
    "[constructor]",
    "[length]",
    "[-1]",
    "[2]",
    "[0].x",
    "[0][1]",
    "[unknown]",
  ])
    expect(() => mixer.clipAction(clip(track(suffix, [1, 0])))).toThrow();
  expect(() => mixer.clipAction(clip(track("", [0, 1])))).toThrow(/width/);
  expect(() => mixer.clipAction(clip(track("[1]", [0, 0, 1, 1])))).toThrow(
    /Unsupported/,
  );
  expect(() =>
    new F.AnimationMixer(new F.Group()).clipAction(clip(track("[0]", [0, 1]))),
  ).toThrow(/mesh/);
  const group = new F.AnimationObjectGroup(face);
  const grouped = new F.AnimationMixer(group);
  expect(() => grouped.clipAction(clip(track("", [0, 0, 1, 1])))).toThrow(
    /indexed/,
  );
  expect(() => group.subscribe_(path)).toThrow(/indexed/);
  grouped.clipAction(clip(track("[pose_1]", [0, 1]))).play();
  grouped.update(0.25);
  expect(before[1]).toBeCloseTo(0.25);
  grouped.stopAllAction();
  expect([...before]).toEqual([0, 0]);
  expect(() => {
    face.morphTargetInfluences = [1];
  }).toThrow(/influence/);
  expect(() => {
    face.morphTargetInfluences = [1, NaN];
  }).toThrow(/finite/);
  expect(() => {
    face.morphTargetInfluences = { length: 2049 };
  }).toThrow(/influence/);
  before[0] = Infinity;
  expect(() => mixer.clipAction(clip(track("[0]", [0, 1])))).toThrow(/finite/);
  face.geometry.morphAttributes = {};
  face.updateMorphTargets();
  expect(face.morphTargetInfluences).toBeUndefined();
  expect(face.geometry.native.positions1).toBeUndefined();
});

it("bounds target expansion, validates attribute shape and rejects corrupt CPU poses", () => {
  const g = shape(1);
  g.morphAttributes.normal = [attr(triangle(0))];
  expect(() => g.native).toThrow(/aligned/);
  delete g.morphAttributes.normal;
  g.morphAttributes.position = [attr([0, 1, 2])];
  expect(() => g.native).toThrow(/XYZ/);
  g.morphAttributes.position = [attr(triangle(Infinity))];
  expect(() => g.native).toThrow(/finite/);
  g.morphAttributes.position = new Array(2049);
  expect(() => g.native).toThrow(/2048/);
  const face = mesh(5);
  expect(() => at(face, 3)).toThrow(/index/);
  face.morphTargetInfluences[4] = 3e38;
  expect(() => face.syncResources()).toThrow(/Nonfinite/);
  face.morphTargetInfluences[4] = 0;
  expect(at(face)).toEqual([0, 0, 0]);
});

it("checks indexed expansion before copying and accepts stable bindings on directly assigned weights", () => {
  const face = mesh();
  face.geometry.morphAttributes.position = new Array(2049);
  expect(() => face.updateMorphTargets()).toThrow(/channels/);
  face.geometry.morphAttributes.position = Array(1024).fill(attr(triangle(1)));
  face.geometry.setIndex(new Array(6000).fill(0));
  expect(() => face.geometry.toNonIndexed()).toThrow(/64 MiB/);
  face.geometry.morphAttributes = {};
  face.morphTargetInfluences = [0.5];
  face.morphTargetInfluences = [0.1, 0.2, 0.3];
  const selector = new F.PropertyBinding(face, path + "[2]");
  selector.setValue([0.5]);
  expect(face.morphTargetInfluences[2]).toBe(0.5);
  const mixer = new F.AnimationMixer(face);
  const clipA = clip(track("[0]", [0, 1]));
  const action = mixer.clipAction(clipA).play();
  mixer.update(0.25);
  expect(face.morphTargetInfluences[0]).toBe(0.25);
  mixer.uncacheClip(clipA);
  action.play();
  mixer.setTime(0.5);
  expect(face.morphTargetInfluences[0]).toBe(0.5);
  mixer.stopAllAction();
  expect(face.morphTargetInfluences[0]).toBeCloseTo(0.1);
});

it.each([2, 6])(
  "matches direct sampling of an imported %i-frame MDD cache and restores the rest pose",
  (count) => {
    const times = [0, 0.125, 0.25, 0.5, 1, 1.5].slice(0, count);
    const data = new DataView(new ArrayBuffer(8 + 40 * count));
    data.setInt32(0, count);
    data.setInt32(4, 3);
    times.forEach((time, i) => {
      data.setFloat32(8 + 4 * i, time);
      triangle(i + 1).forEach((v, j) =>
        data.setFloat32(8 + 4 * count + 4 * (9 * i + j), v),
      );
    });
    const cache = new MDDLoader().parse(data.buffer);
    const g = keep(new F.BufferGeometry()).setAttribute(
      "position",
      attr(triangle(0)),
    );
    g.morphAttributes.position = cache.morphTargets;
    const item = keep(new F.Mesh(g, keep(new F.MeshStandardMaterial())));
    const mixer = new F.AnimationMixer(item);
    mixer.clipAction(cache.clip).play();
    for (const time of [times.at(-1) * 0.8, 0, 0.0625]) {
      const expected = cache.sample(time, new Float32Array(9));
      mixer.setTime(time);
      for (let i = 0; i < 3; i++) {
        const position = item.getVertexPosition(i, new F.Vector3()).toArray();
        position.forEach((v, j) =>
          expect(v).toBeCloseTo(expected[3 * i + j], 5),
        );
      }
    }
    mixer.stopAllAction();
    expect(item.getVertexPosition(0, new F.Vector3()).z).toBe(0);
  },
);
