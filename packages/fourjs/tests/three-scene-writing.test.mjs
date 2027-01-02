import { AnimationMixer } from "@fourjs/animation";
import { expect, it } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";
import { numberIds } from "./numbered-ids.mjs";

const reference = recorded(import.meta.url);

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
  const written = numberIds(json);
  const ref = readByThree(reference, "slots and groups export", written);
  expect(ref.sharedGeometry).toBe(true);
  expect(ref.sharedMaterial).toBe(true);
  expect(ref.uvs).toEqual(g.uvs);
  expect(ref.groups).toEqual(g.groups);
  expect(ref.materials[0].visible).toBe(false);
  expect(ref.materials[1].visible).toBe(true);
  expect(ref.materials[0].roughness).toBe(0.3);
  expect(ref.materials[1].color).toBe(0xff0000);
  expect(ref.background).toBe(0xbc0000);
  expect(ref.layers).toBe(9);
  expect(ref.userData).toEqual(a.metadata);
  expect(ref.position).toEqual([3, 4, 5]);
  expect(ref.isBone).toBe(true);
  expect(ref.far).toBe(100);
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
  const written = numberIds(writeThreeObject(node));
  const { isPoints } = readByThree(reference, "points export", written);
  expect(isPoints).toBe(true);
  const doc = writeThreeObject(node, {
    material: () => ({ type: "PointsMaterial", size: 7 }),
  });
  const external = numberIds(doc);
  const { size } = readByThree(
    reference,
    "external points material export",
    external,
  );
  expect(size).toBe(7);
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
  const written = numberIds(writeThreeObject(root));
  const loaded = readByThree(reference, "absolute morphs export", written);
  expect(loaded.sharedGeometry).toBe(true);
  expect(loaded.pose).toEqual(positions1);
  expect(loaded.morphTargetsRelative).toBe(false);
  expect(loaded.influences[0]).toEqual([0.25]);
  expect(loaded.influences[1]).toEqual([0.75]);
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
  const doc = numberIds(writeThreeObject(new Mesh(geom, new UnlitMaterial())));
  const ref = readByThree(reference, "custom line attribute export", doc);
  expect(ref.isLineSegments).toBe(true);
  expect(ref.heat.normalized).toBe(true);
  expect(ref.heat.array).toEqual(new Uint8Array([20, 200]));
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

