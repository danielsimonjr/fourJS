import { layerBaker } from "./bake-layers.js";
import {
  vectorCurves,
  exportCurves,
  attachCurves,
} from "./curve-interchange.js";
import { fbxWeightTracks } from "./fbx-weights.js";
import type { FbxAsset } from "fourJS/assets";
import type {
  FbxInstance,
  GltfInstance,
  MeshSceneClip,
  ThreeObjectAsset,
} from "fourJS";
import {
  AnimationClip,
  AnimationTrack,
  booleanAdapter,
  colorAdapter,
  findAnimationNode,
  numberAdapter,
  quaternionAdapter,
  vector3Adapter,
  type AnimationTrackLike,
} from "fourJS/animation";
import { Euler, Quaternion, Vector3 } from "fourJS/math";
import { Mesh, PointCloud } from "fourJS/render";
import { StandardMaterial, UnlitMaterial } from "fourJS/materials";
import { MorphWeights, type Node } from "fourJS/scene";
import {
  appearanceKey,
  held,
  keyTangents,
  outgoing,
  pose,
  previousKeyTime,
  rotationQuaternion,
} from "./motion.js";
import type { ClipRange, Item, Keyframe, KeyModes, Vec } from "./types.js";

const rad = Math.PI / 180;
type Binding = { node: Node; item: Item };

// A clip may begin or end between authored keys. Sample the same interpolation
// as the viewport at both cuts and keep the interior keys exactly as authored.
function clipped(item: Item, range?: ClipRange): Keyframe[] {
  const frames = item.keyframes!;
  if (!range) return frames;
  const { start, end } = range;
  const boundary = (at: number): Keyframe => {
    const sample = pose(item, at);
    const { position, rotation, scale, sampledWeights } = sample;
    return {
      time: at - start,
      position,
      rotation,
      scale,
      weights: sampledWeights,
      ...outgoing(item, at),
      ...keyTangents(item, at),
      ...appearanceKey(sample),
    };
  };
  return [
    boundary(start),
    ...frames
      .filter(({ time }) => time > start && time < end)
      .map((frame) => ({ ...frame, time: frame.time - start })),
    boundary(end),
  ];
}

