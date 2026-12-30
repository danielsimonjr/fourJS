import type { GltfInstance, MeshSceneClip, ThreeObjectAsset } from "fourJS";
import {
  AnimationClip,
  AnimationTrack,
  findAnimationNode,
  quaternionAdapter,
  vector3Adapter,
  type AnimationTrackLike,
} from "fourJS/animation";
import { Euler, Quaternion, Vector3 } from "fourJS/math";
import type { Node } from "fourJS/scene";
import type { Item, Keyframe, Vec } from "./types.js";

const rad = Math.PI / 180;

/** Bind editor keyframes to the exported node graph by stable item ID. */
export function sceneAnimation(
  root: Node,
  items: readonly Item[],
  byId = false,
): MeshSceneClip | undefined {
  const animated = new Map(
    items
      .filter((item) => item.keyframes?.length)
      .map((item) => [item.id, item.keyframes]),
  );
  if (!animated.size) return;
  const tracks: AnimationTrackLike[] = [];
  const nodes: Node[] = [];
  const visit = (node: Node) => {
    if (!node.visible && !byId) return;
    const id = node.metadata.editorId;
    const frames = typeof id === "string" && animated.get(id);
    if (frames) {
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
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  if (tracks.length)
    return { clip: new AnimationClip({ name: "Timeline", tracks }), nodes };
}

type Channels = Map<string, AnimationTrackLike>;
type Take = { duration: number; targets: Map<Node, Channels> };

function put(take: Take, node: Node, key: string, track: AnimationTrackLike) {
  let channels = take.targets.get(node);
  if (!channels)
    take.targets.set(node, (channels = new Map<string, AnimationTrackLike>()));
  channels.set(key, track);
  take.duration = Math.max(take.duration, track.endTime);
  if (take.targets.size > 256 || take.duration > 3600)
    throw new Error("The animation exceeds the editor timeline limits.");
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

// A project has one timeline. Preserve each clip in authoring order, separating
// adjacent boundaries by one millisecond so their last and first poses remain distinct.
function timeline(takes: Take[]) {
  const result = new Map<Node, Keyframe[]>();
  const active = takes.filter((t) => t.targets.size);
  for (const { targets } of active)
    for (const node of targets.keys()) result.set(node, []);
  let count = 0,
    start = 0;
  for (const { duration, targets } of active) {
    if (start + duration > 3600)
      throw new Error("The combined clips exceed one hour.");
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
        const pose = sample(node, channels, time, frames.at(-1)?.rotation);
        frames.push({ time: start + time, ...pose });
      }
    }
    start += duration + 0.001;
  }
  return result;
}

/** Import glTF transform tracks, including those on the active scene's joint nodes. */
export function importedAnimation(instance: GltfInstance) {
  const index = instance.scene ? instance.scenes.indexOf(instance.scene) : 0;
  const { nodes } = instance.getSceneAnimationTarget(index);
  return timeline(
    instance.animations.map((clip) => {
      const take: Take = { duration: clip.duration, targets: new Map() };
      for (const track of clip.tracks) {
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
  );
}

/** Read only typed transform tracks. Never bind an imported path to arbitrary object properties. */
export function threeAnimation(asset: ThreeObjectAsset) {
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
    const take: Take = { duration: clip.duration, targets: new Map() };
    for (const root of roots.get(clip) ?? [asset.root]) {
      for (const track of clip.tracks) {
        if (++bindings > 20000) throw new Error("Too many animation tracks.");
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
  return timeline(takes);
}
