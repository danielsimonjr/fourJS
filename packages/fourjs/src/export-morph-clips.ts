import { AnimationTrack, type AnimationTrackLike } from "@fourjs/animation";
import type { GlbAnimationChannel } from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import type { Node } from "@fourjs/scene";

/** Packs scalar native morph targets into glTF's single weight channel per mesh. */
export function packMorphChannels(
  tracks: readonly AnimationTrackLike[],
  target: Node,
  nodes: readonly Node[] | undefined,
  indices: ReadonlyMap<Node, number>,
) {
  const { groups, transforms } = collectMorphTracks(
    tracks,
    target,
    nodes,
    indices,
  );
  const channels: GlbAnimationChannel[] = [];
  for (const [mesh, group] of groups) {
    const active = [...group.values()];
    const first = active[0];
    const mode = first.interpolation;
    if (
      mode === "cubic" ||
      mode === "bezier" ||
      active.some((track) => track.interpolation !== mode)
    )
      throw new RangeError(
        "Morph channels require a common representable interpolation.",
      );
    const cubic = mode === "hermite";
    if (
      cubic &&
      active.some(
        (track) =>
          !(track instanceof AnimationTrack) ||
          track.times.length !== first.times.length ||
          track.times.some((t, i) => t !== first.times[i]),
      )
    )
      throw new RangeError(
        "Hermite morph tracks require aligned keys and explicit tangents.",
      );
    const times = cubic
      ? first.times
      : [...new Set(active.flatMap((track) => track.times))].sort(
          (a, b) => a - b,
        );
    const defaults = mesh.morphTargetWeights!;
    const packed = new Float32Array(
      times.length * defaults.length * (cubic ? 3 : 1),
    );
    let offset = 0;
    for (let key = 0; key < times.length; key++) {
      for (let part = cubic ? -1 : 0; part <= (cubic ? 1 : 0); part++) {
        for (let slot = 0; slot < defaults.length; slot++) {
          const track = group.get(slot);
          if (part === 0)
            packed[offset++] = track
              ? Number(track.sample(times[key], 0))
              : defaults[slot];
          else {
            const authored = track as AnimationTrack<number> | undefined;
            packed[offset++] = authored
              ? part < 0
                ? authored.inTangents[key]
                : authored.outTangents[key]
              : 0;
          }
        }
      }
    }
    channels.push({
      node: indices.get(mesh)!,
      path: "weights",
      times: Float32Array.from(times),
      values: packed,
      interpolation: cubic
        ? "CUBICSPLINE"
        : mode === "step"
          ? "STEP"
          : "LINEAR",
    });
  }
  return { channels, transforms };
}

/** Resolves native scalar morph tracks to their mesh and target slot. */
export function collectMorphTracks(
  tracks: readonly AnimationTrackLike[],
  target: Node,
  nodes: readonly Node[] | undefined,
  scope: { has(node: Node): boolean },
) {
  const groups = new Map<Mesh, Map<number, AnimationTrackLike>>();
  const transforms: AnimationTrackLike[] = [];
  for (const track of tracks) {
    const path = /^(?:morphWeights\.(\d+)\.|morphTargetWeights\.)(\d+)$/.exec(
      track.path,
    );
    if (!path) {
      transforms.push(track);
      continue;
    }
    const bound = path[1] === undefined ? target : nodes?.[Number(path[1])];
    const meshes: readonly Mesh[] =
      bound instanceof Mesh
        ? [bound as Mesh]
        : (bound?.children.filter(
            (child): child is Mesh =>
              child instanceof Mesh &&
              nodes !== undefined &&
              !nodes.includes(child),
          ) ?? []);
    if (!meshes.length)
      throw new RangeError("Morph animation has no bound mesh.");
    const slot = Number(path[2]);
    for (const mesh of meshes) {
      if (
        !scope.has(mesh) ||
        !mesh.morphTargetWeights ||
        slot >= mesh.morphTargetWeights.length ||
        track.adapter.kind !== "number"
      )
        throw new RangeError("Invalid morph animation target.");
      let group = groups.get(mesh);
      if (!group) {
        group = new Map();
        groups.set(mesh, group);
      }
      if (group.has(slot))
        throw new RangeError("Duplicate morph animation track.");
      group.set(slot, track);
    }
  }
  return { groups, transforms };
}
