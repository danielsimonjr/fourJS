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
import { pose } from "./motion.js";
import type { ClipRange, Item, Keyframe, Vec } from "./types.js";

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
  return (ranges.length ? ranges : [undefined]).map((range) =>
    sceneAnimation(bindings, byId, range),
  );
}

function sceneAnimation(
  bindings: readonly Binding[],
  byId: boolean,
  range?: ClipRange,
): MeshSceneClip {
  const tracks: AnimationTrackLike[] = [];
  const nodes: Node[] = [];
  for (const { node, item } of bindings) {
    const frames = clipped(item, range);
    const path =
      (byId ? node.id : "nodes." + String(nodes.length)) + ".transform.";
    nodes.push(node);
    const times = frames.map((frame) => frame.time);
    for (const key of ["position", "scale"] as const) {
      tracks.push(
        new AnimationTrack({
          path: path + key,
          times,
          adapter: vector3Adapter,
          values: frames.map((frame) => new Vector3(...frame[key])),
        }),
      );
    }
    tracks.push(
      new AnimationTrack({
        path: path + "rotation",
        times,
        adapter: quaternionAdapter,
        values: frames.map(({ rotation: [x, y, z] }) =>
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
      mesh.morphTargetWeights.forEach((bind, slot) => {
        tracks.push(
          new AnimationTrack({
            path: byId
              ? mesh.id + ".morphTargetInfluences[" + String(slot) + "]"
              : "morphWeights." + String(index) + "." + String(slot),
            times,
            adapter: numberAdapter,
            values: frames.map((frame) => frame.weights?.[slot] ?? bind),
          }),
        );
      });
    }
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
      const times = new Set<number>([0, duration]);
      for (const track of channels?.values() ?? []) {
        for (const time of track.times) {
          if (time < 0 || time > 3600)
            throw new Error("Key times must be within the editor timeline.");
          times.add(time);
          if (times.size > 2000) throw new Error("Too many animation keys.");
        }
      }
      count += times.size;
      if (count > 20000 || frames.length + times.size > 2000)
        throw new Error("The animation exceeds the editor keyframe limit.");
      for (const time of [...times].sort((a, b) => a - b)) {
        const frame: Keyframe = {
          time: start + time,
          ...sample(node, channels, time, frames.at(-1)?.rotation),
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
          if (node instanceof Mesh) putWeight(take, node, weight[2], track);
          // Native multi-primitive meshes have one drawable child per primitive.
          // Explicit glTF child nodes have their own independent animation.
          else
            for (const child of node?.children ?? [])
              if (!indexed.has(child)) putWeight(take, child, weight[2], track);
          continue;
        }
        const match =
          /^nodes\.(\d+)\.transform\.(position|rotation|scale)$/.exec(
            track.path,
          );
        if (!match) continue;
        const node = nodes[Number(match[1])];
        if (node) put(take, node, match[2], track);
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
