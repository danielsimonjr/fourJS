import type { AnimationTrackLike } from "@fourjs/animation";
import type { Mesh } from "@fourjs/render";

/** Writes draw-local USD offsets from native absolute morph streams and compiles their weight timeline. */
export function usdExportShapes(
  mesh: Pick<Mesh, "bindGeometry" | "metadata" | "morphTargetWeights">,
  tracks: ReadonlyMap<number, AnimationTrackLike> | undefined,
  rate: number,
) {
  const g = mesh.bindGeometry;
  if (!g.positions1 && !g.normals1 && !g.tangents1) return;
  const targets = [
    {
      positions: g.positions1 ?? g.positions,
      normals: g.normals1,
      tangents: g.tangents1,
    },
    ...(g.extraMorphTargets ?? []),
  ];
  if (targets.some((t) => t.tangents))
    throw new RangeError("USD blend shapes cannot encode tangent offsets.");
  const defaults = mesh.morphTargetWeights ?? new Float32Array(targets.length);
  if (defaults.length !== targets.length)
    throw new RangeError(
      "USD blend shape weights must match the target count.",
    );
  const authored = mesh.metadata.usdBlendShapes;
  const tokens = authored ?? targets.map((_, i) => "Shape" + i);
  if (
    !Array.isArray(tokens) ||
    tokens.length !== targets.length ||
    tokens.some((t) => typeof t !== "string" || !t) ||
    new Set(tokens).size !== tokens.length
  )
    throw new RangeError("Invalid USD blend shape names.");
  const names = tokens.map((t) => JSON.stringify(t)).join(",");
  const animation = [
    "uniform token[] blendShapes = [" + names + "]",
    "float[] blendShapeWeights = [" + defaults.join(",") + "]",
  ];
  const times = new Set<number>();
  for (const track of tracks?.values() ?? []) {
    for (const [i, time] of track.times.entries()) {
      times.add(time);
      if (i === 0) continue;
      const start = track.times[i - 1];
      if (track.interpolation === "step") {
        const bits = new DataView(new ArrayBuffer(8));
        bits.setFloat64(0, time);
        bits.setBigUint64(0, bits.getBigUint64(0) + (time < 0 ? 1n : -1n));
        const before = time === 0 ? -Number.MIN_VALUE : bits.getFloat64(0);
        if (before > start) times.add(before);
      } else if (track.interpolation !== "linear") {
        const n = Math.ceil((time - start) * rate);
        if (n + times.size > 1_000_000)
          throw new RangeError(
            "USD blend shape animation exceeds the sample limit.",
          );
        for (let j = 1; j < n; j++) times.add(start + ((time - start) * j) / n);
      }
    }
  }
  if (times.size)
    animation.push(
      "float[] blendShapeWeights.timeSamples = {" +
        [...times]
          .sort((a, b) => a - b)
          .map(
            (time) =>
              time +
              ": [" +
              Array.from(defaults, (weight, i) =>
                Number(tracks?.get(i)?.sample(time, 0) ?? weight),
              ).join(",") +
              "]",
          )
          .join(", ") +
        "}",
    );
  function bindings(path: string, order: readonly number[]) {
    const delta = (base: Float32Array, to: Float32Array) =>
      "[" +
      order
        .map(
          (index) =>
            "(" +
            [0, 1, 2]
              .map((c) => to[index * 3 + c] - base[index * 3 + c])
              .join(",") +
            ")",
        )
        .join(",") +
      "]";
    return [
      "uniform token[] skel:blendShapes = [" + names + "]",
      "rel skel:blendShapeTargets = [" +
        targets.map((_, i) => "<" + path + "/Shape" + i + ">").join(",") +
        "]",
      ...targets.flatMap((target, i) => [
        'def BlendShape "Shape' + i + '"',
        "{",
        "uniform vector3f[] offsets = " + delta(g.positions, target.positions),
        ...(target.normals && g.normals
          ? [
              "uniform vector3f[] normalOffsets = " +
                delta(g.normals, target.normals),
            ]
          : []),
        "}",
      ]),
    ];
  }
  return { animation, bindings };
}
