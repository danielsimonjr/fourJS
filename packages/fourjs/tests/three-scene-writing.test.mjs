import { AnimationMixer } from "@fourjs/animation";
import { expect, it } from "vitest";
import * as T from "three";
import { BufferGeometry, BufferAttribute } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import {
  Mesh,
  Renderable,
  Texture,
  setSceneBackgroundColor,
  setSceneFog,
} from "@fourjs/render";
import {
  Group,
  Scene,
  Bone,
  PerspectiveCamera,
  Gyroscope,
  MorphWeights,
} from "@fourjs/scene";
import { writeThreeObject, parseThreeObject } from "../src/index.ts";

it("loads shared material slots, indexed groups and authored matrices in r187 and fourJS", () => {
  const g = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint16Array([0, 1, 2]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
  });
  g.addGroup(0, 3, 0);
  const blue = new StandardMaterial({
      baseColor: [0, 0, 1, 1],
      roughness: 0.3,
      visible: false,
    }),
    red = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const scene = new Scene(),
    group = new Group(),
    a = new Mesh(g, [blue, red]),
    b = new Renderable(g, red);
  scene.add(group);
  group.add(a);
  group.add(b);
  group.add(new Bone());
  group.add(new PerspectiveCamera({ far: 100 }));
  setSceneBackgroundColor(scene, [0.5, 0, 0]);
  group.position.set(3, 4, 5);
  a.layers = 9;
  a.metadata = { example: [1] };
  const doc = writeThreeObject(scene);
  expect(doc.geometries).toHaveLength(1);
  expect(doc.materials).toHaveLength(2);
  const json = JSON.parse(JSON.stringify(doc));
  const ref = new T.ObjectLoader().parse(json);
  const [m, n, bone, cam] = ref.children[0].children;
  expect(m.geometry).toBe(n.geometry);
  expect(m.material[1]).toBe(n.material);
  expect(m.geometry.attributes.uv.array).toEqual(g.uvs);
  expect(m.geometry.groups).toEqual(g.groups);
  expect(m.material[0].visible).toBe(false);
  expect(m.material[1].visible).toBe(true);
  expect(m.material[0].roughness).toBe(0.3);
  expect(m.material[1].color.getHex()).toBe(0xff0000);
  expect(ref.background.getHex()).toBe(0xbc0000);
  expect(m.layers.mask).toBe(9);
  expect(m.userData).toEqual(a.metadata);
  expect(ref.children[0].position.toArray()).toEqual([3, 4, 5]);
  expect(bone.isBone).toBe(true);
  expect(cam.far).toBe(100);
  const native = parseThreeObject(json);
  expect(native.nodes.get(a.id).geometry).toBe(native.nodes.get(b.id).geometry);
  native.dispose();
});

it("supports external material definitions and rejects unrepresented node types", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const node = new Mesh(geometry, new UnlitMaterial());
  expect(new T.ObjectLoader().parse(writeThreeObject(node)).isPoints).toBe(
    true,
  );
  const doc = writeThreeObject(node, {
    material: () => ({ type: "PointsMaterial", size: 7 }),
  });
  expect(new T.ObjectLoader().parse(doc).material.size).toBe(7);
  expect(() => writeThreeObject(new Gyroscope())).toThrow(/Unsupported/);
});

it("reimports absolute morph poses with independent per-draw weights", () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const positions1 = Float32Array.from(positions, (x) => x + 1);
  const geometry = new BufferGeometry({ positions, positions1 });
  const a = new Mesh(geometry, new UnlitMaterial()),
    b = new Mesh(geometry, a.material),
    root = new Group();
  a.addComponent(new MorphWeights(new Float32Array([0.25])));
  b.addComponent(new MorphWeights(new Float32Array([0.75])));
  root.add(a);
  root.add(b);
  const [first, second] = new T.ObjectLoader().parse(
    JSON.parse(JSON.stringify(writeThreeObject(root))),
  ).children;
  expect(first.geometry).toBe(second.geometry);
  expect(first.geometry.morphAttributes.position[0].array).toEqual(positions1);
  expect(first.morphTargetInfluences).toEqual([0.25]);
  expect(second.morphTargetInfluences).toEqual([0.75]);
});