/** Export named intervals relative to zero, or the full timeline for older projects. */
export function sceneAnimations(
  root: Node,
  items: readonly Item[],
  ranges: readonly ClipRange[] = [],
  byId = false,
  bakeLayers = false,
): MeshSceneClip[] {
  const animated = new Map(
    items
      .filter((item) => item.keyframes?.length)
      .map((item) => [item.id, item]),
  );
  if (!animated.size) return [];
  if (ranges.length > 64)
    throw new Error("A project may have up to 64 animation clips.");
  const bindings: Binding[] = [];
  let interiorKeys = 0;
  const visit = (node: Node) => {
    if (!node.visible && !byId) return;
    const id = node.metadata.editorId;
    const item = typeof id === "string" && animated.get(id);
    if (item) {
      // Count duplicated keys before allocating tracks. Each interval receives
      // two additional boundary poses per object, bounded by 64 clips × 256 objects.
      for (const { start, end } of ranges)
        for (const { time } of item.keyframes!)
          if (time > start && time < end && ++interiorKeys > 20000)
            throw new Error(
              "Overlapping clips would export over 20,000 keyframes. Shorten the ranges or reduce their overlap.",
            );
      bindings.push({ node, item });
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  if (!bindings.length) return [];
  if (bakeLayers && byId)
    throw Error("Layer baking is available for GLB and glTF.");
  if (bakeLayers && 2 * bindings.length * ranges.length > 20000)
    throw Error(
      "Baking layers would exceed 20,000 project keys at the clip boundaries. Reduce the number of clips.",
    );
  const bake = bakeLayers ? layerBaker(ranges, items) : undefined;
  const countKeys = exportBudget(bindings, ranges.length, bakeLayers);
  return (ranges.length ? ranges : [undefined]).map((range) =>
    sceneAnimation(bindings, byId, countKeys, range, bake),
  );
}

// Import merges channels by target and timestamp, including each clip's ends
// even for targets absent from that clip. Preserve existing uniform exports
// while bounding the extra keys introduced by mixed interpolation.
function exportBudget(bindings: Binding[], clips: number, baking: boolean) {
  const duration = clips
    ? 0
    : Math.max(...bindings.map(({ item }) => item.keyframes!.at(-1)!.time));
  const counts = new Map<Node, number>();
  const expanded = new Set<Node>();
  let total = 0;
  return (node: Node, frames: Keyframe[], added: Set<number>) => {
    const count = clips
      ? frames.length - 2 + (counts.has(node) ? 0 : 2 * clips)
      : frames.length +
        Number(frames[0].time > 0) +
        Number(frames.at(-1)!.time < duration);
    const delta = count + added.size;
    const keys = (counts.get(node) ?? 0) + delta;
    counts.set(node, keys);
    total += delta;
    if (added.size) expanded.add(node);
    if (baking && (keys > 2000 || total > 20000))
      throw Error(
        "Baking layers would exceed 2,000 keys on one object or 20,000 project keys. Shorten the clips or reduce overlap.",
      );
    if (expanded.has(node) && keys > 2000)
      throw new Error(
        "Mixed interpolation would exceed 2,000 keys on one object when reimported. Shorten the clips or simplify the track.",
      );
    if (expanded.size && total > 20000)
      throw new Error(
        "Mixed interpolation would exceed 20,000 project keys when reimported. Shorten the clips or simplify the tracks.",
      );
  };
}

// A file track has a single mode for its full duration. For packed vectors
// insert the final float32 sample before each jump. Sample changing components
// there as well so the continuous motion is not also paused for the interval.
function samples(
  frames: Keyframe[],
  key: keyof KeyModes,
  added: Set<number>,
  bind?: Float32Array,
  component?: number,
) {
  const intervals = frames.slice(0, -1);
  const mode = (frame: Keyframe) => frame.interpolation?.[key];
  const whole = (frame: Keyframe) =>
    component === undefined
      ? mode(frame) === "step"
      : held(mode(frame), component);
  if (intervals.length && intervals.every(whole))
    return { keys: frames, interpolation: "step" as const };
  if (
    !intervals.some(
      (frame) =>
        whole(frame) || (component === undefined && Array.isArray(mode(frame))),
    )
  )
    return { keys: frames, interpolation: "linear" as const };
  const values = (frame: Keyframe) =>
    key === "opacity"
      ? [frame.appearance!.opacity!]
      : key === "color"
        ? frame.appearance!.color!
        : (frame[key] ?? Array.from(bind!));
  const keys = [frames[0]];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1],
      b = frames[i];
    const from = values(a),
      to = values(b);
    const jump = from.some(
      (value, axis) =>
        (component === undefined || component === axis) &&
        held(mode(a), axis) &&
        value !== to[axis],
    );
    const time = jump ? previousKeyTime(a.time, b.time) : undefined;
    if (time !== undefined) {
      const u = (time - a.time) / (b.time - a.time);
      added.add(time);
      if (key === "opacity" || key === "color") keys.push({ ...a, time });
      else
        keys.push({
          ...a,
          time,
          tangents: undefined,
          [key]: from.map((value, axis) =>
            held(mode(a), axis) ? value : value + u * (to[axis] - value),
          ),
        });
    }
    keys.push(b);
  }
  return { keys, interpolation: "linear" as const };
}

