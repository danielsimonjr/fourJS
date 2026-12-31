import { expect, it } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { threeAliases } from "../src/compat/aliases.js";
import { AnimationClipCreator as Creator } from "../src/compat/addons/animation/AnimationClipCreator.js";
import {
  CCDIKSolver,
  CCDIKHelper,
} from "../src/compat/addons/animation/CCDIKSolver.js";

const clips = recorded(
  new URL("../../animation/tests/procedural-clips.test.ts", import.meta.url),
);
const ccd = recorded(
  new URL("../../motion/tests/ccd-joint-rotation.test.ts", import.meta.url),
);
const world = (bone) => bone.getWorldPosition(new F.Vector3());
const live = () => [liveMaterialCount(), liveGeometryCount()];

it("loads exactly the documented animation aliases from built exports", async () => {
  const aliases = threeAliases("fourJS");
  for (const [name, keys] of [
    ["AnimationClipCreator", ["AnimationClipCreator"]],
    ["CCDIKSolver", ["CCDIKHelper", "CCDIKSolver"]],
  ]) {
    const path = "addons/animation/" + name + ".js";
    const target = aliases["three/" + path];
    expect(target).toBe("fourJS/compat/" + path);
    expect(aliases["three/" + path.slice(0, -3)]).toBeUndefined();
    const exports = await import(/* @vite-ignore */ target);
    expect(Object.keys(exports).sort()).toEqual(keys);
  }
}, 30000);

it("uses the frozen r187 keys for turns, scaling, visibility and working RGB", () => {
  const ref = clips("period of 4 s");
  for (const axis of ["x", "y", "z"]) {
    const rotate = Creator.CreateRotationAnimation(4, axis);
    const resize = Creator.CreateScaleAxisAnimation(4, axis);
    for (const [clip, name, end] of [
      [rotate, "rotation", (ref.degrees[axis] * Math.PI) / 180],
      [resize, "scale", ref.scale[axis]],
    ]) {
      expect(clip).toBeInstanceOf(F.AnimationClip);
      const [track] = clip.tracks;
      expect(track).toBeInstanceOf(F.NumberKeyframeTrack);
      expect(track.name).toBe("." + name + "[" + axis + "]");
      expect([...track.times]).toEqual([0, 4]);
      expect(track.values).toEqual(Float32Array.of(0, end));
    }
  }
  const visibility = Creator.CreateVisibilityAnimation(4).tracks[0];
  expect(visibility).toBeInstanceOf(F.BooleanKeyframeTrack);
  expect(visibility.times).toEqual(ref.visibility.times);
  expect(visibility.values).toEqual(ref.visibility.values);
  const palette = [0xff0000, 0x00ff00, 0x0000ff].map((c) => new F.Color(c));
  const color = Creator.CreateMaterialColorAnimation(4, palette).tracks[0];
  palette[0].set(0);
  expect(color).toBeInstanceOf(F.ColorKeyframeTrack);
  expect(color.times).toEqual(ref.color.times);
  expect(color.values).toEqual(ref.color.values);
  expect(Creator.CreateRotationAnimation(4).tracks[0].name).toBe(
    ".rotation[x]",
  );
  expect(Creator.CreateScaleAxisAnimation(4).tracks[0].name).toBe(".scale[x]");
});

it("replays recorded r187 shake and pulsation streams including a fractional final sample", () => {
  function sequence() {
    let i = 0;
    return () => ((++i * 17) % 53) / 53;
  }
  for (const seconds of [0.01, 0.35, 1]) {
    for (const [name, path, clip] of [
      [
        "shake",
        ".position",
        Creator.CreateShakeAnimation(
          seconds,
          new F.Vector3(3, 0, -2),
          sequence(),
        ),
      ],
      [
        "pulsation",
        ".scale",
        Creator.CreatePulsationAnimation(seconds, 3, sequence()),
      ],
    ]) {
      const expected = clips(name + " for " + String(seconds) + " s");
      const [track] = clip.tracks;
      expect(clip.duration).toBe(expected.duration);
      expect(track.name).toBe(path);
      expect(track).toBeInstanceOf(F.VectorKeyframeTrack);
      expect(track.times).toEqual(expected.times);
      expect(track.values).toEqual(expected.values);
    }
  }
  expect(Creator.CreatePulsationAnimation(0.1, 1).validate()).toBe(true);
  expect(
    Creator.CreateShakeAnimation(0.1, new F.Vector3(1, 1, 1)).validate(),
  ).toBe(true);
  expect(() => Creator.CreateScaleAxisAnimation(1, "w")).toThrow(/axis/);
  expect(() => Creator.CreateMaterialColorAnimation(2, [])).toThrow(/keys/);
  expect(() => Creator.CreatePulsationAnimation(0, 2)).toThrow(/seconds/);
  expect(() => Creator.CreatePulsationAnimation(10001, 1)).toThrow(/keys/);
  expect(() =>
    Creator.CreateShakeAnimation(0.1, new F.Vector3(1, 1, 1), () => 1e100),
  ).toThrow(/samples/);
});

