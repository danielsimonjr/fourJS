import { describe, expect, it } from "vitest";
import { BufferGeometry } from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { Mesh } from "fourJS/render";
import { Group, MorphWeights } from "fourJS/scene";
import { sceneAnimations } from "../../examples/editor/model-animation.js";
import { object } from "../../examples/editor/project.js";
import type { Keyframe } from "../../examples/editor/types.js";

function animated(root: Group, length: number) {
  const item = object("Group", [0, 0, 0]);
  const node = new Group();
  node.metadata.editorId = item.id;
  root.add(node);
  const frames = Array.from({ length }, (_, time): Keyframe => ({
    time,
    position: [time, 0, 0],
    rotation: [0, time, 0],
    scale: [1, 1, 1 + (time % 2)],
    interpolation: time ? { position: "step" } : undefined,
  }));
  item.keyframes = frames;
  return { item, frames, node };
}

describe("mixed interpolation export limits", () => {
  it("counts coincident jumps once and includes implicit timeline boundaries", () => {
    const root = new Group();
    const { item, frames } = animated(root, 1001);
    for (const key of frames)
      if (key.time)
        key.interpolation = {
          position: "step",
          rotation: "step",
          scale: "step",
        };
    const { clip } = sceneAnimations(root, [item])[0];
    expect(clip.tracks.length).toBeGreaterThan(0);
    for (const track of clip.tracks) expect(track.times).toHaveLength(2000);
    for (const key of frames) key.time++;
    expect(() => sceneAnimations(root, [item])).toThrow(/2,000 keys/);
  });

  it("rejects disjoint channel jumps even when each track fits separately", () => {
    const root = new Group();
    const { item, frames } = animated(root, 1002);
    for (const key of frames)
      key.interpolation =
        key.time % 2 ? { position: "step" } : { scale: "step" };
    expect(() => sceneAnimations(root, [item], [], true)).toThrow(/2,000 keys/);
  });

  it("counts extra packed samples but writes uniform component tracks directly in Object JSON", () => {
    const root = new Group();
    const { item, frames } = animated(root, 1001);
    for (const frame of frames) {
      frame.interpolation = { position: [0] };
      frame.position[1] = 2 * frame.time;
    }
    expect(() => sceneAnimations(root, [item])).toThrow(/2,000 keys/);
    const { clip } = sceneAnimations(root, [item], [], true)[0];
    expect(
      clip.tracks.find((t) => t.path.endsWith(".position.x"))?.interpolation,
    ).toBe("step");
    expect(
      clip.tracks.find((t) => t.path.endsWith(".position.y"))?.interpolation,
    ).toBe("linear");
    expect(clip.tracks.length).toBeGreaterThan(0);
    for (const track of clip.tracks) expect(track.times.length).toBe(1001);
  });

  it("bounds mixed quaternion refinement by key count and timestamp precision", () => {
    const root = new Group();
    const { item, frames } = animated(root, 2);
    frames[0].interpolation = { rotation: [0] };
    frames[1].rotation = [0, 36000, 36000];
    expect(() => sceneAnimations(root, [item])).toThrow(/2,000 keys/);
    frames[0].time = 1;
    frames[1].time = 1 + 2 ** -23;
    frames[1].rotation = [0, 45, 90];
    expect(() => sceneAnimations(root, [item])).toThrow(/precision/);
    expect(sceneAnimations(root, [item], [], true)).toHaveLength(1);
  });

  it("charges cut endpoints across repeated clips and leaves uniform tracks alone", () => {
    const root = new Group();
    const { item, frames } = animated(root, 502);
    const ranges = ["First", "Second"].map((name) => ({
      name,
      start: 0,
      end: 501,
    }));
    expect(() => sceneAnimations(root, [item], ranges)).toThrow(/2,000 keys/);
    frames[0].interpolation = { position: "step" };
    expect(sceneAnimations(root, [item], ranges)).toHaveLength(2);
  });

  it("bounds generated keys across the whole scene", () => {
    const root = new Group();
    const items = Array.from({ length: 10 }, () => animated(root, 1001).item);
    expect(sceneAnimations(root, items)[0].clip.tracks).toHaveLength(30);
    items.push(animated(root, 1).item);
    expect(() => sceneAnimations(root, items)).toThrow(/20,000 project keys/);
  });

  it("ignores unchanged held values, including the bind weight on transform-only keys", () => {
    const root = new Group();
    const { item, node, frames } = animated(root, 2000);
    const geometry = new BufferGeometry({
      positions: new Float32Array(9),
      positions1: new Float32Array(9),
    });
    const material = new StandardMaterial();
    const mesh = new Mesh(geometry, material);
    mesh.addComponent(new MorphWeights([0.25], ["Lift"]));
    node.add(mesh);
    try {
      for (const key of frames) {
        if (key.time) key.interpolation = { position: "step", weights: "step" };
        key.position = [key.time === 0 ? 0 : 1, 0, 0];
        if (key.time % 2) key.weights = [0.25];
      }
      const { clip } = sceneAnimations(root, [item])[0];
      expect(clip.tracks.length).toBeGreaterThan(0);
      for (const track of clip.tracks) expect(track.times).toHaveLength(2000);
      frames.at(-1)!.weights = [1];
      expect(() => sceneAnimations(root, [item])).toThrow(/2,000 keys/);
    } finally {
      material.dispose();
      geometry.dispose();
      mesh.dispose();
    }
  });
});
