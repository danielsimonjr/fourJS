import { expect, it } from "vitest";
import { AnimationLoader, ObjectLoader } from "../src/compat/loaders.js";
import { DataTexture, Texture } from "../src/compat/texture.js";
import {
  AnimationClip,
  AnimationMixer,
  KeyframeTrack,
  VectorKeyframeTrack,
} from "../src/compat/animation.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

/** Serialized r187 group: three textured boxes, two samplers and one clip. */
const fixture = () => recording("textured group");

function release(root) {
  for (const node of root.children) {
    node.material.map?.dispose();
    node.material.dispose();
    node.geometry.dispose();
  }
}
it("keeps one shared UV map, distinct samplers and one image for three r187 surfaces", async () => {
  const r187 = recording.inOrder("keeps one shared UV map, distinct samplers");

  const json = fixture();
  const result = await new ObjectLoader().parseAsync(json);
  const [first, second, third] = result.children.map((m) => m.material.map);
  expect(first).toBeInstanceOf(DataTexture);
  expect(first).toBe(second);
  expect(first).not.toBe(third);
  expect(first.source).toBe(third.source);
  expect(first.source.uuid).toBe(json.images[0].uuid);
  for (const [i, mesh] of result.children.entries()) {
    const map = mesh.material.map;
    expect(mesh.native.material.map).toBe(map.native);
    expect(map.image).toEqual(r187("image"));
    expect(map.source.version).toBe(r187("version"));
    expect(map.userData).toEqual(r187("userData"));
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
      expect(map[field]).toEqual(r187("field"));
    for (const field of ["repeat", "offset", "center"])
      expect(map[field].toArray()).toEqual(r187("ref.field"));
  }
  expect(first.native.source.wrapS).toBe("repeat");
  expect(third.native.source.wrapS).toBe("clamp-to-edge");
  first.image.data[0] = 42;
  first.needsUpdate = true;
  expect(third.image.data[0]).toBe(42);
  expect(json.images[0].url.data[0]).toBe(127);
  release(result);
});

it("resolves shared animation references and evaluates the parsed transform tracks", () => {
  const r187 = recording.inOrder("resolves shared animation references");

  const json = fixture(),
    result = new ObjectLoader().parse(json);
  const clip = result.animations[0];
  expect(clip).toBe(result.children[0].animations[0]);
  expect(clip.tracks[0]).toBeInstanceOf(VectorKeyframeTrack);
  expect(clip.toJSON()).toEqual(r187("toJSON"));
  expect(AnimationClip.toJSON(clip)).toEqual(json.animations[0]);
  expect(KeyframeTrack.toJSON(clip.tracks[1])).toEqual(
    json.animations[0].tracks[1],
  );
  const mixer = new AnimationMixer(result);
  mixer.clipAction("slide").play();
  for (const delta of [0.125, 1, 0.8, 0.5]) {
    mixer.update(delta);
    for (const key of ["position", "scale", "quaternion"]) {
      const values = r187("values");
      result[key]
        .toArray()
        .forEach((v, i) => expect(v).toBeCloseTo(values[i], 5));
    }
  }
  mixer.stopAllAction();
  release(result);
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
  const r187 = recording.inOrder("reads legacy sparse keys and frame units");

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
  const loader = new AnimationLoader();
  const [actual] = await loader.loadAsync(
    "data:application/json," + encodeURIComponent(JSON.stringify(data)),
  );
  expect(actual.toJSON()).toEqual(r187("toJSON"));
  expect(actual.duration).toBe(0.75);
  expect(AnimationClip.parse(actual.toJSON()).toJSON()).toEqual(
    r187("reference.toJSON"),
  );
});

it("rejects missing or duplicate references, unsupported sampling, malformed bytes and unsupported tracks", () => {
  const loader = new ObjectLoader();
  for (const change of [
    (d) => (d.images[0].url = "external.png"),
    (d) => (d.images[0].url.data[0] = 256),
    (d) => (d.images[0].url.width = 4),
    (d) => (d.images[0].url.type = "Float32Array"),
    (d) => (d.textures[0].type = 1015),
    (d) => (d.textures[0].channel = 1),
    (d) => (d.textures[0].image = "missing"),
    (d) => d.textures.push(d.textures[0]),
    (d) => (d.materials[1].map = "missing"),
    (d) => (d.materials[0].normalMap = d.textures[0].uuid),
    (d) => (d.object.animations = ["missing"]),
    (d) => (d.animations[0].tracks[0].type = "string"),
    (d) => (d.animations[0].tracks[0].interpolation = 2302),
    (d) => d.animations[0].tracks[0].values.pop(),
    (d) => d.animations.push(d.animations[0]),
  ]) {
    const json = fixture();
    change(json);
    expect(() => loader.parse(json)).toThrow();
  }
});

it("roundtrips a textured animated hierarchy and matches the r187 JSON after live edits", () => {
  const source = fixture();
  const result = new ObjectLoader().parse(source);
  function edit(root) {
    root.animations[0].name = "slideEdited";
    root.animations[0].tracks[0].values[3] = 12;
    root.children[1].position.set(3, 4, 5);
    root.children[0].material.map.offset.set(0.375, 0.125);
    root.children[0].material.map.image.data[1] = 51;
    root.updateMatrixWorld(true);
    return JSON.parse(JSON.stringify(root.toJSON()));
  }
  const json = edit(result);
  expect(json).toEqual(recording("edited group"));
  expect(json.images).toHaveLength(1);
  expect(json.textures).toHaveLength(2);
  expect(json.animations).toHaveLength(1);
  expect(json.geometries).toHaveLength(1);
  expect(json.materials).toHaveLength(3);
  expect(json.animations[0].uuid).toBe(source.animations[0].uuid);
  const read = new ObjectLoader().parse(json);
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
  release(result);
});