// Interpolating quaternion endpoints can drift off a held Euler axis when
// both other angles change. Refine only those partial Euler intervals. A final
// one-tick jump has no interior float32 time to refine.
function rotationSamples(keys: Keyframe[], added: Set<number>) {
  if (!keys.some((key) => Array.isArray(key.interpolation?.rotation)))
    return keys;
  const result = [keys[0]];
  function refine(a: Keyframe, b: Keyframe, depth: number) {
    const mode = a.interpolation?.rotation;
    if (
      !Array.isArray(mode) ||
      mode.some((i: number) => a.rotation[i] !== b.rotation[i])
    )
      return;
    const angles = a.rotation.map((r, i) => (r + b.rotation[i]) / 2) as Vec;
    const arc = rotationQuaternion(a.rotation).slerp(
      rotationQuaternion(b.rotation),
      0.5,
    );
    if (
      a.rotation.every((r, i) => Math.abs(b.rotation[i] - r) <= 90) &&
      arc.angleTo(rotationQuaternion(angles)) <= 0.001
    )
      return;
    const time = a.time + (b.time - a.time) / 2;
    if (
      depth >= 16 ||
      Math.fround(time) <= Math.fround(a.time) ||
      Math.fround(time) >= Math.fround(b.time)
    )
      throw new Error(
        "Mixed rotation is too sharp for the timeline precision.",
      );
    added.add(time);
    if (added.size > 2000)
      throw new Error(
        "Mixed rotation would exceed 2,000 keys on one object. Shorten the clips or simplify the track.",
      );
    const middle = { ...a, time, rotation: angles };
    refine(a, middle, depth + 1);
    result.push(middle);
    refine(middle, b, depth + 1);
  }
  for (let i = 1; i < keys.length; i++) {
    refine(keys[i - 1], keys[i], 0);
    result.push(keys[i]);
  }
  return result;
}

const axes = ["x", "y", "z"] as const;