it("plays generated clips through AnimationMixer, preserving unrelated axes, opacity and saved values", () => {
  const mesh = new F.Mesh();
  mesh.rotation.y = 0.15;
  mesh.material.opacity = 0.7;
  const mixer = new F.AnimationMixer(mesh);
  const tracks = [
    Creator.CreateRotationAnimation(4, "z"),
    Creator.CreateScaleAxisAnimation(4, "y"),
    Creator.CreateVisibilityAnimation(4),
    Creator.CreateMaterialColorAnimation(4, [
      new F.Color(0xff0000),
      new F.Color(0x0000ff),
    ]),
  ];
  for (const clip of tracks)
    mixer.clipAction(F.AnimationClip.parse(clip.toJSON())).play();
  mixer.update(3);
  expect(mesh.rotation.z).toBeCloseTo(Math.PI * 1.5);
  expect(mesh.rotation.y).toBeCloseTo(0.15);
  expect(mesh.scale.toArray()).toEqual([1, 0.75, 1]);
  expect(mesh.visible).toBe(false);
  expect(mesh.material.color.toArray()).toEqual([0.25, 0, 0.75]);
  expect(mesh.material.opacity).toBe(0.7);
  mixer.stopAllAction();
  expect(mesh.visible).toBe(true);
  expect(mesh.rotation.z).toBeCloseTo(0);
  mesh.material.dispose();
  mesh.geometry.dispose();
  mesh.dispose();
});