it("can extend a native surface with external maps without relaxing default texture checks", () => {
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  const map = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const material = new StandardMaterial({
    clearcoat: 0.3,
    emissive: [0, 3, 0],
    alphaCutoff: 0.4,
    forceSinglePass: true,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  try {
    const original = writeThreeObject(mesh).materials[0];
    material.map = map;
    expect(() => writeThreeObject(mesh)).toThrow(/texture definitions/);
    const extended = writeThreeObject(mesh, {
      material(source, fields) {
        expect(source).toBe(material);
        return { ...fields(), map: "albedo" };
      },
    });
    expect(extended.materials[0]).toEqual({ ...original, map: "albedo" });
    expect(extended.materials[0]).toMatchObject({
      type: "MeshPhysicalMaterial",
      alphaTest: 0.4,
      clearcoat: 0.3,
      emissiveIntensity: 3,
      forceSinglePass: true,
      depthWrite: false,
    });
    expect(material.map).toBe(map);
    expect(() => writeThreeObject(mesh)).toThrow(/texture definitions/);
  } finally {
    mesh.dispose();
    geometry.dispose();
    material.dispose();
    map.dispose();
  }
});

it("preserves authored pivots when r187 and native scenes are edited after export", () => {
  // An r187 group with a pivot and a matrix-owned child, the child's matrix,
  // and the group's matrix after its rotation.z is set to each angle below
  const { doc, child, turned } = reference("pivots");
  const imported = parseThreeObject(doc);
  try {
    const written = writeThreeObject(imported.root);
    expect(written.object.pivot).toEqual([2, -1, 0.5]);
    expect(written.object.children[0].pivot).toEqual([-3, 1, 2]);
    expect(written.object.children[0].matrixAutoUpdate).toBe(false);
    expect(written.object.children[1].pivot).toBeUndefined();

    const reloaded = readByThree(reference, "pivots export", written);
    expect(reloaded.child).toEqual(child);
    const native = parseThreeObject(written);
    try {
      for (const [index, angle] of [0, Math.PI / 2, -0.7].entries()) {
        native.root.transform.rotation.set(
          0,
          0,
          Math.sin(angle / 2),
          Math.cos(angle / 2),
        );
        native.root.transform.updateLocalMatrix();
        for (const elements of [
          reloaded.turned[index],
          native.root.transform.localMatrix.elements,
        ]) {
          for (let i = 0; i < 16; i++)
            expect(elements[i]).toBeCloseTo(turned[index][i], 5);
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
  for (const type of ["Fog", "FogExp2"]) {
    const doc = reference(type);
    const { fog } = doc.object;
    expect(fog).toMatchObject({ type, name: "valley mist" });
    const asset = parseThreeObject(doc);
    try {
      const out = writeThreeObject(asset.root);
      expect(out.object.fog).toEqual(fog);
      const reloaded = readByThree(reference, `${type} export`, out);
      expect(reloaded.fog).toEqual(fog);
      setSceneFog(asset.root, null);
      expect(writeThreeObject(asset.root).object.fog).toBeUndefined();
    } finally {
      asset.dispose();
    }
  }
});

it("shares ordered animation attachments across nodes and plays a reloaded clip in both engines", () => {
  // A group with "rest" and "travel" clips whose child also has "travel"
  const { doc } = reference("travel");
  const [idle, motion] = doc.object.animations;
  const first = parseThreeObject(doc);
  try {
    const written = writeThreeObject(first.root);
    expect(written.animations.map((c) => c.uuid)).toEqual([idle, motion]);
    // The child's x position while r187 plays its reloaded clip
    const { sharedClip, x } = readByThree(reference, "travel export", written);
    expect(sharedClip).toBe(true);
    const native = parseThreeObject(written);
    try {
      const nativeChild = native.root.children[0];
      const shared = native.nodeAnimations.get(nativeChild)[0];
      expect(shared).toBe(native.nodeAnimations.get(native.root)[1]);
      nativeChild.transformAuthority = "animation";
      const action = new AnimationMixer(
        native.animationTarget(nativeChild),
      ).play(shared);
      for (const [i, time] of [0.25, 1.5].entries()) {
        action.seek(time);
        expect(x[i]).toBeCloseTo(2 + 4 * time);
        expect(nativeChild.position.x).toBeCloseTo(x[i]);
      }
      const subtree = writeThreeObject(nativeChild);
      expect(subtree.animations.map((c) => c.uuid)).toEqual([motion]);
      const overrides = new Map([
        [native.root, []],
        [nativeChild, [native.animations.get(idle)]],
      ]);
      const replaced = writeThreeObject(native.root, {
        nodeAnimations: overrides,
      });
      expect(replaced.object.animations).toBeUndefined();
      expect(replaced.animations.map((c) => c.uuid)).toEqual([idle]);
      expect(replaced.object.children[0].animations).toEqual([idle]);
      overrides.set(nativeChild, [first.animations.get(motion), shared]);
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
  // An r187 mesh, and the usage of each of its attributes
  const { json, usages } = reference("attribute usages");
  expect(Object.keys(usages)).toHaveLength(4);
  const asset = parseThreeObject(json);
  try {
    const doc = numberIds(writeThreeObject(asset.root));
    const restored = readByThree(reference, "attribute usages export", doc);
    for (const [key, usage] of Object.entries(usages))
      expect(restored[key], key).toBe(usage);
    // Three serializes only the array and type for an index.
    expect(doc.geometries[0].data.index).not.toHaveProperty("usage");
  } finally {
    asset.dispose();
  }
});