function sceneAnimation(
  bindings: readonly Binding[],
  byId: boolean,
  countKeys: ReturnType<typeof exportBudget>,
  range?: ClipRange,
  bake?: ReturnType<typeof layerBaker>,
): MeshSceneClip {
  const tracks: AnimationTrackLike[] = [];
  const nodes: Node[] = [];
  for (const { node, item } of bindings) {
    const frames = (range && bake?.(item, range)) ?? clipped(item, range);
    const added = new Set<number>();
    const path =
      (byId ? node.id : "nodes." + String(nodes.length)) + ".transform.";
    nodes.push(node);
    // Object JSON can retain independent scalar tracks and Euler angles.
    // Keep quaternion tracks intact if a clip also contains spherical motion.
    const intervals = byId ? frames.slice(0, -1) : [];
    const split = (key: keyof KeyModes) =>
      !(
        (key === "position" || key === "scale") &&
        intervals.some((f) => f.tangents?.[key]?.out)
      ) &&
      intervals.some((f) => Array.isArray(f.interpolation?.[key])) &&
      !(
        key === "rotation" &&
        intervals.some((f) => f.interpolation?.rotation === "spherical")
      );
    for (const key of ["position", "scale", "rotation"] as const) {
      if (split(key)) {
        const prefix =
          key === "rotation" ? node.id + ".eulerRotation" : path + key;
        for (const [axis, label] of axes.entries()) {
          const { keys, interpolation } = samples(
            frames,
            key,
            added,
            undefined,
            axis,
          );
          tracks.push(
            new AnimationTrack({
              path: prefix + "." + label,
              interpolation,
              times: keys.map(({ time }) => time),
              adapter: numberAdapter,
              values: keys.map(
                (frame) => frame[key][axis] * (key === "rotation" ? rad : 1),
              ),
            }),
          );
        }
        continue;
      }
      const sampled = samples(frames, key, added);
      const keys =
        key === "rotation"
          ? rotationSamples(sampled.keys, added)
          : sampled.keys;
      const data = {
        path: path + key,
        interpolation: sampled.interpolation,
        times: keys.map(({ time }) => time),
      };
      if (key === "rotation") {
        tracks.push(
          new AnimationTrack({
            ...data,
            adapter: quaternionAdapter,
            values: keys.map((frame) => rotationQuaternion(frame.rotation)),
          }),
        );
      } else {
        tracks.push(
          new AnimationTrack({
            ...data,
            ...exportCurves(keys, key),
            adapter: vector3Adapter,
            values: keys.map((frame) => new Vector3(...frame[key])),
          }),
        );
      }
    }
    // Visibility belongs to the transform. The material and morph weights
    // belong to its drawable child, which may have a separate time budget.
    const counters = new Map<Node, Set<number>>([[node, added]]);
    function counter(target: Node) {
      if (!counters.has(target)) counters.set(target, new Set());
      return counters.get(target)!;
    }
    const first = frames[0].appearance;
    if (byId && first?.visible !== undefined) {
      tracks.push(
        new AnimationTrack({
          path: node.id + ".visible",
          interpolation: "step",
          adapter: booleanAdapter,
          times: frames.map((f) => f.time),
          values: frames.map((f) => f.appearance!.visible!),
        }),
      );
    }
    if (byId && (first?.color || first?.opacity !== undefined)) {
      const mesh =
        node instanceof Mesh || node instanceof PointCloud
          ? node
          : node.children.find(
              (child) => child instanceof Mesh && child.name === "Paint",
            );
      if (!mesh)
        throw Error("Material animation requires a single painted mesh.");
      const extra = counter(mesh);
      if (first.color) {
        const { keys, interpolation } = samples(frames, "color", extra);
        tracks.push(
          new AnimationTrack({
            path: mesh.id + ".material.color",
            interpolation,
            adapter: colorAdapter,
            times: keys.map((f) => f.time),
            values: keys.map((f) => [...f.appearance!.color!, 1]),
          }),
        );
      }
      if (first.opacity !== undefined) {
        const { keys, interpolation } = samples(frames, "opacity", extra);
        tracks.push(
          new AnimationTrack({
            path: mesh.id + ".material.opacity",
            interpolation,
            adapter: numberAdapter,
            times: keys.map((f) => f.time),
            values: keys.map((f) => f.appearance!.opacity!),
          }),
        );
      }
    }
    if (frames.some((frame) => frame.weights)) {
      // The editable transform belongs to the assembly, but glTF applies
      // weights directly to its drawable mesh.
      const mesh =
        node instanceof Mesh
          ? node
          : node.children.find(
              (child) => child instanceof Mesh && child.morphTargetWeights,
            );
      if (!(mesh instanceof Mesh) || !mesh.morphTargetWeights)
        throw new Error("A weight track needs a mesh with morph targets.");
      const index = mesh === node ? nodes.length - 1 : nodes.push(mesh) - 1;
      const extra = counter(mesh);
      const weights = mesh.morphTargetWeights;
      const packed = split("weights")
        ? undefined
        : samples(frames, "weights", extra, weights);
      weights.forEach((bind, slot) => {
        const { keys, interpolation } =
          packed ?? samples(frames, "weights", extra, weights, slot);
        const times = keys.map(({ time }) => time);
        tracks.push(
          new AnimationTrack({
            path: byId
              ? mesh.id + ".morphTargetInfluences[" + String(slot) + "]"
              : "morphWeights." + String(index) + "." + String(slot),
            times,
            interpolation,
            adapter: numberAdapter,
            values: keys.map((frame) => frame.weights?.[slot] ?? bind),
          }),
        );
      });
    }
    for (const [target, extra] of counters) countKeys(target, frames, extra);
  }
  return {
    clip: new AnimationClip({ name: range?.name ?? "Timeline", tracks }),
    nodes,
  };
}

type Channels = Map<string, AnimationTrackLike>;
type Take = { name: string; duration: number; targets: Map<Node, Channels> };

function put(take: Take, node: Node, key: string, track: AnimationTrackLike) {
  let channels = take.targets.get(node);
  if (!channels)
    take.targets.set(node, (channels = new Map<string, AnimationTrackLike>()));
  channels.set(key, track);
  take.duration = Math.max(take.duration, track.endTime);
  if (take.targets.size > 256 || take.duration > 3600)
    throw new Error("The animation exceeds the editor timeline limits.");
}

function putWeight(
  take: Take,
  node: Node,
  index: string,
  track: AnimationTrackLike,
) {
  if (!(node instanceof Mesh) || track.adapter.kind !== "number") return;
  if ((node.morphTargetWeights?.length ?? 0) > 4)
    throw new Error("A mesh may have up to four morph targets.");
  const slot = /^\d+$/.test(index)
    ? Number(index)
    : (node.getComponent(MorphWeights)?.targetNames?.indexOf(index) ?? -1);
  if (slot >= 0 && slot < (node.morphTargetWeights?.length ?? 0))
    put(take, node, "weight." + String(slot), track);
}