function rig() {
  const geometry = new F.BufferGeometry()
    .setAttribute(
      "position",
      new F.Float32BufferAttribute([2, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    )
    .setAttribute(
      "skinIndex",
      new F.Uint16BufferAttribute([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], 4),
    )
    .setAttribute(
      "skinWeight",
      new F.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
  const mesh = new F.SkinnedMesh(geometry);
  const [root, mid, tip, goal] = Array.from({ length: 4 }, () => new F.Bone());
  mesh.add(root, goal);
  root.add(mid);
  mid.add(tip);
  mid.position.x = tip.position.x = 1;
  goal.position.set(1, 1, 0);
  mesh.bind(new F.Skeleton([root, mid, tip, goal]));
  const ik = { target: 3, effector: 2, links: [{ index: 1 }, { index: 0 }] };
  function dispose() {
    mesh.skeleton.dispose();
    mesh.material.dispose();
    mesh.dispose();
    geometry.dispose();
  }
  return { mesh, root, mid, tip, goal, ik, dispose };
}

it("matches the 24 recorded world poses for limited angular steps and disabled links", () => {
  const reference = recorded(
    new URL("../../motion/tests/ik.test.ts", import.meta.url),
  ).inOrder("CCD joint positions with bounded angular");
  for (const [minAngle, maxAngle] of [
    [0, Math.PI],
    [0, 0.17],
    [0.35, 0.55],
    [0, 0],
  ]) {
    for (const iteration of [1, 3]) {
      for (const enabled of [2, 1, 0]) {
        const { mesh, root, mid, tip, goal, ik, dispose } = rig();
        goal.position.set(0.8, 1.3, -0.4);
        ik.links.forEach((link, index) => {
          link.enabled = index < enabled;
        });
        new CCDIKSolver(mesh, [
          { ...ik, minAngle, maxAngle, iteration },
        ]).update();
        for (const bone of [root, mid, tip]) {
          const position = world(bone),
            expected = reference("ref");
          for (const axis of ["x", "y", "z"])
            expect(position[axis]).toBeCloseTo(expected[axis], 8);
        }
        dispose();
      }
    }
  }
});

it("matches all nine frozen CCD poses including partial blending and a reflected parent", () => {
  const ref = ccd.inOrder("updates and blends a constrained two-link");
  for (const blend of [0, 0.35, 1])
    for (const [angle, x] of [
      [0, 1.5],
      [0.6, 1.5],
      [0.6, -1.5],
    ]) {
      const { mesh, root, mid, tip, goal, ik, dispose } = rig();
      mesh.position.set(1, -2, 3);
      mesh.rotation.y = angle;
      mesh.scale.set(x, 1.5, 1.5);
      const target = ref("targetWorld");
      goal.position.copy(
        mesh.worldToLocal(new F.Vector3(target.x, target.y, target.z)),
      );
      ik.links[0].limitation = new F.Vector3(0, 0, 1);
      ik.links[1].rotationMax = new F.Vector3(1, 1, 0.3);
      ik.iteration = 3;
      ik.maxAngle = 0.8;
      const solver = new CCDIKSolver(mesh, [ik]);
      expect(solver.update(blend)).toBe(solver);
      for (const bone of [root, mid, tip]) {
        const q = new F.Quaternion(...ref("quaternion"));
        expect(Math.abs(bone.quaternion.dot(q))).toBeCloseTo(1, 10);
        expect(bone.native.transformAuthority).toBe("manual");
      }
      dispose();
    }
});

it("reproduces authored local stops across the Euler seam and blends after solving", () => {
  const ref = ccd.inOrder("local quaternion stops, including");
  const { mesh, mid, goal, ik, dispose } = rig();
  ik.links.length = 1;
  const solver = new CCDIKSolver(mesh);
  for (const [lo, hi] of [
    [-0.1, 0.3],
    [-0.4, 0.1],
    [2.9, 3.5],
    [undefined, 0.15],
    [-0.15, undefined],
    [undefined, undefined],
  ]) {
    mid.quaternion.identity();
    const raw = new F.Quaternion(...ref("solve"));
    goal.position.set(1, 0, 0).applyQuaternion(raw).add(mid.position);
    ik.links[0].rotationMin =
      lo === undefined ? undefined : new F.Vector3(-1, -1, lo);
    ik.links[0].rotationMax =
      hi === undefined ? undefined : new F.Vector3(1, 1, hi);
    expect(solver.updateOne(ik)).toBe(solver);
    expect(
      Math.abs(mid.quaternion.dot(new F.Quaternion(...ref("solve 2")))),
    ).toBeCloseTo(1, 10);
  }
  mid.quaternion.identity();
  ik.blendFactor = 0.5;
  ik.minAngle = 0.6;
  solver.updateOne(ik, 0);
  expect(mid.rotation.z).toBeCloseTo(0.3, 10);
  dispose();
});

it("moves a skinned vertex to a world-space goal under a transformed parent", () => {
  const { mesh, mid, tip, goal, ik, dispose } = rig();
  const parent = new F.Group();
  parent.add(mesh);
  parent.position.set(2, -3, 1);
  parent.rotation.set(0.2, -0.3, 0.9);
  parent.scale.setScalar(1.4);
  goal.position.set(0.4, 1.3, 0.25);
  ik.iteration = 32;
  mid.native.transformAuthority = "animation";
  const solver = new CCDIKSolver(mesh, [ik]);
  expect(world(tip).distanceTo(world(goal))).toBeGreaterThan(1);
  solver.update();
  expect(mid.native.transformAuthority).toBe("animation");
  expect(world(tip).distanceTo(world(goal))).toBeLessThan(0.0001);
  const vertex = mesh.applyBoneTransform(0, new F.Vector3(2, 0, 0));
  expect(mesh.localToWorld(vertex).distanceTo(world(goal))).toBeLessThan(
    0.0001,
  );
  dispose();
});

it("validates the starting frame and local stops even when already aligned", () => {
  const { mesh, goal, tip, ik, dispose } = rig();
  const solver = new CCDIKSolver(mesh, [ik]);
  goal.position.set(2, 0, 0);
  tip.position.x = NaN;
  expect(() => solver.update()).toThrow(/effector/);
  tip.position.x = 1;
  tip.matrixWorldAutoUpdate = false;
  expect(() => solver.update()).toThrow(/effector/);
  tip.matrixWorldAutoUpdate = true;
  ik.links[0].rotationMin = new F.Vector3(0, NaN, 0);
  expect(() => solver.update()).toThrow(/stops/);
  dispose();
});

it("retains disabled links, enforces solve budgets and restores prior chains on failure", () => {
  const { mesh, root, mid, tip, ik, dispose } = rig();
  ik.links[0].enabled = false;
  const solver = new CCDIKSolver(mesh, [ik]);
  solver.update();
  expect(world(tip).toArray()).toEqual([2, 0, 0]);
  ik.links[0].enabled = true;
  const second = { ...ik, links: [{ index: 1, limitation: new F.Vector3() }] };
  solver.iks = [ik, second];
  expect(() => solver.update()).toThrow(/unit length/);
  expect(mid.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  expect(mid.native.transformAuthority).toBe("manual");
  expect(world(tip).toArray()).toEqual([2, 0, 0]);
  expect(() => solver.updateOne({ ...ik, iteration: 0 })).toThrow(/iterations/);
  expect(() => solver.updateOne({ ...ik, iteration: 257 })).toThrow(
    /iterations/,
  );
  expect(() => solver.updateOne({ ...ik, links: [] })).toThrow(/nonempty/);
  expect(() => solver.updateOne({ ...ik, links: [{ index: 0 }] })).toThrow(
    /parent/,
  );
  expect(() => solver.updateOne({ ...ik, target: 200 })).toThrow(/index/);
  expect(() => new CCDIKSolver(mesh, Array(129).fill(ik))).toThrow(/128/);
  expect(() => new CCDIKSolver({})).toThrow(/skinned/);
  root.native.transformAuthority = "physics";
  expect(() => solver.updateOne(ik)).toThrow(/writable/);
  root.native.transformAuthority = "manual";
  expect(() => solver.updateOne(ik, -0.5)).toThrow(/blend/);
  mid.matrixAutoUpdate = false;
  expect(() => solver.updateOne(ik)).toThrow(/authored/);
  mid.matrixAutoUpdate = true;
  expect(
    () => new CCDIKSolver(mesh, Array(65).fill({ ...ik, iteration: 256 })),
  ).toThrow(/steps/);
  expect(() =>
    solver.updateOne({ ...ik, links: Array(513).fill({ index: 1 }) }),
  ).toThrow(/512/);
  dispose();
});

it("rolls back whole Euler turns, signed quaternion components and world poses after a later chain fails", () => {
  const { mesh, root, mid, tip, goal, ik, dispose } = rig();
  try {
    mesh.position.set(2, -1, 5);
    mesh.rotation.set(0.3, -0.7, 0.5);
    root.quaternion.set(0.1, -0.2, 0.3, -0.8).normalize();
    mid.rotation.set(-0.25, 0.4, 7.1, "ZXY");
    const snapshot = () =>
      [root, mid, tip, goal].map((bone) => ({
        angles: bone.rotation.toArray(),
        quaternion: bone.quaternion.toArray(),
        authority: bone.native.transformAuthority,
        matrix: bone.matrixWorld.toArray(),
        position: world(bone).toArray(),
      }));
    mesh.updateMatrixWorld(true);
    mid.native.transformAuthority = "animation";
    const before = snapshot();
    const invalid = {
      ...ik,
      links: [{ index: 1, limitation: new F.Vector3() }],
    };
    const solver = new CCDIKSolver(mesh, [ik, invalid]);
    expect(() => solver.update()).toThrow(/unit length/);
    expect(snapshot()).toEqual(before);
    // Subsequent writes remain live and use the restored angle order.
    mid.native.transformAuthority = "manual";
    mid.rotation.z += 0.25;
    expect(mid.rotation.z).toBe(7.35);
    expect(mid.quaternion.toArray()).toEqual(
      new F.Quaternion().setFromEuler(mid.rotation).toArray(),
    );
    expect(world(tip).toArray()).not.toEqual(before[2].position);
  } finally {
    dispose();
  }
});

it("keeps a renderable line and markers on the moving bones under a different parent, releasing only owned resources", () => {
  const { mesh, goal, tip, mid, root, ik, dispose } = rig();
  mesh.position.set(-2, 3, 6);
  mesh.rotation.set(0.5, 0.1, 0.3);
  const baseline = live();
  const solver = new CCDIKSolver(mesh, [ik]);
  const helper = solver.createHelper(0.125);
  expect(helper).toBeInstanceOf(CCDIKHelper);
  const holder = new F.Group();
  holder.position.set(9, 7, -2);
  holder.add(helper);
  expect(helper.children).toHaveLength(5);
  const validate = () => {
    holder.updateMatrixWorld();
    const line = helper.children[4];
    expect(line.isLine).toBe(true);
    const position = line.geometry.getAttribute("position");
    for (const [i, node] of [goal, tip, mid, root].entries()) {
      expect(world(helper.children[i]).distanceTo(world(node))).toBeLessThan(
        1e-6,
      );
      const point = new F.Vector3().fromBufferAttribute(position, i);
      expect(helper.localToWorld(point).distanceTo(world(node))).toBeLessThan(
        1e-6,
      );
    }
  };
  validate();
  solver.update();
  validate();
  goal.position.y = -1;
  solver.update();
  validate();
  const clone = helper.clone();
  expect(clone.children[0].geometry).not.toBe(helper.children[0].geometry);
  clone.dispose();
  ik.links.pop();
  expect(() => helper.updateMatrixWorld()).toThrow(/Recreate/);
  holder.remove(helper);
  helper.dispose();
  helper.dispose();
  helper.updateMatrixWorld();
  expect(live()).toEqual(baseline);
  const other = solver.createHelper();
  expect(other.sphereSize).toBe(0.25);
  other.dispose();
  expect(() => new CCDIKHelper(mesh, [], 0)).toThrow(/radius/);
  new CCDIKHelper(mesh).dispose();
  mesh.scale.x = 0;
  const before = live();
  expect(() => solver.createHelper()).toThrow(/invertible/);
  expect(live()).toEqual(before);
  dispose();
});
