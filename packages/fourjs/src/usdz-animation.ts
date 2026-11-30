import { collectMorphTracks } from "./export-morph-clips.js";
import type { AnimationTrackLike } from "@fourjs/animation";
import { Quaternion, Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { MeshSceneClip } from "./export-transform-clips.js";

function vector(v: Vector3) {
  return "(" + [v.x, v.y, v.z].join(", ") + ")";
}
function quat(v: Quaternion) {
  return "(" + [v.w, v.x, v.y, v.z].join(", ") + ")";
}

/** Builds local USD transform operations using the native clip's binding targets and key times in seconds. */
export function usdAnimation(
  root: Node,
  binding: MeshSceneClip,
  sampleRate = 60,
) {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0)
    throw new RangeError(
      "USD animation sample rate must be finite and positive.",
    );
  const nodes = new Set<Node>();
  root.traverse((node) => {
    nodes.add(node);
  });
  const channels = new Map<Node, Map<string, AnimationTrackLike>>();
  const { groups: morphs, transforms } = collectMorphTracks(
    binding.clip.tracks,
    binding.target ?? root,
    binding.nodes,
    nodes,
  );
  for (const track of transforms) {
    const match =
      /^(?:nodes\.(\d+)\.)?transform\.(position|rotation|scale)$/.exec(
        track.path,
      );
    if (!match)
      throw new RangeError(
        "USD transform animation cannot encode " + track.path,
      );
    const node =
      match[1] === undefined
        ? (binding.target ?? root)
        : binding.nodes?.[Number(match[1])];
    if (!node || !nodes.has(node) || !node.transform.matrixAutoUpdate)
      throw new RangeError(
        "USD animation requires an authored transform in the exported subtree.",
      );
    const tracks = channels.get(node) ?? new Map<string, AnimationTrackLike>();
    if (tracks.has(match[2]))
      throw new RangeError("Duplicate USD transform animation channel.");
    tracks.set(match[2], track);
    channels.set(node, tracks);
  }
  const operations = (node: Node) => {
    const tracks = channels.get(node);
    if (!tracks) return undefined;
    const t = node.transform;
    const lines: string[] = [];
    for (const [path, op, type, value] of [
      ["position", "translate", "double3", t.position],
      ["rotation", "orient", "quatf", t.rotation],
      ["scale", "scale", "float3", t.scale],
    ] as const) {
      const track = tracks.get(path);
      const encode = (v: unknown) => {
        if (path === "rotation" && v instanceof Quaternion) return quat(v);
        if (path !== "rotation" && v instanceof Vector3) return vector(v);
        throw new RangeError("USD animation value does not match " + path);
      };
      const field = type + " xformOp:" + op;
      lines.push(field + " = " + encode(value));
      if (track) {
        const samples: string[] = [];
        const curved =
          track.interpolation !== "linear" && track.interpolation !== "step";
        const scratch = curved
          ? track.adapter.clone(track.values[0])
          : undefined;
        const bits = new DataView(new ArrayBuffer(8));
        for (let i = 0; i < track.times.length; i++) {
          const time = track.times[i];
          if (i > 0 && track.interpolation === "step") {
            // Hold until the last representable USD time before the jump.
            bits.setFloat64(0, time);
            bits.setBigUint64(0, bits.getBigUint64(0) + (time < 0 ? 1n : -1n));
            const before = time === 0 ? -Number.MIN_VALUE : bits.getFloat64(0);
            if (before > track.times[i - 1])
              samples.push(String(before) + ": " + encode(track.values[i - 1]));
          }
          if (i > 0 && curved) {
            const start = track.times[i - 1];
            const steps = Math.ceil((time - start) * sampleRate);
            if (steps + samples.length > 1_000_000)
              throw new RangeError(
                "USD animation exceeds one million samples per curved channel.",
              );
            let previous = start;
            for (let j = 1; j < steps; j++) {
              const at = start + (time - start) * (j / steps);
              if (at <= previous || at >= time) continue;
              previous = at;
              samples.push(
                String(at) + ": " + encode(track.sample(at, scratch)),
              );
            }
          }
          samples.push(String(time) + ": " + encode(track.values[i]));
        }
        lines.push(field + ".timeSamples = {" + samples.join(", ") + "}");
      }
    }
    lines.push(
      "double3 xformOp:translate:pivot = " + vector(t.pivot),
      'uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:translate:pivot", "xformOp:orient", "xformOp:scale", "!invert!xformOp:translate:pivot"]',
    );
    return lines;
  };
  return { operations, channels, morphs };
}