function sample(
  node: Node,
  channels: Channels | undefined,
  time: number,
  previous?: Vec,
) {
  const vector = (
    key: "position" | "scale" | "eulerRotation",
    v: Vector3,
  ): Vec => {
    channels?.get(key)?.sample(time, v);
    for (const axis of ["x", "y", "z"] as const) {
      const single = channels?.get(key + "." + axis);
      if (single) v[axis] = Number(single.sample(time, 0));
    }
    return [v.x, v.y, v.z];
  };
  const q = node.rotation.clone();
  channels?.get("rotation")?.sample(time, q);
  const angles = new Euler().setFromQuaternion(q, "XYZ");
  const authored =
    channels && [...channels.keys()].some((k) => k.startsWith("eulerRotation"));
  const rotation = vector(
    "eulerRotation",
    new Vector3(angles.x, angles.y, angles.z),
  ).map((angle, i) => {
    const value = angle / rad;
    if (!previous || authored) return value;
    // A long quaternion sequence can unwrap past the project angle limit.
    // Reset only the Euler display branch, preserving the same orientation.
    const unwrapped = value + 360 * Math.round((previous[i] - value) / 360);
    return Math.abs(unwrapped) <= 36000 ? unwrapped : value;
  }) as Vec;
  return {
    position: vector("position", node.position.clone()),
    rotation,
    scale: vector("scale", node.scale.clone()),
  };
}

// Resolve the same precedence as sample(): authored components override a
// vector curve, while missing axes inherit that vector or keep the bind pose.
function modesFor(channels?: Channels) {
  if (!channels) return;
  const modes: KeyModes = {};
  const steps = (tracks: (AnimationTrackLike | undefined)[]) => {
    const indices = tracks.flatMap((track, i) =>
      track?.interpolation === "step" ? [i] : [],
    );
    if (!indices.length) return;
    return tracks.every((track) => !track || track.interpolation === "step")
      ? ("step" as const)
      : indices;
  };
  for (const key of ["position", "scale", "rotation"] as const) {
    const name = key === "rotation" ? "eulerRotation" : key;
    const vector = channels.get(name);
    const components = axes.map(
      (axis) => channels.get(name + "." + axis) ?? vector,
    );
    const quaternion =
      key === "rotation" ? channels.get("rotation") : undefined;
    if (
      quaternion &&
      quaternion.interpolation !== "step" &&
      !components.some(Boolean)
    ) {
      modes.rotation = "spherical";
      continue;
    }
    const mode = steps(components.map((component) => component ?? quaternion));
    if (mode) modes[key] = mode;
  }
  const weights = steps(
    [0, 1, 2, 3].map((i) => channels.get("weight." + String(i))),
  );
  if (weights) modes.weights = weights;
  for (const key of ["color", "opacity"] as const)
    if (channels.get(key)?.interpolation === "step") modes[key] = "step";
  return Object.keys(modes).length ? modes : undefined;
}

// Compare the native curve against the interpolation used for its editor keys.
// Reuse the adapter's typed scratch values throughout subdivision. Quaternion
// lerp is shortest-arc slerp and angleTo treats opposite signs as the same pose.
function curveProbe(track: AnimationTrackLike) {
  const { adapter } = track;
  const scratch = () => adapter.clone(track.values[0]);
  const left = scratch(),
    right = scratch(),
    expected = scratch(),
    actual = scratch();
  return (start: number, end: number) => {
    if (start >= track.endTime || end <= track.startTime) return false;
    const a = track.sample(start, left),
      b = track.sample(end, right);
    // A cubic can cross its chord at the midpoint while overshooting on both sides.
    for (let i = 1; i <= 3; i++) {
      const u = i / 4;
      const linear = adapter.lerp(a, b, u, expected);
      const value = track.sample(start + (end - start) * u, actual);
      const error =
        typeof value === "number"
          ? Math.abs(value - Number(linear))
          : Array.isArray(value)
            ? Math.max(
                ...value.map((n: number, i: number) =>
                  Math.abs(n - (linear as number[])[i]),
                ),
              )
            : value instanceof Quaternion
              ? value.angleTo(linear as Quaternion)
              : (value as Vector3).distanceTo(linear as Vector3);
      if (!Number.isFinite(error)) throw new Error("Invalid animation curve.");
      if (error > 0.001) return true;
    }
    return false;
  };
}

