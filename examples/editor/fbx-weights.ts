import type { FbxInstance } from "fourJS";
import { AnimationTrack, numberAdapter } from "fourJS/animation";
import {
  setFbxMorphWeights,
  type FbxAsset,
  type FbxCurve,
  type FbxMorphChannel,
} from "fourJS/assets";
import { Mesh } from "fourJS/render";
import type { Node } from "fourJS/scene";

type Binding = {
  meshes: Node[];
  offset: number;
  channel: FbxMorphChannel;
};

// Every geometry occurrence has its own weight array. All material draws of
// that occurrence share it. Match them in the model's geometry order, even
// when the same shape channel is used on several models or mesh definitions.
function bindings(asset: FbxAsset, instance: FbxInstance) {
  const result = new Map<string, Binding[]>();
  function collect(group: Node | undefined, ids: readonly string[]) {
    const draws = new Map<Float32Array, Node[]>();
    for (const node of group?.children ?? []) {
      if (!(node instanceof Mesh)) continue;
      const weights = node.morphTargetWeights;
      if (!weights) continue;
      if (!draws.has(weights)) draws.set(weights, []);
      draws.get(weights)!.push(node);
    }
    const groups = draws.entries();
    for (const id of ids) {
      const channels = asset.morphChannels?.get(id);
      if (!channels?.length) continue;
      const count = channels.reduce((n, c) => n + c.targets.length, 0);
      // The native CPU path for larger sets exposes only the posed mesh.
      const entry = count > 4 ? undefined : groups.next().value;
      if (count <= 4 && entry?.[0].length !== count)
        throw Error("Cannot match FBX blend shapes to the model geometry.");
      const meshes = entry?.[1] ?? [];
      let offset = 0;
      for (const channel of channels) {
        if (!result.has(channel.id)) result.set(channel.id, []);
        result.get(channel.id)!.push({ meshes, offset, channel });
        offset += channel.targets.length;
      }
    }
  }
  for (const model of asset.models)
    collect(instance.models.get(model.id), model.meshIds);
  // Files containing only geometry get one native root group per definition.
  if (!asset.models.length)
    asset.meshes.forEach((mesh, i) =>
      collect(instance.scene.children[i], [mesh.id]),
    );
  return result;
}

// A single linear FBX percentage can pass through multiple in-between shapes.
// Insert keys where the active pair changes, including on the way back down.
function expand(channel: FbxMorphChannel, curve: FbxCurve) {
  const times: number[] = [];
  const columns: number[][] = channel.targets.map(() => []);
  const weights = new Float32Array(columns.length);
  function append(time: number, value: number) {
    if (times.length >= 2000)
      throw Error("FBX blend shapes exceed 2,000 keys on one object.");
    if (times.length && time <= times[times.length - 1])
      throw Error(
        "FBX blend shapes change too fast for the timeline precision.",
      );
    times.push(time);
    setFbxMorphWeights(weights, 0, channel, value);
    for (let k = 0; k < columns.length; k++) {
      if (Math.abs(weights[k]) > 10)
        throw Error("FBX morph weights must stay between −10 and 10.");
      columns[k].push(weights[k]);
    }
  }
  const forward = channel.targets.slice(0, -1).map((t) => t.fullWeight);
  const reverse = [...forward].reverse();
  for (let i = 0; i < curve.times.length; i++) {
    const t = curve.times[i],
      b = curve.values[i];
    if (i) {
      const start = curve.times[i - 1],
        a = curve.values[i - 1];
      for (const stop of a < b ? forward : reverse) {
        if (Math.min(a, b) < stop && stop < Math.max(a, b))
          append(start + (t - start) * ((stop - a) / (b - a)), stop);
      }
    }
    append(t, b);
  }
  return columns.map(
    (values, i) =>
      new AnimationTrack({
        path: "weight." + String(i),
        times,
        values,
        adapter: numberAdapter,
      }),
  );
}

/** Convert FBX percentage tracks to bounded per-draw timeline channels. */
export function fbxWeightTracks(
  asset: FbxAsset,
  instance: FbxInstance,
  put: (
    clip: number,
    mesh: Node,
    slot: number,
    track: AnimationTrack<number>,
  ) => void,
) {
  if (!instance.clips.length || !asset.morphChannels?.size) return;
  const targets = bindings(asset, instance);
  // Bound intermediate expansion before the shared timeline enforces the
  // stricter union of all key times per object and across the project.
  let remaining = 20000 * 4;
  for (const [i, clip] of (asset.animations ?? []).entries()) {
    for (const track of clip.tracks) {
      if (track.kind !== "morph") continue;
      for (const { meshes, offset, channel } of targets.get(track.target) ??
        []) {
        if (!meshes.length)
          throw Error(
            "Animated FBX blend shapes require at most four targets per mesh. Reduce the target count before importing.",
          );
        const columns = expand(channel, track.axes[0]!);
        remaining -= columns.length * columns[0].times.length * meshes.length;
        if (remaining < 0)
          throw Error("FBX blend shapes exceed the editor timeline limits.");
        for (const mesh of meshes)
          columns.forEach((column, slot) =>
            put(i, mesh, offset + slot, column),
          );
      }
    }
  }
}