it("loads normalized custom line attributes and rejects incompatible material types", () => {
  const geom = new BufferGeometry({
    positions: new Float32Array(6),
    mode: "lines",
  });
  geom.setAttribute(
    "heat",
    new BufferAttribute(new Uint8Array([20, 200]), 1, true),
  );
  const ref = new T.ObjectLoader().parse(
    writeThreeObject(new Mesh(geom, new UnlitMaterial())),
  );
  expect(ref.isLineSegments).toBe(true);
  expect(ref.geometry.attributes.heat.normalized).toBe(true);
  expect(ref.geometry.attributes.heat.array).toEqual(new Uint8Array([20, 200]));
  expect(() =>
    writeThreeObject(new Mesh(geom, new StandardMaterial())),
  ).toThrow(/surface/);
});

it("requires explicit texture records for each textured material slot during scene export", () => {
  const surface = new BufferGeometry({ positions: new Float32Array(9) });
  const texture = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([255, 255, 255, 255]),
  });
  try {
    for (const material of [
      new UnlitMaterial({ map: texture }),
      ...[
        "map",
        "normalMap",
        "metalRoughnessMap",
        "emissiveMap",
        "occlusionMap",
        "lightMap",
      ].map((slot) => new StandardMaterial({ [slot]: texture })),
    ]) {
      const mesh = new Mesh(surface, material);
      expect(() => writeThreeObject(mesh)).toThrow(/texture definitions/);
      const document = writeThreeObject(mesh, {
        material: () => ({ type: "MeshBasicMaterial", map: "external-map" }),
      });
      expect(document.materials[0].map).toBe("external-map");
    }
  } finally {
    texture.dispose();
    surface.dispose();
  }
});

it("preserves authored pivots when r187 and native scenes are edited after export", () => {
  const group = new T.Group();
  group.pivot = new T.Vector3(2, -1, 0.5);
  group.position.set(3, -4, 5);
  group.scale.set(2, 0.75, 1.5);
  group.rotation.z = 0.4;
  group.updateMatrix();

  const frozen = new T.Group();
  frozen.matrixAutoUpdate = false;
  frozen.pivot = new T.Vector3(-3, 1, 2);
  frozen.matrix.makeTranslation(6, 7, 8);
  group.add(frozen, new T.Group());

  const imported = parseThreeObject(group.toJSON());
  try {
    const written = writeThreeObject(imported.root);
    expect(written.object.pivot).toEqual([2, -1, 0.5]);
    expect(written.object.children[0].pivot).toEqual([-3, 1, 2]);
    expect(written.object.children[0].matrixAutoUpdate).toBe(false);
    expect(written.object.children[1].pivot).toBeUndefined();

    const reference = new T.ObjectLoader().parse(written);
    const native = parseThreeObject(written);
    try {
      expect(reference.children[0].matrix.toArray()).toEqual(
        frozen.matrix.toArray(),
      );
      for (const angle of [0, Math.PI / 2, -0.7]) {
        group.rotation.z = reference.rotation.z = angle;
        native.root.transform.rotation.set(
          0,
          0,
          Math.sin(angle / 2),
          Math.cos(angle / 2),
        );
        group.updateMatrix();
        reference.updateMatrix();
        native.root.transform.updateLocalMatrix();
        const expected = group.matrix.elements;
        for (const elements of [
          reference.matrix.elements,
          native.root.transform.localMatrix.elements,
        ]) {
          for (let i = 0; i < 16; i++)
            expect(elements[i]).toBeCloseTo(expected[i], 5);
        }
      }
    } finally {
      native.dispose();
    }
  } finally {
    imported.dispose();
  }
});

it("preserves named linear and exponential scene fog across native and r187 reloads", () => {
  const original = new T.Scene();
  for (const fog of [
    new T.Fog(0x397dbc, 2, 18),
    new T.FogExp2(0xb72960, 0.0375),
  ]) {
    fog.name = "valley mist";
    original.fog = fog;
    const asset = parseThreeObject(original.toJSON());
    try {
      const out = writeThreeObject(asset.root);
      expect(out.object.fog).toEqual(fog.toJSON());
      expect(new T.ObjectLoader().parse(out).fog.toJSON()).toEqual(
        fog.toJSON(),
      );
      setSceneFog(asset.root, null);
      expect(writeThreeObject(asset.root).object.fog).toBeUndefined();
    } finally {
      asset.dispose();
    }
  }
});