// Union the authored times before refining. All channels on an object share
// each added key, including stepped channels whose values must stay held.
function importTimes(
  channels: Channels | undefined,
  duration: number,
  start: number,
  itemKeys: number,
  projectKeys: number,
  curves: ReturnType<typeof vectorCurves>,
) {
  const times = new Set<number>([0, duration]);
  const probes: ReturnType<typeof curveProbe>[] = [];
  const check = () => {
    if (itemKeys + times.size > 2000)
      throw new Error(
        "The animation exceeds 2,000 keys on one object. Simplify the curves or shorten the clips.",
      );
    if (projectKeys + times.size > 20000)
      throw new Error(
        "The animation exceeds 20,000 project keys. Simplify the curves or shorten the clips.",
      );
  };
  check();
  for (const track of channels?.values() ?? []) {
    for (const time of track.times) {
      if (time < 0 || time > 3600)
        throw new Error("Key times must be within the editor timeline.");
      times.add(time);
      check();
    }
    if (
      track.interpolation !== "linear" &&
      track.interpolation !== "step" &&
      track !== curves.get("position") &&
      track !== curves.get("scale")
    )
      probes.push(curveProbe(track));
  }
  const ordered = () => [...times].sort((a, b) => a - b);
  const authored = ordered();
  if (!probes.length) return authored;
  function refine(a: number, b: number, depth: number) {
    if (!probes.some((probe) => probe(a, b))) return;
    const mid = a + (b - a) / 2;
    // Keep new times distinct when a model round-trips through float32 glTF.
    if (
      depth >= 16 ||
      Math.fround(start + mid) <= Math.fround(start + a) ||
      Math.fround(start + mid) >= Math.fround(start + b)
    )
      throw new Error(
        "Animation curve is too sharp for the timeline precision.",
      );
    times.add(mid);
    check();
    refine(a, mid, depth + 1);
    refine(mid, b, depth + 1);
  }
  for (let i = 1; i < authored.length; i++)
    refine(authored[i - 1], authored[i], 0);
  return ordered();
}

function nameFor(take: string, ranges: readonly ClipRange[]) {
  const base = take.trim().slice(0, 128).trimEnd() || "Animation";
  let name = base;
  for (let i = 2; ranges.some((range) => range.name === name); i++) {
    const suffix = " (" + String(i) + ")";
    name = base.slice(0, 128 - suffix.length).trimEnd() + suffix;
  }
  return name;
}

