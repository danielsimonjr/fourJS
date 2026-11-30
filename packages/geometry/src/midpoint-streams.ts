import { BufferGeometry } from "./buffer-geometry.js";

/** Interpolates midpoint ancestry, then gathers vertices into an indexed or expanded output. */
export function midpointGeometry(
  source: BufferGeometry,
  positions: number[],
  parents: number[],
  triangles: number[],
  indices?: Uint16Array | Uint32Array,
): BufferGeometry {
  function gather<T extends Float32Array | Uint16Array>(
    values: ArrayLike<number>,
    width: number,
    Type: new (n: number) => T,
  ): T {
    const out = new Type(triangles.length * width);
    for (let i = 0; i < triangles.length; i++)
      for (let j = 0; j < width; j++)
        out[width * i + j] = values[triangles[i] * width + j];
    return out;
  }
  function interpolate(
    stream: Float32Array | undefined,
    width = 3,
  ): Float32Array | undefined {
    if (!stream) return undefined;
    const values = Array.from(stream);
    for (let i = 0; i < parents.length; i += 2) {
      const a = parents[i] * width,
        b = parents[i + 1] * width;
      for (let j = 0; j < width; j++)
        values.push((values[a + j] + values[b + j]) * 0.5);
    }
    return gather(values, width, Float32Array);
  }
  function tangentFrames(): Float32Array | undefined {
    if (!source.tangents) return undefined;
    const frames = Array.from(source.tangents);
    for (let i = 0; i < parents.length; i += 2) {
      const a = parents[i] * 4,
        b = parents[i + 1] * 4;
      const x = frames[a] + frames[b],
        y = frames[a + 1] + frames[b + 1],
        z = frames[a + 2] + frames[b + 2];
      const length = Math.hypot(x, y, z);
      // Opposite directions have no unique midpoint. Retain the first frame.
      frames.push(
        length ? x / length : frames[a],
        length ? y / length : frames[a + 1],
        length ? z / length : frames[a + 2],
        frames[a + 3],
      );
    }
    return gather(frames, 4, Float32Array);
  }
  let joints: Uint16Array | undefined, weights: Float32Array | undefined;
  if (source.joints && source.weights) {
    const ids = Array.from(source.joints),
      influences = Array.from(source.weights);
    for (let i = 0; i < parents.length; i += 2) {
      const byJoint = new Map<number, number>();
      for (const vertex of [parents[i], parents[i + 1]])
        for (let j = 0; j < 4; j++) {
          const k = vertex * 4 + j;
          if (influences[k] !== 0)
            byJoint.set(
              ids[k],
              (byJoint.get(ids[k]) ?? 0) + influences[k] * 0.5,
            );
        }
      const top = [...byJoint].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((acc, entry) => acc + entry[1], 0);
      for (let j = 0; j < 4; j++) {
        ids.push(top[j]?.[0] ?? 0);
        influences.push(sum ? (top[j]?.[1] ?? 0) / sum : 0);
      }
    }
    joints = gather(ids, 4, Uint16Array);
    weights = gather(influences, 4, Float32Array);
  }
  return new BufferGeometry({
    indices,
    positions: gather(positions, 3, Float32Array),
    normals: interpolate(source.normals),
    tangents: tangentFrames(),
    uvs: interpolate(source.uvs, 2),
    uvs1: interpolate(source.uvs1, 2),
    colors: interpolate(source.colors, 4),
    joints,
    weights,
    positions1: interpolate(source.positions1),
    normals1: interpolate(source.normals1),
    tangents1: interpolate(source.tangents1),
    extraMorphTargets: source.extraMorphTargets?.map((t) => ({
      positions: interpolate(t.positions)!,
      normals: interpolate(t.normals),
      tangents: interpolate(t.tangents),
    })),
  });
}