it("shares ordered animation attachments across nodes and plays a reloaded clip in both engines", () => {
  const root = new T.Group(),
    child = new T.Group();
  root.add(child);
  const motion = new T.AnimationClip("travel", 2, [
    new T.NumberKeyframeTrack(".position[x]", [0, 2], [2, 10]),
  ]);
  const idle = new T.AnimationClip("rest", 1, []);
  root.animations = [idle, motion];
  child.animations = [motion];
  const first = parseThreeObject(root.toJSON());
  try {
    const written = writeThreeObject(first.root);
    expect(written.animations.map((c) => c.uuid)).toEqual([
      idle.uuid,
      motion.uuid,
    ]);
    const ref = new T.ObjectLoader().parse(written),
      native = parseThreeObject(written);
    try {
      const refChild = ref.children[0],
        nativeChild = native.root.children[0];
      expect(ref.animations[1]).toBe(refChild.animations[0]);
      const shared = native.nodeAnimations.get(nativeChild)[0];
      expect(shared).toBe(native.nodeAnimations.get(native.root)[1]);
      const mixer = new T.AnimationMixer(refChild);
      mixer.clipAction(refChild.animations[0]).play();
      nativeChild.transformAuthority = "animation";
      const action = new AnimationMixer(
        native.animationTarget(nativeChild),
      ).play(shared);
      for (const time of [0.25, 1.5]) {
        mixer.setTime(time);
        action.seek(time);
        expect(refChild.position.x).toBeCloseTo(2 + 4 * time);
        expect(nativeChild.position.x).toBeCloseTo(refChild.position.x);
      }
      const subtree = writeThreeObject(nativeChild);
      expect(subtree.animations.map((c) => c.uuid)).toEqual([motion.uuid]);
      const overrides = new Map([
        [native.root, []],
        [nativeChild, [native.animations.get(idle.uuid)]],
      ]);
      const replaced = writeThreeObject(native.root, {
        nodeAnimations: overrides,
      });
      expect(replaced.object.animations).toBeUndefined();
      expect(replaced.animations.map((c) => c.uuid)).toEqual([idle.uuid]);
      expect(replaced.object.children[0].animations).toEqual([idle.uuid]);
      overrides.set(nativeChild, [first.animations.get(motion.uuid), shared]);
      expect(() =>
        writeThreeObject(native.root, { nodeAnimations: overrides }),
      ).toThrow(/clip UUID/);
    } finally {
      native.dispose();
    }
  } finally {
    first.dispose();
  }
});

it("keeps WebGL2 attribute usage when Three scenes pass through native geometry", () => {
  const source = new T.BufferGeometry().copy(new T.PlaneGeometry());
  source.getAttribute("position").setUsage(T.DynamicDrawUsage);
  source.getAttribute("normal").setUsage(T.StaticReadUsage);
  source.getAttribute("uv").setUsage(T.StreamReadUsage);
  source.setAttribute(
    "temperature",
    new T.Uint8BufferAttribute([0, 1, 2, 3], 1).setUsage(T.DynamicCopyUsage),
  );
  const mesh = new T.Mesh(source, new T.MeshBasicMaterial());
  const asset = parseThreeObject(mesh.toJSON());
  try {
    const doc = writeThreeObject(asset.root);
    const restored = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(doc)),
    );
    try {
      for (const [key, attribute] of Object.entries(source.attributes)) {
        expect(restored.geometry.getAttribute(key).usage, key).toBe(
          attribute.usage,
        );
      }
      // Three serializes only the array and type for an index.
      expect(doc.geometries[0].data.index).not.toHaveProperty("usage");
    } finally {
      restored.geometry.dispose();
      restored.material.dispose();
    }
  } finally {
    asset.dispose();
    source.dispose();
    mesh.material.dispose();
  }
});
