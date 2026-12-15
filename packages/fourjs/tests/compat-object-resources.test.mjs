import { expect, it } from "vitest";
import * as T from "three";
import { AnimationLoader, ObjectLoader } from "../src/compat/loaders.js";
import { DataTexture, Texture } from "../src/compat/texture.js";
import {
  AnimationClip,
  AnimationMixer,
  KeyframeTrack,
  VectorKeyframeTrack,
} from "../src/compat/animation.js";

function fixture() {
  const root = new T.Group();
  const geometry = new T.BoxGeometry(1, 2, 3);
  const map = new T.DataTexture(
    new Uint8Array([127, 8, 128, 255, 255, 16, 32, 255]),
    2,
    1,
  );
  map.name = "stripe";
  map.userData = { role: "base" };
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = T.RepeatWrapping;
  map.wrapT = T.MirroredRepeatWrapping;
  map.offset.set(0.125, 0.25);
  map.repeat.set(2, 3);
  map.rotation = 0.15;
  map.center.set(0.2, 0.5);
  const other = map.clone();
  other.wrapS = T.ClampToEdgeWrapping;
  const a = new T.Mesh(geometry, new T.MeshBasicMaterial({ map }));
  const b = new T.Mesh(geometry, new T.MeshStandardMaterial({ map }));
  const c = new T.Mesh(geometry, new T.MeshPhysicalMaterial({ map: other }));
  root.add(a, b, c);
  const clip = new T.AnimationClip("slide", -1, [
    new T.VectorKeyframeTrack(".position", [0, 2], [0, 1, 2, 2, 3, 4]),
    new T.NumberKeyframeTrack(
      ".scale[x]",
      [0, 1, 2],
      [1, 2, 3],
      T.InterpolateDiscrete,
    ),
    new T.QuaternionKeyframeTrack(
      ".quaternion",
      [0, 2],
      [0, 0, 0, 1, 0, 0, 1, 0],
    ),
  ]);
  clip.userData = { label: "slow" };
  root.animations = [clip];
  a.animations = [clip];
  return JSON.parse(JSON.stringify(root.toJSON()));
}

function release(root) {
  for (const node of root.children) {
    node.material.map?.dispose();
    node.material.dispose();
    node.geometry.dispose();
  }
}
it("keeps one shared UV map, distinct samplers and one image for three r187 surfaces", async () => {
  const json = fixture();
  const expected = await new T.ObjectLoader().parseAsync(json);
  const result = await new ObjectLoader().parseAsync(json);
  const [first, second, third] = result.children.map((m) => m.material.map);
  expect(first).toBeInstanceOf(DataTexture);
  expect(first).toBe(second);
  expect(first).not.toBe(third);
  expect(first.source).toBe(third.source);
  expect(first.source.uuid).toBe(json.images[0].uuid);
  for (const [i, mesh] of result.children.entries()) {
    const map = mesh.material.map,
      ref = expected.children[i].material.map;
    expect(mesh.native.material.map).toBe(map.native);
    expect(map.image).toEqual(ref.image);
    expect(map.source.version).toBe(ref.source.version);
    expect(map.userData).toEqual(ref.userData);
    for (const field of [
      "name",
      "uuid",
      "channel",
      "minFilter",
      "magFilter",
      "flipY",
      "wrapS",
      "wrapT",
      "colorSpace",
      "generateMipmaps",
      "rotation",
      "premultiplyAlpha",
      "unpackAlignment",
      "version",
    ])
      expect(map[field]).toEqual(ref[field]);
    for (const field of ["repeat", "offset", "center"])
      expect(map[field].toArray()).toEqual(ref[field].toArray());
  }
  expect(first.native.source.wrapS).toBe("repeat");
  expect(third.native.source.wrapS).toBe("clamp-to-edge");
  first.image.data[0] = 42;
  first.needsUpdate = true;
  expect(third.image.data[0]).toBe(42);
  expect(json.images[0].url.data[0]).toBe(127);
  release(result);
  release(expected);
});

