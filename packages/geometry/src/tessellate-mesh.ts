import { BufferGeometry } from "./buffer-geometry.js";

/** Bisects long triangle edges with interpolated vertex data. Each pass cuts the longest edge once per triangle. */
export function tessellateMesh(
  source: BufferGeometry,
  maxEdgeLength = 0.1,
  maxIterations = 6,
  maxTriangles = 1_000_000,
): BufferGeometry {
  if (source.disposed || source.mode !== "triangles")
    throw new RangeError("Tessellation requires live triangle geometry.");
  if (
    !Number.isFinite(maxEdgeLength) ||
    maxEdgeLength <= 0 ||
    !Number.isSafeInteger(maxIterations) ||
    maxIterations < 0 ||
    !Number.isSafeInteger(maxTriangles) ||
    maxTriangles < 1 ||
    source.drawCount / 3 > maxTriangles
  )
    throw new RangeError(
      "Invalid tessellation edge length, iteration count or triangle budget.",
    );
  const positions = Array.from(source.positions);
  const parents: number[] = [];
  let triangles = Array.from(
    { length: source.drawCount },
    (_, i) => source.indices?.[i] ?? i,
  );
  function distance(a: number, b: number): number {
    const dx = positions[a * 3] - positions[b * 3],
      dy = positions[a * 3 + 1] - positions[b * 3 + 1],
      dz = positions[a * 3 + 2] - positions[b * 3 + 2];
    return dx * dx + dy * dy + dz * dz;
  }
  function midpoint(a: number, b: number) {
    const i = positions.length / 3;
    parents.push(a, b);
    for (let j = 0; j < 3; j++)
      positions.push((positions[3 * a + j] + positions[3 * b + j]) * 0.5);
    return i;
  }
  const limit = maxEdgeLength * maxEdgeLength;
  for (let pass = 0; pass < maxIterations; pass++) {
    const next: number[] = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i],
        b = triangles[i + 1],
        c = triangles[i + 2];
      const ab = distance(a, b),
        bc = distance(b, c),
        ac = distance(a, c);
      if (Math.max(ab, bc, ac) <= limit) {
        next.push(a, b, c);
        continue;
      }
      if (next.length + triangles.length - i + 3 > maxTriangles * 3)
        throw new RangeError("Tessellation exceeds its triangle budget.");
      if (ab >= bc && ab >= ac) {
        const m = midpoint(a, b);
        next.push(a, m, c, m, b, c);
      } else if (bc >= ac) {
        const m = midpoint(b, c);
        next.push(a, b, m, m, c, a);
      } else {
        const m = midpoint(a, c);
        next.push(a, b, m, m, b, c);
      }
    }
    if (next.length === triangles.length) break;
    triangles = next;
  }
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
