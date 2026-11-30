import { AnimationTrack, type AnimationClip } from "@fourjs/animation";
import type { GlbAnimation, GlbAnimationChannel } from "@fourjs/geometry";
import { packMorphChannels } from "./export-morph-clips.js";
import { Quaternion, Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";

/** Associates native clip binding paths with exported scene nodes. */
export interface MeshSceneClip {
  readonly clip: AnimationClip;
  /** Target for direct transform paths. Defaults to the exported subtree root. */
  readonly target?: Node;
  /** Bound node array for indexed paths such as nodes.2.transform.rotation. */
  readonly nodes?: readonly Node[];
}

/** Encodes native transform tracks in glTF key order. */
export function exportTransformClips(
  clips: readonly MeshSceneClip[],
  root: Node,
  indices: ReadonlyMap<Node, number>,
): GlbAnimation[] {
  return clips.map(({ clip, target, nodes }) => {
    if (
      clip.events.length ||
      clip.duration !== Math.max(...clip.tracks.map((track) => track.endTime))
    )
      throw new RangeError(
        "glTF clips require representable duration and no event markers.",
      );
    const { channels, transforms } = packMorphChannels(
      clip.tracks,
      target ?? root,
      nodes,
      indices,
    );
    const transformChannels: GlbAnimationChannel[] = transforms.map((track) => {
      const match =
        /^(?:nodes\.(\d+)\.)?transform\.(position|rotation|scale)$/.exec(
          track.path,
        );
      if (!match)
        throw new RangeError(
          "Unsupported glTF animation property: " + track.path,
        );
      const bound =
        match[1] === undefined ? (target ?? root) : nodes?.[Number(match[1])];
      const node = bound && indices.get(bound);
      if (node === undefined)
        throw new RangeError(
          "Animation target lies outside the exported subtree.",
        );
      const path =
        match[2] === "position"
          ? "translation"
          : match[2] === "rotation"
            ? "rotation"
            : "scale";
      const hermite =
        track.interpolation === "hermite" && track instanceof AnimationTrack
          ? (track as AnimationTrack<unknown>)
          : undefined;
      if (
        track.interpolation === "cubic" ||
        track.interpolation === "bezier" ||
        (track.interpolation === "hermite" && !hermite)
      )
        throw new RangeError(
          "Cubic animation export requires explicit Hermite tangents.",
        );
      const values = new Float32Array(
        track.times.length * (path === "rotation" ? 4 : 3) * (hermite ? 3 : 1),
      );
      let offset = 0;
      /** Appends one vector, quaternion, or derivative in component order. */
      function write(value: unknown) {
        if (
          path === "rotation"
            ? !(value instanceof Quaternion)
            : !(value instanceof Vector3)
        )
          throw new RangeError(
            "Animation value does not match the transform property.",
          );
        const v = value as Vector3 | Quaternion;
        values[offset++] = v.x;
        values[offset++] = v.y;
        values[offset++] = v.z;
        if (v instanceof Quaternion) values[offset++] = v.w;
      }
      for (let i = 0; i < track.times.length; i++) {
        if (hermite) write(hermite.inTangents[i]);
        write(track.values[i]);
        if (hermite) write(hermite.outTangents[i]);
      }
      return {
        node,
        path,
        times: Float32Array.from(track.times),
        values,
        interpolation: hermite
          ? "CUBICSPLINE"
          : track.interpolation === "step"
            ? "STEP"
            : "LINEAR",
      };
    });
    return { name: clip.name, channels: [...transformChannels, ...channels] };
  });
}