it("resolves shared animation references and evaluates the parsed transform tracks", () => {
  const json = fixture(),
    expected = new T.ObjectLoader().parse(json),
    result = new ObjectLoader().parse(json);
  const clip = result.animations[0];
  expect(clip).toBe(result.children[0].animations[0]);
  expect(clip.tracks[0]).toBeInstanceOf(VectorKeyframeTrack);
  expect(clip.toJSON()).toEqual(expected.animations[0].toJSON());
  expect(AnimationClip.toJSON(clip)).toEqual(json.animations[0]);
  expect(KeyframeTrack.toJSON(clip.tracks[1])).toEqual(
    json.animations[0].tracks[1],
  );
  const mixer = new AnimationMixer(result),
    ref = new T.AnimationMixer(expected);
  mixer.clipAction("slide").play();
  ref.clipAction("slide").play();
  for (const delta of [0.125, 1, 0.8, 0.5]) {
    mixer.update(delta);
    ref.update(delta);
    for (const key of ["position", "scale", "quaternion"]) {
      const values = expected[key].toArray();
      result[key]
        .toArray()
        .forEach((v, i) => expect(v).toBeCloseTo(values[i], 5));
    }
  }
  mixer.stopAllAction();
  ref.stopAllAction();
  release(result);
  release(expected);
});
it("accepts an empty texture source and preserves its sampler flags", () => {
  const json = fixture();
  json.images[0].url = "";
  const result = new ObjectLoader().parse(json);
  const texture = result.children[0].material.map;
  expect(texture).toBeInstanceOf(Texture);
  expect(texture).not.toBeInstanceOf(DataTexture);
  expect(texture.image).toBeNull();
  expect(texture.flipY).toBe(false);
  release(result);
});

it("reads legacy sparse keys and frame units with r187 AnimationLoader", async () => {
  const data = fixture().animations;
  const c = data[0];
  c.fps = 24;
  c.duration = -1;
  c.tracks = [
    {
      name: ".position",
      type: "vector",
      keys: [
        { time: 0, value: [0, 1, 2] },
        { time: 18, value: [1, 2, 3] },
      ],
    },
  ];
  const reference = new T.AnimationLoader().parse(data)[0];
  const loader = new AnimationLoader();
  const [actual] = await loader.loadAsync(
    "data:application/json," + encodeURIComponent(JSON.stringify(data)),
  );
  expect(actual.toJSON()).toEqual(reference.toJSON());
  expect(actual.duration).toBe(0.75);
  expect(T.AnimationClip.parse(actual.toJSON()).toJSON()).toEqual(
    reference.toJSON(),
  );
});

it("rejects missing or duplicate references, unsupported sampling, malformed bytes and unsupported tracks", () => {
  const loader = new ObjectLoader();
  for (const change of [
    (d) => (d.images[0].url = "external.png"),
    (d) => (d.images[0].url.data[0] = 256),
    (d) => (d.images[0].url.width = 4),
    (d) => (d.images[0].url.type = "Float32Array"),
    (d) => (d.textures[0].type = T.FloatType),
    (d) => (d.textures[0].channel = 1),
    (d) => (d.textures[0].image = "missing"),
    (d) => d.textures.push(d.textures[0]),
    (d) => (d.materials[1].map = "missing"),
    (d) => (d.materials[0].normalMap = d.textures[0].uuid),
    (d) => (d.object.animations = ["missing"]),
    (d) => (d.animations[0].tracks[0].type = "string"),
    (d) => (d.animations[0].tracks[0].interpolation = T.InterpolateSmooth),
    (d) => d.animations[0].tracks[0].values.pop(),
    (d) => d.animations.push(d.animations[0]),
  ]) {
    const json = fixture();
    change(json);
    expect(() => loader.parse(json)).toThrow();
  }
});

it("roundtrips a textured animated hierarchy through both object loaders after live edits", () => {
  const source = fixture();
  const result = new ObjectLoader().parse(source);
  result.animations[0].name = "slideEdited";
  result.animations[0].tracks[0].values[3] = 12;
  result.children[1].position.set(3, 4, 5);
  result.children[0].material.map.offset.set(0.375, 0.125);
  result.children[0].material.map.image.data[1] = 51;
  result.updateMatrixWorld(true);
  const json = JSON.parse(JSON.stringify(result.toJSON()));
  expect(json.images).toHaveLength(1);
  expect(json.textures).toHaveLength(2);
  expect(json.animations).toHaveLength(1);
  expect(json.geometries).toHaveLength(1);
  expect(json.materials).toHaveLength(3);
  expect(json.animations[0].uuid).toBe(source.animations[0].uuid);
  for (const loader of [new ObjectLoader(), new T.ObjectLoader()]) {
    const read = loader.parse(json);
    const [a, b, c] = read.children;
    expect(read.animations[0]).toBe(a.animations[0]);
    expect(a.animations[0].tracks[0].values[3]).toBe(12);
    expect(a.animations[0].name).toBe("slideEdited");
    expect(b.position.toArray()).toEqual([3, 4, 5]);
    expect(a.material.map).toBe(b.material.map);
    expect(a.material.map.offset.toArray()).toEqual([0.375, 0.125]);
    expect(a.material.map.source).toBe(c.material.map.source);
    expect(c.material.map.image.data[1]).toBe(51);
    release(read);
  }
  release(result);
});