// A project has one timeline. Preserve each clip in authoring order, separating
// adjacent boundaries by one millisecond so their last and first poses remain distinct.
function timeline(takes: Take[], ranges: ClipRange[]) {
  const result = new Map<Node, Keyframe[]>();
  const weighted = new Set<Node>();
  // If a take omits a channel, fill its interval from the original scene.
  const appearance = new Map<Node, Set<string>>();
  const active = takes.filter((t) => t.targets.size);
  for (const { targets } of active)
    for (const [node, channels] of targets) {
      result.set(node, []);
      for (const key of ["visible", "color", "opacity"]) {
        if (!channels.has(key)) continue;
        if (!appearance.has(node)) appearance.set(node, new Set());
        appearance.get(node)!.add(key);
      }
      if ([...channels.keys()].some((key) => key.startsWith("weight.")))
        weighted.add(node);
    }
  let count = 0,
    start = 0;
  for (const { name, duration, targets } of active) {
    if (start + duration > 3600)
      throw new Error("The combined clips exceed one hour.");
    if (duration > 0) {
      if (ranges.length >= 64)
        throw new Error("A project may have up to 64 animation clips.");
      ranges.push({
        name: nameFor(name, ranges),
        start,
        end: start + duration,
      });
    }
    for (const [node, frames] of result) {
      const channels = targets.get(node);
      const modes = modesFor(channels);
      const curves = vectorCurves(channels);
      const times = importTimes(
        channels,
        duration,
        start,
        frames.length,
        count,
        curves,
      );
      count += times.length;
      for (const time of times) {
        // Distinct local float32 timestamps can coincide on a long timeline.
        if (frames.length && start + time <= frames.at(-1)!.time)
          throw Error(
            "Animation keys coincide at the timeline precision. Separate the keys or put this clip first.",
          );
        const frame: Keyframe = {
          time: start + time,
          ...sample(node, channels, time, frames.at(-1)?.rotation),
          ...(modes && { interpolation: { ...modes } }),
        };
        if (
          weighted.has(node) &&
          node instanceof Mesh &&
          node.morphTargetWeights
        )
          frame.weights = Array.from(node.morphTargetWeights, (bind, slot) =>
            Number(
              channels?.get("weight." + String(slot))?.sample(time, bind) ??
                bind,
            ),
          );
        const activeAppearance = appearance.get(node);
        if (activeAppearance) {
          frame.appearance = {};
          if (activeAppearance.has("visible"))
            frame.appearance.visible = Boolean(
              channels?.get("visible")?.sample(time, node.visible) ??
              node.visible,
            );
          if (node instanceof Mesh || node instanceof PointCloud) {
            const mat: unknown = node.material;
            if (
              mat instanceof StandardMaterial ||
              mat instanceof UnlitMaterial
            ) {
              const rgba =
                mat instanceof StandardMaterial ? mat.baseColor : mat.color;
              if (activeAppearance.has("opacity")) {
                const bind = mat.opacity * rgba[3];
                frame.appearance.opacity = unit(
                  Number(channels?.get("opacity")?.sample(time, bind) ?? bind),
                );
              }
              if (activeAppearance.has("color")) {
                const color = (channels
                  ?.get("color")
                  ?.sample(time, [0, 0, 0, 1]) ?? rgba) as number[];
                frame.appearance.color = [
                  unit(color[0]),
                  unit(color[1]),
                  unit(color[2]),
                ];
              }
            }
          }
        }
        frames.push(frame);
      }
      attachCurves(curves, frames, times);
    }
    start += duration + 0.001;
  }
  return result;
}

function putTransform(
  take: Take,
  track: AnimationTrackLike,
  nodes: readonly Node[],
  selected?: ReadonlySet<Node>,
) {
  const match = /^nodes\.(\d+)\.transform\.(position|rotation|scale)$/.exec(
    track.path,
  );
  if (!match) return;
  const node = nodes[Number(match[1])];
  if (node && (!selected || selected.has(node)))
    put(take, node, match[2], track);
}

/** Import native FBX model and joint tracks plus editable progressive shape weights. */
export function fbxAnimation(
  asset: FbxAsset,
  instance: FbxInstance,
  ranges: ClipRange[],
) {
  const takes = instance.clips.map((clip) => {
    const take: Take = {
      name: clip.name,
      duration: clip.duration,
      targets: new Map(),
    };
    for (const track of clip.tracks)
      putTransform(take, track, instance.animationTarget.nodes);
    return take;
  });
  fbxWeightTracks(asset, instance, (index, mesh, slot, track) =>
    putWeight(takes[index], mesh, String(slot), track),
  );
  return timeline(takes, ranges);
}

