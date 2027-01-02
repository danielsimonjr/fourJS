import { SceneEditorSession } from "fourJS/ui/editor";
import { hierarchy } from "../../examples/editor/hierarchy.js";
import { layerBaker } from "../../examples/editor/bake-layers.js";
import { Group } from "fourJS/scene";
import {
  clipSampler,
  updateLayers,
  relinkLayers,
} from "../../examples/editor/clip-layers.js";
import { sceneAnimations } from "../../examples/editor/model-animation.js";
import { describe, expect, it } from "vitest";
import {
  drawClip,
  markerTime,
  reorderClip,
  splitClip,
  firstTime,
  playbackFrame,
  playbackRange,
  saveClip,
  videoDuration,
} from "../../examples/editor/clip-playback.js";
import {
  keyed,
  pose,
  addLocalRotation,
  rotationQuaternion,
} from "../../examples/editor/motion.js";
import { load, object, save } from "../../examples/editor/project.js";
import {
  initialSettings,
  type ClipLayer,
  type ClipRange,
  type EditorSettings,
  type Item,
} from "../../examples/editor/types.js";

const take = { name: "Walk", start: 2, end: 5 };
const settings = { ...initialSettings, clips: [take], activeClip: take.name };

describe("named editor clips", () => {
  it("adds and renames a range without mutating prior revisions or reordering clips", () => {
    const added = saveClip(
      settings,
      { name: "  Jump  ", start: 5, end: 9 },
      false,
    );
    expect(added.activeClip).toBe("Jump");
    expect(settings.clips).toEqual([take]);
    const edits = saveClip(
      { ...settings, ...added, activeClip: "Walk" },
      { ...take, name: "Run", start: 1 },
      true,
    );
    expect(edits.activeClip).toBe("Run");
    expect(edits.clips.map((clip) => clip.name)).toEqual(["Run", "Jump"]);
    expect(added.clips[0]).toEqual(take);
    const scene = load(
      save({ name: "Motion", items: [], settings: { ...settings, ...edits } }),
    );
    expect(playbackRange(scene.settings!)).toEqual(edits.clips[0]);
    expect(playbackRange({ ...settings, activeClip: undefined })).toEqual({
      name: "",
      start: 0,
      end: initialSettings.duration,
    });
  });

  it("rejects invalid drafts before committing history and permits edits at capacity", () => {
    for (const patch of [
      { name: " " },
      { name: "x".repeat(129) },
      { start: -1 },
      { start: 5 },
      { end: 11 },
      { end: Number.NaN },
    ])
      expect(() => saveClip(settings, { ...take, ...patch }, true)).toThrow();
    expect(() => saveClip(settings, take, false)).toThrow(/unique/);
    const full = {
      ...settings,
      clips: [
        take,
        ...Array.from({ length: 63 }, (_, i) => ({ ...take, name: String(i) })),
      ],
    };
    expect(() => saveClip(full, { ...take, name: "More" }, false)).toThrow(
      /64/,
    );
    expect(() => saveClip(full, { ...take, name: "0" }, true)).toThrow(
      /unique/,
    );
    expect(saveClip(full, { ...take, name: "More" }, true).clips).toHaveLength(
      64,
    );
  });

  it("evaluates absolute poses across a clip and keeps script deltas positive over wraps", () => {
    const a = keyed(object("Box", [0, 0, 0]), 0);
    const b = keyed({ ...a, position: [10, 0, 0] }, 10);
    const fast = { ...settings, timeScale: 2 };
    expect(firstTime(fast)).toBe(2);
    const frames = [0, 1, 1.5, 1.75].map((seconds) =>
      playbackFrame(fast, seconds),
    );
    expect(frames.map((f) => f.elapsed)).toEqual([0, 2, 3, 3.5]);
    expect(frames.map((f) => pose(b, f.time).position[0])).toEqual([
      2, 4, 2, 2.5,
    ]);
    expect(playbackFrame(fast, 0.75, 4).time).toBe(2.5);
    expect(playbackFrame({ ...fast, loop: false }, 3, 4)).toEqual({
      time: 5,
      elapsed: 3,
      done: true,
    });
    expect(playbackFrame(fast, 0, 5).time).toBe(2);
    expect(videoDuration(fast)).toBe(1.5);
  });

  it("plays backward from the upper endpoint, holds zero speed and clamps non-looping video", () => {
    const reverse = { ...settings, timeScale: -0.5 };
    expect(firstTime(reverse)).toBe(5);
    expect(playbackFrame(reverse, 1, 3)).toEqual({
      time: 2.5,
      elapsed: 2.5,
      done: false,
    });
    expect(playbackFrame(reverse, 2, 3)).toEqual({
      time: 5,
      elapsed: 3,
      done: false,
    });
    expect(playbackFrame(reverse, 0, 2).time).toBe(5);
    expect(playbackFrame({ ...reverse, loop: false }, 10)).toEqual({
      time: 2,
      elapsed: 3,
      done: true,
    });
    expect(videoDuration(reverse)).toBe(6);
    const still = { ...settings, timeScale: 0 };
    expect(playbackFrame(still, 10, 5)).toEqual({
      time: 5,
      elapsed: 0,
      done: false,
    });
    expect(videoDuration(still)).toBe(3);
  });

  it("retains exact imported sub-millisecond boundaries and wraps fractional cycles", () => {
    const precise = {
      ...settings,
      clips: [{ ...take, start: 0.20001, end: 0.80001 }],
    };
    expect(playbackFrame(precise, 0.6).time).toBeCloseTo(0.20001, 10);
    expect(playbackFrame({ ...precise, loop: false }, 0.6).done).toBe(true);
    const track = keyed(object("Box", [0, 0, 0]), firstTime(precise), true);
    expect(track.keyframes![0].time).toBe(0.20001);
    expect(videoDuration(precise)).toBe(0.6);
    expect(videoDuration({ ...precise, timeScale: 10 })).toBe(0.06);
  });

  it("preserves full timeline playback and the video duration limit", () => {
    expect(playbackFrame(initialSettings, 12)).toEqual({
      time: 2,
      elapsed: 12,
      done: false,
    });
    expect(playbackFrame(initialSettings, 1, 4).time).toBe(5);
    expect(videoDuration({ ...initialSettings, duration: 3600 })).toBe(600);
  });
});

