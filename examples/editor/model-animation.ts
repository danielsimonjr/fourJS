import type { GltfInstance, MeshSceneClip, ThreeObjectAsset } from "fourJS";
import {
  AnimationClip,
  AnimationTrack,
  findAnimationNode,
  numberAdapter,
  quaternionAdapter,
  vector3Adapter,
  type AnimationTrackLike,
} from "fourJS/animation";
import { Euler, Quaternion, Vector3 } from "fourJS/math";
import { Mesh } from "fourJS/render";
import { MorphWeights, type Node } from "fourJS/scene";
import { outgoing, pose, previousKeyTime } from "./motion.js";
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
    const { position, rotation, scale, sampledWeights } = pose(item, at);
    return {
      time: at - start,
      position,
      rotation,
      scale,
      weights: sampledWeights,
      ...outgoing(item, at),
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
  const countKeys = exportBudget(bindings, ranges.length);
  return (ranges.length ? ranges : [undefined]).map((range) =>
    sceneAnimation(bindings, byId, countKeys, range),
  );
}

// Import merges channels by target and timestamp, including each clip's ends
// even for targets absent from that clip. Preserve existing uniform exports
// while bounding the extra keys introduced by mixed interpolation.
function exportBudget(bindings: Binding[], clips: number) {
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

// File tracks have one interpolation mode. A named clip normally has one mode
// per channel. If a cut joins different modes, hold the last value through the
// preceding representable float32 time, without changing the other channels.
function samples(
  frames: Keyframe[],
  key: keyof KeyModes,
  added: Set<number>,
  bind?: Float32Array,
) {
  const intervals = frames.slice(0, -1);
  const held = (frame: Keyframe) => frame.interpolation?.[key] === "step";
  if (intervals.length && intervals.every(held))
    return { keys: frames, interpolation: "step" as const };
  if (!intervals.some(held))
    return { keys: frames, interpolation: "linear" as const };
  const keys = [frames[0]];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1],
      b = frames[i];
    if (held(a)) {
      const jump =
        key === "weights"
          ? bind?.some(
              (weight, slot) =>
                (a.weights?.[slot] ?? weight) !== (b.weights?.[slot] ?? weight),
            )
          : a[key].some((value, axis) => value !== b[key][axis]);
      const time = jump ? previousKeyTime(a.time, b.time) : undefined;
      if (time !== undefined) {
        added.add(time);
        keys.push({ ...a, time });
      }
    }
    keys.push(b);
  }
  return { keys, interpolation: "linear" as const };
}

function sceneAnimation(
  bindings: readonly Binding[],
  byId: boolean,
  countKeys: ReturnType<typeof exportBudget>,
  range?: ClipRange,
): MeshSceneClip {
  const tracks: AnimationTrackLike[] = [];
  const nodes: Node[] = [];
  for (const { node, item } of bindings) {
    const frames = clipped(item, range);
    const added = new Set<number>();
    const path =
      (byId ? node.id : "nodes." + String(nodes.length)) + ".transform.";
    nodes.push(node);
    for (const key of ["position", "scale"] as const) {
      const { keys, interpolation } = samples(frames, key, added);
      tracks.push(
        new AnimationTrack({
          path: path + key,
          interpolation,
          times: keys.map(({ time }) => time),
          adapter: vector3Adapter,
          values: keys.map((frame) => new Vector3(...frame[key])),
        }),
      );
    }
    const rotation = samples(frames, "rotation", added);
    tracks.push(
      new AnimationTrack({
        path: path + "rotation",
        interpolation: rotation.interpolation,
        times: rotation.keys.map(({ time }) => time),
        adapter: quaternionAdapter,
        values: rotation.keys.map(({ rotation: [x, y, z] }) =>
          new Quaternion().setFromEuler({
            x: x * rad,
            y: y * rad,
            z: z * rad,
            order: "XYZ",
          }),
        ),
      }),
    );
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
      const extra = mesh === node ? added : new Set<number>();
      const { keys, interpolation } = samples(
        frames,
        "weights",
        extra,
        mesh.morphTargetWeights,
      );
      if (mesh !== node) countKeys(mesh, frames, extra);
      const times = keys.map(({ time }) => time);
      mesh.morphTargetWeights.forEach((bind, slot) => {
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
    countKeys(node, frames, added);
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
    return previous && !authored
      ? value + 360 * Math.round((previous[i] - value) / 360)
      : value;
  }) as Vec;
  return {
    position: vector("position", node.position.clone()),
    rotation,
    scale: vector("scale", node.scale.clone()),
  };
}

// glTF supplies one sampler for a vector or for all morph weights. Object JSON
// also permits component curves, which can share a hold only if they all step.
function modesFor(channels?: Channels) {
  if (!channels) return;
  const modes: KeyModes = {};
  const grouped = new Map<keyof KeyModes, boolean>();
  let euler = false;
  for (const [key, track] of channels) {
    const name = key.split(".")[0];
    if (name === "eulerRotation") euler = true;
    const prop =
      name === "eulerRotation"
        ? "rotation"
        : name === "weight"
          ? "weights"
          : name;
    if (
      prop === "weights" ||
      prop === "scale" ||
      prop === "position" ||
      prop === "rotation"
    ) {
      grouped.set(
        prop,
        grouped.get(prop) !== false && track.interpolation === "step",
      );
    }
  }
  for (const [key, held] of grouped) if (held) modes[key] = "step";
  const rotation = channels.get("rotation");
  if (!euler && rotation && rotation.interpolation !== "step")
    modes.rotation = "spherical";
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
    if (track.interpolation !== "linear" && track.interpolation !== "step")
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
  const active = takes.filter((t) => t.targets.size);
  for (const { targets } of active)
    for (const [node, channels] of targets) {
      result.set(node, []);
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
      const times = importTimes(
        channels,
        duration,
        start,
        frames.length,
        count,
      );
      count += times.length;
      for (const time of times) {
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
        frames.push(frame);
      }
    }
    start += duration + 0.001;
  }
  return result;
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
        const match =
          /^nodes\.(\d+)\.transform\.(position|rotation|scale)$/.exec(
            track.path,
          );
        if (!match) continue;
        const node = nodes[Number(match[1])];
        if (selected.has(node)) put(take, node, match[2], track);
      }
      return take;
    }),
    ranges,
  );
}

/** Read only typed transform and morph tracks. Never bind arbitrary object properties. */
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
