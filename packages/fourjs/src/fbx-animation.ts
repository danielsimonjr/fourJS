import {
  AnimationClip,
  AnimationTrack,
  numberAdapter,
  quaternionAdapter,
  vector3Adapter,
  type AnimationTrackLike,
} from "@fourjs/animation";
import type {
  FbxAsset,
  FbxCurve,
  FbxAnimationTrack,
  FbxModel,
} from "@fourjs/assets";
import { Quaternion, Vector3 } from "@fourjs/math";
import type { Group } from "@fourjs/scene";

/** Mixer binding target for an individual FBX instance, including normalized morph controls. */
export interface FbxAnimationTarget {
  readonly nodes: readonly Group[];
  readonly morphs: readonly { value: number }[];
}

const rotationOrders = [
  "ZYX",
  "YZX",
  "XZY",
  "ZXY",
  "YXZ",
  "XYZ",
  "ZYX",
] as const;
function angles(q: Quaternion, v: readonly number[], order = 0) {
  const radians = Math.PI / 180;
  return q.setFromEuler({
    x: v[0] * radians,
    y: v[1] * radians,
    z: v[2] * radians,
    order: rotationOrders[order],
  });
}
function mergedTimes(track: FbxAnimationTrack) {
  const unique = new Set<number>();
  for (const curve of track.axes)
    if (curve) for (const time of curve.times) unique.add(time);
  return [...unique].sort((a, b) => a - b);
}
/** Advance each axis cursor monotonically over the merged key grid. */
function components(
  track: FbxAnimationTrack,
  times: number[],
  defaults: readonly number[],
  interpolate: boolean,
) {
  const cursors = [-1, -1, -1];
  return times.map((time) =>
    defaults.map((fallback, i) => {
      const curve = track.axes[i];
      if (!curve) return fallback;
      let index = cursors[i];
      while (index + 1 < curve.times.length && curve.times[index + 1] <= time)
        index++;
      cursors[i] = index;
      if (index < 0) return interpolate ? curve.values[0] : fallback;
      if (!interpolate || index + 1 === curve.times.length)
        return curve.values[index];
      const fraction =
        (time - curve.times[index]) /
        (curve.times[index + 1] - curve.times[index]);
      return (
        curve.values[index] +
        fraction * (curve.values[index + 1] - curve.values[index])
      );
    }),
  );
}
function rotationTrack(
  model: FbxModel,
  track: FbxAnimationTrack,
  path: string,
  times: number[],
) {
  const props = model.transform.vectors,
    order = model.transform.rotationOrder;
  const sampled = components(
    track,
    times,
    props.get("Lcl Rotation") ?? [0, 0, 0],
    true,
  );
  const pre = angles(new Quaternion(), props.get("PreRotation") ?? [0, 0, 0]);
  const post = angles(
    new Quaternion(),
    props.get("PostRotation") ?? [0, 0, 0],
  ).invert();
  const keys: number[] = [],
    values: Quaternion[] = [];
  for (let i = 0; i < times.length; i++) {
    const current = sampled[i];
    // Keep authored full turns when representing unbounded Euler angles with shortest-arc quaternions.
    const previous = sampled[Math.max(0, i - 1)];
    const span = Math.max(...current.map((v, k) => Math.abs(v - previous[k])));
    const steps = Math.max(1, Math.ceil(span / 179));
    if (steps > 4096 || keys.length + steps > 1_000_000)
      throw new RangeError("FBX rotation curve exceeds the subdivision limit.");
    for (let step = 1; step <= steps; step++) {
      const fraction = step / steps;
      const v =
        step === steps
          ? current
          : previous.map((p, k) => p + (current[k] - p) * fraction);
      keys.push(
        step === steps
          ? times[i]
          : times[i - 1] + (times[i] - times[i - 1]) * fraction,
      );
      values.push(
        angles(new Quaternion(), v, order)
          .premultiply(pre)
          .multiply(post)
          .normalize(),
      );
    }
  }
  return new AnimationTrack({
    path,
    times: keys,
    values,
    adapter: quaternionAdapter,
  });
}
/** Bind authored FBX takes to the existing native model groups and progressive morph controls. */
export function bindFbxAnimations(
  asset: FbxAsset,
  models: ReadonlyMap<string, Group>,
  setPercent: (model: string, channel: string, percent: number) => void,
) {
  const nodes = [...models.values()],
    indices = new Map([...models.keys()].map((id, i) => [id, i]));
  const records = new Map(asset.models.map((m) => [m.id, m]));
  const morphs: { value: number }[] = [];
  const channels = new Map<string, number[]>();
  for (const model of asset.models) {
    const seen = new Set<string>();
    for (const mesh of model.meshIds)
      for (const channel of asset.morphChannels?.get(mesh) ?? []) {
        if (seen.has(channel.id)) continue;
        seen.add(channel.id);
        const indices = channels.get(channel.id) ?? [];
        indices.push(morphs.length);
        channels.set(channel.id, indices);
        let weight = channel.percent / 100;
        morphs.push({
          get value() {
            return weight;
          },
          set value(value) {
            setPercent(model.id, channel.id, value * 100);
            weight = value;
          },
        });
      }
  }
  const clips = (asset.animations ?? []).map((stack) => {
    const tracks: AnimationTrackLike[] = [];
    for (const track of stack.tracks) {
      if (track.kind === "morph") {
        const curve = track.axes[0] as FbxCurve;
        for (const index of channels.get(track.target) ?? [])
          tracks.push(
            new AnimationTrack({
              path: `morphs.${index}.value`,
              times: Array.from(curve.times),
              values: Array.from(curve.values, (n) => n / 100),
              adapter: numberAdapter,
            }),
          );
        continue;
      }
      const index = indices.get(track.target),
        model = records.get(track.target);
      if (index === undefined || !model) continue;
      const path = `nodes.${index}.transform.${track.kind}`,
        times = mergedTimes(track);
      if (track.kind === "rotation") {
        tracks.push(rotationTrack(model, track, path, times));
        continue;
      }
      const rest = nodes[index].transform[track.kind];
      const sampled = components(track, times, [rest.x, rest.y, rest.z], false);
      tracks.push(
        new AnimationTrack({
          path,
          times,
          values: sampled.map((v) => new Vector3(v[0], v[1], v[2])),
          adapter: vector3Adapter,
        }),
      );
    }
    return new AnimationClip({ name: stack.name || stack.id, tracks });
  });
  return {
    clips,
    animationTarget: { nodes, morphs } satisfies FbxAnimationTarget,
  };
}