describe("editing clip ranges", () => {
  it("draws either way on the full timeline and retains sub-millisecond boundaries", () => {
    const end = 2.900025;
    const first = drawClip(initialSettings, end, 0.01);
    expect(first.clips).toEqual([{ name: "Clip 1", start: 0.01, end }]);
    expect(first.activeClip).toBe("Clip 1");
    const second = drawClip({ ...initialSettings, ...first }, 1, 4);
    expect(second.activeClip).toBe("Clip 2");
    expect(second.clips[0]).toBe(first.clips[0]);
    for (const [a, b] of [
      [2, 2],
      [-1, 2],
      [3, 11],
      [NaN, 2],
    ])
      expect(() => drawClip(settings, a, b)).toThrow();
  });
  it("snaps to the closest key or range and bounds free placement to the project", () => {
    const precise = { ...settings, duration: 5.001123 };
    const keys = [{ time: 2.000035 }, { time: 3.625023 }, { time: 8 }];
    expect(markerTime(precise, 2.00004, 0.05, keys)).toBe(2.000035);
    expect(markerTime(precise, 2.00001, 0.05, keys)).toBe(2);
    expect(markerTime(precise, 3.62, 0.05, keys)).toBe(3.625023);
    expect(markerTime(precise, 3.6204, 0, keys)).toBe(3.62);
    expect(markerTime(precise, -3, 0, keys)).toBe(0);
    expect(markerTime(precise, 8, 0.02, keys)).toBe(precise.duration);
    expect(() => markerTime(precise, Infinity, 0)).toThrow();
  });
  it("splits exactly in playback order without changing adjacent clips", () => {
    const before = { name: "Walk 2", start: 0, end: 3 };
    const after = { name: "Turn", start: 4, end: 7 };
    const project = { ...settings, clips: [before, take, after] };
    const time = 3.142857;
    const halves = splitClip(project, time);
    expect(halves.clips).toEqual([
      before,
      { ...take, end: time },
      { ...take, name: "Walk 3", start: time },
      after,
    ]);
    expect(halves.activeClip).toBe("Walk 3");
    expect(firstTime({ ...project, ...halves })).toBe(time);
    expect(project.clips).toEqual([before, take, after]);
    const reverse = { ...project, timeScale: -1 };
    const previous = splitClip(reverse, time);
    expect(previous.activeClip).toBe("Walk");
    expect(firstTime({ ...reverse, ...previous })).toBe(time);
    const loaded = load(
      save({ name: "Split", items: [], settings: { ...project, ...halves } }),
    );
    expect(loaded.settings?.clips).toEqual(halves.clips);
  });
  it("reorders exports independently from absolute range timing", () => {
    const split = splitClip(settings, 4);
    const project = { ...settings, ...split };
    const up = reorderClip(project, -1);
    expect(up.clips.map((c) => c.name)).toEqual(["Walk 2", "Walk"]);
    expect(firstTime({ ...project, ...up })).toBe(4);
    expect(reorderClip({ ...project, ...up }, 1)).toEqual({
      clips: split.clips,
    });
    expect(() => reorderClip(project, 1)).toThrow();
    expect(() => reorderClip(initialSettings, 1)).toThrow();
  });
  it("rejects empty cuts and full projects and avoids breaking Unicode in generated names", () => {
    for (const time of [0, 2, 5, NaN])
      expect(() => splitClip(settings, time)).toThrow();
    expect(() => splitClip(initialSettings, 1)).toThrow();
    const full = {
      ...settings,
      clips: [
        take,
        ...Array.from({ length: 63 }, (_, i) => ({ ...take, name: String(i) })),
      ],
    };
    expect(() => splitClip(full, 3)).toThrow(/64/);
    expect(() => drawClip(full, 1, 2)).toThrow(/64/);
    const text = "x".repeat(125) + "🎨";
    const named = {
      ...settings,
      clips: [{ ...take, name: text }],
      activeClip: text,
    };
    expect(splitClip(named, 3).activeClip).toBe("x".repeat(125) + " 2");
  });
});