/** Import glTF transforms, joint motion and the individual slots of packed weight tracks. */
export function importedAnimation(
  instance: GltfInstance,
  ranges: ClipRange[] = [],
) {
  const index = instance.scene ? instance.scenes.indexOf(instance.scene) : 0;
  const { nodes } = instance.getSceneAnimationTarget(index);
  const indexed = new Set<Node>(nodes);
  // The target table covers the whole file, with shared nodes rebound to
  // their scene-local copies. Ignore tracks outside the imported subtree.
  const selected = new Set<Node>();
  instance.scenes[index].traverse((node) => selected.add(node));
  return timeline(
    instance.animations.map((clip) => {
      const take: Take = {
        name: clip.name,
        duration: clip.duration,
        targets: new Map(),
      };
      for (const track of clip.tracks) {
        const weight = /^morphWeights\.(\d+)\.(\d+)$/.exec(track.path);
        if (weight) {
          const node = nodes[Number(weight[1])];
          if (!selected.has(node)) continue;
          if (node instanceof Mesh) putWeight(take, node, weight[2], track);
          // Native multi-primitive meshes have one drawable child per primitive.
          // Explicit glTF child nodes have their own independent animation.
          else
            for (const child of node.children)
              if (!indexed.has(child)) putWeight(take, child, weight[2], track);
          continue;
        }
        putTransform(take, track, nodes, selected);
      }
      return take;
    }),
    ranges,
  );
}

function unit(value: number) {
  if (!(value >= 0 && value <= 1))
    throw Error("Animated color and opacity must stay within [0, 1].");
  return value;
}

/** Import only explicitly supported typed tracks. Never bind arbitrary object properties. */
export function threeAnimation(
  asset: ThreeObjectAsset,
  ranges: ClipRange[] = [],
) {
  if (asset.nodes.size > 256) throw new Error("The scene exceeds 256 objects.");
  const roots = new Map<AnimationClip, Node[]>();
  for (const [node, clips] of asset.nodeAnimations) {
    for (const clip of clips) {
      const entries = roots.get(clip) ?? [];
      entries.push(node);
      roots.set(clip, entries);
    }
  }
  const takes: Take[] = [];
  let bindings = 0;
  for (const clip of asset.animations.values()) {
    const take: Take = {
      name: clip.name,
      duration: clip.duration,
      targets: new Map(),
    };
    for (const root of roots.get(clip) ?? [asset.root]) {
      for (const track of clip.tracks) {
        if (++bindings > 20000) throw new Error("Too many animation tracks.");
        const weight =
          /^(?:(.*)\.)?morphTargetInfluences(?:\[([^\]]+)\])?$/.exec(
            track.path,
          );
        if (weight) {
          const node = findAnimationNode(root, weight[1]);
          if (node) putWeight(take, node, weight[2] ?? "0", track);
          continue;
        }
        const appearance =
          /^(?:(.*)\.)?(visible|material\.(?:color|opacity))$/.exec(track.path);
        if (appearance) {
          const node = findAnimationNode(root, appearance[1]);
          const key = appearance[2];
          if (key === "visible") {
            if (node && track.adapter.kind === "boolean")
              put(take, node, key, track);
          } else if (node instanceof Mesh || node instanceof PointCloud) {
            const material: unknown = node.material;
            if (!(
              material instanceof StandardMaterial ||
              material instanceof UnlitMaterial
            ))
              continue;
            if (key === "material.color" && track.adapter.kind === "color")
              put(take, node, "color", track);
            if (key === "material.opacity" && track.adapter.kind === "number")
              put(take, node, "opacity", track);
          }
          continue;
        }
        const path = track.path.replace(/\[([xyz])\]$/, ".$1");
        const match =
          /^(?:(.*)\.)?(position|scale|quaternion|eulerRotation)(?:\.([xyz]))?$/.exec(
            path,
          );
        if (!match) continue;
        const [, selector, channel, axis] = match;
        const key = channel === "quaternion" ? "rotation" : channel;
        const kind =
          key === "rotation" ? "quaternion" : axis ? "number" : "vector3";
        if (track.adapter.kind !== kind) continue;
        const bone = /\.bones\[([^\]]+)\]$/.exec(selector ?? "");
        const node = findAnimationNode(root, bone?.[1] ?? selector);
        if (node) put(take, node, key + (axis ? "." + axis : ""), track);
      }
    }
    takes.push(take);
  }
  return timeline(takes, ranges);
}