describe("ordered clip layers", () => {
  const source = { name: "Leap", start: 6, end: 10 };
  const layer = {
    source: source.name,
    from: 0,
    to: 1,
    startWeight: 0.5,
    endWeight: 0.5,
  };
  const raw = {
    ...settings,
    clips: [
      take,
      source,
      { name: "Rest", start: 0, end: 1 },
      { name: "Spin", start: 5, end: 7 },
    ],
  };
  function project(layers: ClipLayer[] = [layer]): EditorSettings {
    return { ...raw, ...updateLayers(raw, layers) };
  }
  const item = keyed(
    { ...keyed(object("Box", [0, 0, 0]), 0), position: [10, 0, 0] },
    10,
  );

  it("synchronizes independent clip lengths, handles reverse playback and uses normalized weights", () => {
    const scene = {
      ...project([{ ...layer, startWeight: 0, endWeight: 1 }]),
      timeScale: -1,
    };
    const sample = clipSampler(scene);
    expect(sample(item, 2).position[0]).toBe(2);
    expect(sample(item, 5).position[0]).toBe(10);
    expect(sample(item, playbackFrame(scene, 1.5).time).position[0]).toBe(5.75);
    expect(sample(item, playbackFrame(scene, 3).time).position[0]).toBe(10);
    const stopped = clipSampler(
      project([
        { ...layer, from: 0.25, to: 0.25, startWeight: 1, endWeight: 1 },
      ]),
    );
    expect([2, 3, 5].map((t) => stopped(item, t).position[0])).toEqual([
      7, 7, 7,
    ]);
    const untouched = object("Group", [3, 1, 0]);
    expect(sample(untouched, 5)).toBe(untouched);
    expect(clipSampler({ ...scene, activeClip: undefined })).toBe(pose);
    expect(clipSampler(raw)).toBe(pose);
    const muted = { ...scene, ...updateLayers(scene, [layer], true) };
    expect(clipSampler(muted)).toBe(pose);
    expect(clipSampler({ ...muted, ...updateLayers(muted, []) })).toBe(pose);
    expect(item.position[0]).toBe(10);
    expect(item.keyframes).toHaveLength(2);
  });

  it("composes layers top to bottom without following indirect references", () => {
    const other = { ...layer, source: "Rest" };
    const spin = { ...layer, source: "Spin" };
    const a = project([layer, other, spin]);
    const b = project([other, layer, spin]);
    expect(clipSampler(a)(item, 2).position[0]).toBe(3.5);
    expect(clipSampler(b)(item, 2).position[0]).toBe(4.25);
    const reciprocal = {
      ...a,
      ...updateLayers({ ...a, activeClip: source.name }, [
        { ...layer, source: take.name },
      ]),
    };
    const loaded = load(
      save({ name: "Cycles", items: [item], settings: reciprocal }),
    );
    expect(loaded.settings!.clips).toEqual(reciprocal.clips);
    expect(clipSampler(loaded.settings!)(item, 2).position[0]).toBe(3.5);
    expect(
      clipSampler({ ...loaded.settings!, activeClip: "Leap" })(item, 6)
        .position[0],
    ).toBe(4);
  });

  it("mixes linear appearance, local transforms and morphs while respecting visibility and shortest arcs", () => {
    const mesh = object("Mesh", [0, 0, 0]);
    mesh.mesh = {
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      morphs: [
        { name: "Lift", weight: 0.2, positions: [0, 0, 0, 1, 0, 0, 0, 2, 0] },
      ],
    };
    mesh.keyframes = [2, 5, 6, 10].map((time) => {
      const first = time < 6;
      return {
        time,
        position: [0, time, 0],
        rotation: [0, 0, first ? 170 : -170],
        scale: [1, first ? 2 : 4, 5],
        appearance: {
          visible: first,
          opacity: first ? 1 : 0,
          color: first ? [1, 0, 0] : [0, 0, 1],
        },
        ...(!first && { weights: [1] }),
      };
    });
    const mixed = clipSampler(project())(mesh, 2);
    expect(mixed.position).toEqual([0, 4, 0]);
    expect(Math.abs(mixed.rotation[2])).toBeCloseTo(180);
    expect(mixed.scale).toEqual([1, 3, 5]);
    expect(mixed.sampledAppearance?.rgb).toEqual([0.5, 0, 0.5]);
    expect(mixed.color).toBe("#bc00bc");
    expect(mixed.visible).toBe(false);
    expect(
      clipSampler(project([{ ...layer, startWeight: 0.49 }]))(mesh, 2).visible,
    ).toBe(true);
    expect(mixed.opacity).toBe(0.5);
    expect(mixed.sampledWeights![0]).toBeCloseTo(0.6);
    expect(mixed.mesh).toBe(mesh.mesh);
    expect(mesh.mesh.morphs![0].weight).toBe(0.2);
    expect(mesh.sampledAppearance).toBeUndefined();
  });

  it("slices both source phase and fade, preserving both halves and a muted state", () => {
    const scene = project([
      { ...layer, from: 1, to: 0, startWeight: 0.25, endWeight: 1 },
    ]);
    const samplers = [false, true].map((muted) => {
      const original = muted
        ? { ...scene, ...updateLayers(scene, scene.clips![0].layers!, true) }
        : scene;
      const divided = { ...original, ...splitClip(original, 3) };
      const left = clipSampler({ ...divided, activeClip: take.name });
      const right = clipSampler(divided);
      for (const t of [2, 2.5, 3, 4, 5])
        expect((t < 3 ? left : right)(item, t).position[0]).toBeCloseTo(
          clipSampler(original)(item, t).position[0],
          12,
        );
      expect(right(item, 3).position).toEqual(left(item, 3).position);
      return divided.clips[1];
    });
    expect(samplers[1].layersMuted).toBe(true);
    expect(samplers[1].layers).toEqual(samplers[0].layers);
  });

  it("restricts a layer to a stable object ID through saving, splitting and deletion", () => {
    const selected = { ...layer, targetId: item.id };
    const configured = project([selected]);
    const other = { ...item, id: "another" };
    const loaded = load(
      save({ name: "Selection", items: [item], settings: configured }),
    );
    const sample = clipSampler(loaded.settings!);
    expect(sample(item, 2).position[0]).toBeCloseTo(4);
    expect(sample(other, 2).position[0]).toBeCloseTo(2);
    const missing = load(
      save({ name: "Deleted", items: [other], settings: configured }),
    );
    expect(clipSampler(missing.settings!)(other, 2).position[0]).toBeCloseTo(2);
    const divided = splitClip(configured, 3);
    expect(
      divided.clips
        .slice(0, 2)
        .every((c) => c.layers?.[0].targetId === item.id),
    ).toBe(true);
  });

  it("combines explicit roots and their current descendants once, including unkeyed nested groups", () => {
    const rig = object("Group", [0, 0, 0]);
    const arm = { ...object("Group", [0, 0, 0]), parentId: rig.id };
    const hand = { ...item, id: "hand", parentId: arm.id };
    const leg = { ...item, id: "leg", parentId: rig.id };
    const other = { ...item, id: "other" };
    const roots = [rig.id, arm.id, leg.id, item.id, "deleted"];
    const scene = project([
      { ...layer, targetIds: roots, includeDescendants: true, additive: true },
    ]);
    const restored = load(
      save({
        name: "Rig",
        items: [hand, leg, arm, other, rig, item],
        settings: scene,
      }),
    );
    const mixed = clipSampler(restored.settings!, restored.items);
    expect(mixed(hand, 5).position[0]).toBeCloseTo(7);
    expect(mixed(leg, 5).position[0]).toBeCloseTo(7);
    expect(mixed(item, 5).position[0]).toBeCloseTo(7);
    expect(mixed(other, 5).position[0]).toBe(5);
    const direct = clipSampler(
      project([{ ...layer, targetIds: roots }]),
      restored.items,
    );
    expect(direct(hand, 2).position[0]).toBe(2);
    expect(direct(leg, 2).position[0]).toBe(4);
    const trimmed = saveClip(scene, { ...take, start: 2.5, end: 4.8 }, true);
    const split = splitClip({ ...scene, ...trimmed }, 3.5);
    for (const part of split.clips.slice(0, 2)) {
      expect(part.layers![0].targetIds).toEqual(roots);
      expect(part.layers![0].includeDescendants).toBe(true);
      const time = (part.start + part.end) / 2;
      const expected = clipSampler({ ...scene, ...trimmed }, restored.items)(
        hand,
        time,
      );
      expect(
        clipSampler(
          { ...scene, ...split, activeClip: part.name },
          restored.items,
        )(hand, time).position[0],
      ).toBeCloseTo(expected.position[0]);
    }
    const removed = load(
      save({ name: "Stale", items: [other], settings: scene }),
    );
    expect(
      clipSampler(removed.settings!, removed.items)(other, 5).position[0],
    ).toBe(5);
    expect(removed.settings!.clips![0].layers![0].targetIds).toEqual(roots);
  });

  it("resolves subtree edits and restores explicit masks through replacement, cloning and undo", () => {
    const root = object("Group", [0, 0, 0]);
    const child = { ...item, id: "child", parentId: root.id };
    const session = new SceneEditorSession<Item, EditorSettings>({
      name: "Parents",
      items: [root, child, item],
      settings: project([
        { ...layer, targetIds: [root.id, item.id], includeDescendants: true },
      ]),
    });
    const edit = hierarchy(session, () => {});
    const sample = (id: string) => {
      const target = session.items.find((it) => it.id === id)!;
      return clipSampler(session.settings!, session.items)(target, 2)
        .position[0];
    };
    const ids = () => session.settings!.clips![0].layers![0].targetIds;
    try {
      expect(sample(child.id)).toBe(4);
      edit.reparent(child);
      expect(sample(child.id)).toBe(2);
      expect(sample(item.id)).toBe(4);
      session.undo();
      expect(sample(child.id)).toBe(4);
      session.redo();
      expect(sample(child.id)).toBe(2);
      session.undo();
      edit.select(item.id);
      edit.duplicate();
      const copy = session.selected!;
      // A duplicate of an explicit root starts outside that mask.
      expect(sample(copy.id)).toBeCloseTo(pose(copy, 2).position[0]);
      edit.select(child.id);
      edit.copy();
      edit.paste();
      const nested = session.selected!;
      // A copy still inside a targeted subtree inherits its membership.
      expect(sample(nested.id)).toBeCloseTo(pose(nested, 2).position[0] + 2);
      edit.select(root.id);
      edit.regenerate();
      const id = session.selected!.id;
      expect(ids()).toEqual([id, item.id]);
      expect(sample(child.id)).toBe(4);
      session.undo();
      expect(ids()).toEqual([root.id, item.id]);
      expect(sample(child.id)).toBe(4);
      edit.select(root.id);
      edit.remove();
      expect(ids()).toEqual([root.id, item.id]);
      expect(sample(item.id)).toBe(4);
      expect(sample(copy.id)).toBeCloseTo(pose(copy, 2).position[0]);
      session.undo();
      expect(sample(child.id)).toBe(4);
      session.configure(
        project([{ ...layer, targetId: root.id, includeDescendants: true }]),
      );
      edit.select(root.id);
      edit.regenerate();
      expect(session.settings!.clips![0].layers![0].targetId).toBe(
        session.selected!.id,
      );
      expect(sample(child.id)).toBe(4);
    } finally {
      session.dispose();
    }
  });

  it("bounds explicit masks at 256 IDs and snapshots the decoded targets", () => {
    const targetIds = Array.from({ length: 256 }, (_, i) => "id" + i);
    const scene = project([{ ...layer, targetIds }]);
    const restored = load(
      save({ name: "Maximum", items: [item], settings: scene }),
    );
    targetIds[0] = "moved";
    expect(restored.settings!.clips![0].layers![0].targetIds?.[0]).toBe("id0");
    expect(() =>
      project([{ ...layer, targetIds: [...targetIds, "extra"] }]),
    ).toThrow(/256/);
    expect(() => project([{ ...layer, targetIds: ["one", "one"] }])).toThrow();
  });

  it("adds local motion against a fixed source reference across trims and splits", () => {
    const entry: ClipLayer = {
      ...layer,
      additive: true,
      from: 1,
      to: 0,
      targetId: item.id,
    };
    const initial = project([entry]);
    const roundtrip = load(
      save({ name: "Offset", items: [item], settings: initial }),
    ).settings!;
    const sample = clipSampler(roundtrip);
    expect(sample(item, 2).position[0]).toBeCloseTo(4);
    expect(sample(item, 3.5).position[0]).toBeCloseTo(4.5);
    expect(sample(item, 5).position[0]).toBeCloseTo(5);
    const right = clipSampler({ ...roundtrip, ...splitClip(roundtrip, 3) });
    expect(right(item, 3.5).position[0]).toBeCloseTo(4.5);
    const authored = {
      ...item,
      keyframes: [2, 6, 10].map((time, i) => ({
        time,
        position: item.position,
        scale: [i === 1 ? 10 : 1, 1, 1] as [number, number, number],
        rotation: item.rotation,
        appearance: { visible: i !== 2, opacity: i === 2 ? 0 : 1 },
      })),
    };
    const result = sample(authored, 2);
    expect(result.scale[0]).toBe(0.001);
    expect(result.visible).toBe(true);
    expect(result.opacity).toBe(1);
  });

  it.each([360, -360, 720])(
    "preserves signed Euler winding for a %i degree additive turn",
    (turn) => {
      const spin = {
        ...item,
        keyframes: [2, 5, 6, 10].map((time) => ({
          time,
          position: item.position,
          rotation: [0, 0, time === 10 ? turn : 0] as [number, number, number],
          scale: item.scale,
        })),
      };
      const sample = clipSampler(project([{ ...layer, additive: true }]));
      for (const phase of [0, 0.49999, 0.5, 0.50001, 1]) {
        expect(sample(spin, 2 + 3 * phase).rotation[2]).toBeCloseTo(
          (turn * phase) / 2,
          6,
        );
      }
      const reversed = clipSampler(
        project([{ ...layer, additive: true, from: 1, to: 0 }]),
      );
      expect(reversed(spin, 2).rotation[2]).toBeCloseTo(turn / 2, 6);
      expect(reversed(spin, 5).rotation[2]).toBe(0);
      expect(
        Math.abs(addLocalRotation([36000, 0, 0], [0, 0, 0], [180, 0, 0], 1)[0]),
      ).toBeLessThanOrEqual(36000);
    },
  );
  it("composes a local rotation after the base and uses the short arc across 180 degrees", () => {
    const angles = addLocalRotation([90, 0, 0], [0, 170, 0], [0, -170, 0], 0.5);
    const expected = rotationQuaternion([90, 0, 0]).multiply(
      rotationQuaternion([0, 10, 0]),
    );
    expect(Math.abs(rotationQuaternion(angles).dot(expected))).toBeCloseTo(
      1,
      7,
    );
    expect(addLocalRotation([0, 720, 0], [1, 2, 3], [1, 2, 3], 1)).toEqual([
      0, 720, 0,
    ]);
  });

  it("keeps layer references intact across edits and drops only removed sources", () => {
    const a = project([layer, { ...layer, source: "Rest" }]);
    const changed = saveClip(
      { ...a, activeClip: source.name },
      { ...source, name: "Jump" },
      true,
    );
    expect(changed.clips[0].layers![0].source).toBe("Jump");
    expect(a.clips![0].layers![0].source).toBe("Leap");
    const after = relinkLayers(
      changed.clips.filter((c) => c.name !== "Jump"),
      "Jump",
    );
    expect(after[0].layers).toEqual([{ ...layer, source: "Rest" }]);
    expect(relinkLayers(after, "Rest")[0]).toEqual(take);
    expect(saveClip(a, { ...take, end: 4 }, true).clips[0].layers).toBe(
      a.clips![0].layers,
    );
  });

  it("exports only the underlying keyed ranges, even when a layer fully replaces the visible pose", () => {
    const scene = project([{ ...layer, startWeight: 1, endWeight: 1 }]);
    const root = new Group(),
      node = new Group();
    node.metadata.editorId = item.id;
    root.add(node);
    const { clip } = sceneAnimations(root, [item], scene.clips)[0];
    const motion = clip.tracks.find((entry) =>
      entry.path.endsWith(".position"),
    )!;
    expect(motion.times).toEqual([0, 3]);
    expect(motion.values.map((v) => (v as { x: number }).x)).toEqual([2, 5]);
    expect(clipSampler(scene)(item, 2).position[0]).toBe(6);
  });

  it("bakes targeted channels only and keeps hidden subtrees and muted layers out of the mix", () => {
    const root = new Group();
    const others = [
      { ...item, id: "unmatched" },
      { ...item, id: "hidden" },
    ];
    const items = [item, ...others];
    for (const target of items) {
      const parent = new Group(),
        node = new Group();
      parent.visible = target.id !== "hidden";
      node.metadata.editorId = target.id;
      parent.add(node);
      root.add(parent);
    }
    const { clips } = project([{ ...layer, targetId: item.id }]);
    const positions = (ranges = clips) =>
      sceneAnimations(root, items, ranges, false, true)[0]
        .clip.tracks.filter((t) => t.path.endsWith(".position"))
        .map((t) => t.values.map((v) => (v as { x: number }).x));
    expect(positions()).toEqual([
      [4, 7.5],
      [2, 5],
    ]);
    expect(positions(clips!.map((c) => ({ ...c, layersMuted: true })))).toEqual(
      [
        [2, 5],
        [2, 5],
      ],
    );
    expect(
      positions(project([{ ...layer, startWeight: 0, endWeight: 0 }]).clips),
    ).toEqual([
      [2, 5],
      [2, 5],
    ]);
    expect(() => sceneAnimations(root, items, clips, true, true)).toThrow(
      /GLB/,
    );
  });

  it("keeps only the forward hold that actually jumps and samples other axes in motion", () => {
    const held = { ...item };
    held.keyframes = [2, 5, 6, 8, 10].map((time) => ({
      time,
      position: [time, time < 10 ? 0 : 1, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      interpolation: { position: [1] },
    }));
    const scene = project([{ ...layer, startWeight: 1, endWeight: 1 }]);
    const keys = layerBaker(scene.clips!)(held, scene.clips![0])!;
    expect(keys).toHaveLength(4);
    expect(keys[1].time).toBe(1.5);
    expect(keys[2].time).toBeLessThan(3);
    expect(keys[2].position[0]).toBeLessThan(10);
    expect(keys[2].position[1]).toBe(0);
    expect(keys[3].position).toEqual([10, 1, 0]);
  });

  it("bakes the explicit set, expanding its subtree only when requested", () => {
    const parent = object("Group", [0, 0, 0]);
    const child = { ...item, id: "child", parentId: parent.id };
    const sibling = { ...item, id: "sibling" };
    const objects = [parent, child, item, sibling];
    const root = new Group();
    const group = new Group();
    group.metadata.editorId = parent.id;
    root.add(group);
    for (const obj of [child, item, sibling]) {
      const node = new Group();
      node.metadata.editorId = obj.id;
      (obj === child ? group : root).add(node);
    }
    const positions = (mask: Partial<ClipLayer>) => {
      const scene = project([{ ...layer, ...mask }]);
      return sceneAnimations(root, objects, scene.clips, false, true)[0]
        .clip.tracks.filter((t) => t.path.endsWith(".position"))
        .map((t) => (t.values[0] as { x: number }).x);
    };
    const targetIds = [parent.id, item.id];
    expect(positions({ targetIds })).toEqual([2, 4, 2]);
    expect(positions({ targetIds, includeDescendants: true })).toEqual([
      4, 4, 2,
    ]);
    expect(
      positions({ targetId: parent.id, includeDescendants: true }),
    ).toEqual([4, 2, 2]);
    expect(
      positions({ targetIds: ["missing", "gone"], includeDescendants: true }),
    ).toEqual([2, 2, 2]);
  });

  it("samples curved source motion even when it meets its chord at the midpoint", () => {
    const curve = { ...item };
    curve.keyframes = [2, 5, 6, 10].map((time) => ({
      time,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      ...(time === 6
        ? { tangents: { position: { out: [3, 0, 0] } } }
        : time === 10
          ? { tangents: { position: { in: [3, 0, 0] } } }
          : {}),
    }));
    const scene = project();
    const result = layerBaker(scene.clips!)(curve, scene.clips![0])!;
    expect(result.length).toBeGreaterThan(4);
    const sample = clipSampler(scene);
    for (const time of [0, 0.05, 0.3, 0.75, 1.5, 2.25, 2.99, 3])
      expect(
        pose({ ...curve, keyframes: result }, time).position[0],
      ).toBeCloseTo(sample(curve, 2 + time).position[0], 3);
  });

  it("preserves complete additive turns while fading in a held pose", () => {
    const spin = { ...item };
    spin.keyframes = [2, 5, 6, 10].map((time) => ({
      time,
      position: [0, 0, 0],
      rotation: [0, 0, time === 10 ? 2880 : 0],
      scale: [1, 1, 1],
    }));
    const scene = project([
      {
        ...layer,
        from: 1,
        to: 1,
        startWeight: 0,
        endWeight: 1,
        additive: true,
      },
    ]);
    const result = layerBaker(scene.clips!)(spin, scene.clips![0])!;
    expect(result.length).toBeGreaterThanOrEqual(33);
    const baked = {
      ...spin,
      keyframes: result.map((key) => ({
        ...key,
        interpolation: { rotation: "spherical" as const },
      })),
    };
    const sample = clipSampler(scene);
    for (const time of [0.1, 0.3, 1, 2.3, 2.98])
      expect(
        rotationQuaternion(pose(baked, time).rotation).angleTo(
          rotationQuaternion(sample(spin, 2 + time).rotation),
        ),
      ).toBeLessThan(0.001);
  });

  it("rejects an interior source key rounding onto the trimmed endpoint", () => {
    const close = { ...item };
    close.keyframes = [2, 2.99999999, 3.00000001].map((time) => ({
      time,
      position: [time > 3 ? 100 : 0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }));
    const clips: ClipRange[] = [
      {
        name: "Walk",
        start: 0,
        end: 1,
        layers: [{ ...layer, startWeight: 1, endWeight: 1 }],
      },
      { name: "Leap", start: 2, end: 3 },
    ];
    expect(
      clipSampler({ clips, activeClip: "Walk" })(close, 1).position[0],
    ).toBeCloseTo(50);
    expect(() => layerBaker(clips)(close, clips[0])).toThrow(/timestamps/);
  });

  it("detects additive motion leaving a scale clamp between quarter points", () => {
    const clipped = { ...item };
    clipped.keyframes = [
      [0, 0.2875],
      [1, 25.7875],
      [2, 101],
      [2.5, 100],
      [3, 60],
    ].map(([time, x]) => ({
      time,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [x, 1, 1],
    }));
    const clips: ClipRange[] = [
      {
        name: "Walk",
        start: 0,
        end: 1,
        layers: [
          { ...layer, additive: true as const, from: 0.5, endWeight: 1 },
        ],
      },
      { name: "Leap", start: 2, end: 3 },
    ];
    const sample = clipSampler({ clips, activeClip: "Walk" });
    const baked = {
      ...clipped,
      keyframes: layerBaker(clips)(clipped, clips[0])!,
    };
    expect(sample(clipped, 0.125).scale[0]).toBeCloseTo(0.1);
    for (const t of [0, 0.0625, 0.1, 0.125, 0.148, 0.177, 0.25, 0.5, 0.75, 1])
      expect(pose(baked, t).scale[0]).toBeCloseTo(
        sample(clipped, t).scale[0],
        3,
      );
  });

  it.each([
    ["alone", false],
    ["behind an earlier additive layer", true],
  ])("preserves a scale excursion between the bake probes, %s", (_, held) => {
    const clipped = { ...item };
    clipped.keyframes = [
      [0, 0.001],
      [1, 0.001],
      [2, 2],
      [3, 2.12],
      [4, 1.12],
    ].map(([time, x]) => ({
      time,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [x, 1, 1],
    }));
    const clips: ClipRange[] = [
      {
        name: "Walk",
        start: 0,
        end: 1,
        layers: [
          {
            ...layer,
            from: 0.5,
            startWeight: 0,
            endWeight: 1,
            additive: true,
          },
        ],
      },
      { name: "Leap", start: 2, end: 4 },
      { name: "Hold", start: 5, end: 6 },
    ];
    if (held)
      clips[0].layers!.unshift({
        ...layer,
        source: "Hold",
        startWeight: 1,
        endWeight: 1,
        additive: true,
      });
    const preview = clipSampler({ clips, activeClip: "Walk" });
    const baked = {
      ...clipped,
      keyframes: layerBaker(clips)(clipped, clips[0])!,
    };
    const time = 1 / 16;
    expect(preview(clipped, time).scale[0]).toBeCloseTo(0.00459375, 8);
    expect(pose(baked, time).scale[0]).toBeCloseTo(
      preview(clipped, time).scale[0],
      3,
    );
  });

  it("aborts a bake on collapsed source times or excessive per-object and project counts", () => {
    const near = { ...item };
    near.keyframes = [6, 8, 8.000000001, 10].map((time) => ({
      ...item.keyframes![0],
      time,
    }));
    const scene = project();
    expect(() => layerBaker(scene.clips!)(near, scene.clips![0])).toThrow(
      /timestamps/,
    );
    const spin = { ...item };
    spin.keyframes = [2, 5, 6, 10].map((time) => ({
      time,
      position: [0, 0, 0],
      rotation: [0, 0, time === 10 ? 36000 : 0],
      scale: [1, 1, 1],
    }));
    const root = new Group();
    root.metadata.editorId = item.id;
    const bases = Array.from({ length: 6 }, (_, i) => ({
      ...take,
      name: "base" + i,
      layers: [{ ...layer, additive: true }],
    }));
    expect(() =>
      sceneAnimations(root, [spin], [...bases, source], false, true),
    ).toThrow(/2,000 keys/);
    const many = Array.from({ length: 158 }, (_, i) => {
      const group = new Group();
      group.metadata.editorId = String(i);
      root.add(group);
      return { ...item, id: String(i) };
    });
    const ranges = Array.from({ length: 64 }, (_, i) => ({
      ...take,
      name: "clip" + i,
    }));
    expect(() => sceneAnimations(root, many, ranges, false, true)).toThrow(
      /20,000 project keys/,
    );
  });

  it("rejects malformed, excessive, stale and repeated layers before playback", () => {
    const doc = JSON.parse(
      save({ name: "Unsafe", items: [item], settings: project() }),
    );
    const clip = doc.settings.clips[0];
    expect(() => updateLayers(initialSettings, [layer])).toThrow();
    for (const layers of [
      null,
      [],
      [null],
      [layer, layer],
      {},
      [layer, layer, layer, layer],
      ...[
        { source: take.name },
        { source: "unknown" },
        { from: -1 },
        { to: 1.001 },
        { endWeight: "0" },
        { startWeight: null },
        { to: undefined },
        { targetId: " " },
        { targetId: " box " },
        { targetId: "x".repeat(65) },
        { targetId: false },
        { targetIds: null },
        { targetIds: [] },
        { targetIds: ["one"] },
        { targetIds: ["one", "one"] },
        { targetIds: ["one", " two "] },
        { targetIds: ["one", null] },
        { targetIds: ["one", "x".repeat(65)] },
        { targetIds: Array.from({ length: 257 }, (_, i) => String(i)) },
        { targetIds: ["one", "two"], targetId: "one" },
        { includeDescendants: true },
        { targetId: "one", includeDescendants: false },
        { targetIds: ["one", "two"], includeDescendants: 1 },
        { additive: 1 },
        { additive: false },
        { unknown: true },
      ].map((patch) => [{ ...layer, ...patch }]),
    ]) {
      clip.layers = layers;
      expect(() => load(JSON.stringify(doc))).toThrow();
    }
    clip.layers = [layer];
    clip.layersMuted = 1;
    expect(() => load(JSON.stringify(doc))).toThrow();
    delete clip.layers;
    clip.layersMuted = true;
    expect(() => load(JSON.stringify(doc))).toThrow();
    expect(() => updateLayers(raw, [{ ...layer, from: NaN }])).toThrow();
  });
});
