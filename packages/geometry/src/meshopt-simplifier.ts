/**
 * Edge-collapse simplification ported from meshoptimizer 1.3
 * (`src/simplifier.cpp`), MIT License, Copyright (c) 2016-2026 Arseny
 * Kapoulkine. The licence text is in `MESHOPTIMIZER-LICENSE`.
 *
 * Only the default options are ported. Vertex locks, sparse input, pruning,
 * permissive collapses and vertex updates are not supported.
 *
 * The original computes in 32-bit floats. Every operation here is rounded to
 * 32 bits, by `f` or by a write into a `Float32Array`, so the collapse order is
 * the same. Do not merge or reorder these operations.
 */
const f = Math.fround;

/** Marks an empty index slot. */
const NONE = -1;

/** The largest finite 32-bit float. */
const FLOAT_MAX = f(3.4028234663852886e38);

/** Not on an attribute seam or a boundary. */
const MANIFOLD = 0;
/** Not on an attribute seam, with exactly two open edges. */
const BORDER = 1;
/** On an attribute seam with exactly two seam edges. */
const SEAM = 2;
/** Any other vertex. It cannot move. */
const LOCKED = 3;

/** `CAN_COLLAPSE[from * 4 + to]`: whether one kind of vertex may move onto another. */
// prettier-ignore
const CAN_COLLAPSE = Uint8Array.of(
  1, 1, 1, 1,
  0, 1, 0, 1,
  0, 0, 1, 1,
  0, 0, 0, 0,
);

/** `HAS_OPPOSITE[from * 4 + to]`: whether the edge also occurs in the other direction. */
// prettier-ignore
const HAS_OPPOSITE = Uint8Array.of(
  1, 1, 1, 1,
  1, 0, 1, 0,
  1, 1, 1, 1,
  1, 0, 1, 0,
);

/**
 * Floats per quadric: a00, a11, a22, a10, a20, a21, b0, b1, b2, c and the
 * weight. It stands for a00*x^2 + a11*y^2 + a22*z^2 + 2*a10*xy + 2*a20*xz +
 * 2*a21*yz + 2*b0*x + 2*b1*y + 2*b2*z + c.
 */
const QUADRIC = 11;
/** Offset of the weight in a quadric. */
const WEIGHT = 10;

/** Outgoing edges of each vertex, as [next, previous] corner pairs. */
interface Adjacency {
  /** The edges of vertex `v` are `offsets[v]` up to `offsets[v + 1]`. */
  readonly offsets: Int32Array;
  readonly edges: Int32Array;
}

/** Candidate collapses of one pass. */
interface Collapses {
  readonly from: Int32Array;
  readonly to: Int32Array;
  readonly bidirectional: Uint8Array;
  readonly error: Float32Array;
}

interface Topology {
  /** The first vertex at the same position. */
  readonly remap: Int32Array;
  /** The next vertex at the same position, as a cycle. */
  readonly wedge: Int32Array;
  readonly kind: Uint8Array;
  /** The next vertex along an open edge. */
  readonly loop: Int32Array;
  /** The previous vertex along an open edge. */
  readonly loopback: Int32Array;
}

interface Attributes {
  readonly count: number;
  /** Weighted attributes, `count` per vertex. */
  readonly values: Float32Array;
  readonly quadrics: Float32Array;
  /** `count` weighted gradients (x, y, z and constant) per vertex. */
  readonly gradients: Float32Array;
}

/** Fills the adjacency for the first `indexCount` indices, optionally after a vertex remap. */
function updateAdjacency(
  { offsets, edges }: Adjacency,
  indices: Uint32Array,
  indexCount: number,
  vertexCount: number,
  remap?: Int32Array,
): void {
  // Each vertex counts in the slot after its own, which then becomes its write position.
  offsets.fill(0);
  for (let i = 0; i < indexCount; i++) {
    const v = indices[i];
    offsets[(remap ? remap[v] : v) + 1]++;
  }
  let offset = 0;
  for (let i = 1; i <= vertexCount; i++) {
    const count = offsets[i];
    offsets[i] = offset;
    offset += count;
  }
  for (let i = 0; i < indexCount; i += 3) {
    let a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    if (remap) {
      a = remap[a];
      b = remap[b];
      c = remap[c];
    }
    let edge = offsets[a + 1]++ * 2;
    edges[edge] = b;
    edges[edge + 1] = c;
    edge = offsets[b + 1]++ * 2;
    edges[edge] = c;
    edges[edge + 1] = a;
    edge = offsets[c + 1]++ * 2;
    edges[edge] = a;
    edges[edge + 1] = b;
  }
}

/** Maps each vertex to the first one with the same position. */
function buildPositionRemap(positions: Float32Array, count: number) {
  const bits = new Uint32Array(
      positions.buffer,
      positions.byteOffset,
      positions.length,
    ),
    remap = new Int32Array(count),
    wedge = new Int32Array(count);
  let buckets = 1;
  while (buckets < count + count / 4) buckets *= 2;
  const table = new Int32Array(buckets).fill(NONE),
    mask = buckets - 1;
  for (let i = 0; i < count; i++) {
    let x = bits[i * 3],
      y = bits[i * 3 + 1],
      z = bits[i * 3 + 2];
    // In-place edits bypass BufferGeometry's constructor checks. Reject them
    // before probing: repeated NaNs hash alike but never compare equal.
    if (
      !Number.isFinite(positions[i * 3]) ||
      !Number.isFinite(positions[i * 3 + 1]) ||
      !Number.isFinite(positions[i * 3 + 2])
    ) {
      throw new RangeError(`Mesh position ${String(i)} must be finite.`);
    }
    // meshoptimizer v1.3 PositionHasher::equal compares floats. Normalize
    // signed zero for the hash so +0 and -0 reach the same probe sequence.
    if (x === 0x80000000) x = 0;
    if (y === 0x80000000) y = 0;
    if (z === 0x80000000) z = 0;
    x ^= x >>> 17;
    y ^= y >>> 17;
    z ^= z >>> 17;
    let bucket =
      (Math.imul(x, 73856093) ^
        Math.imul(y, 19349663) ^
        Math.imul(z, 83492791)) &
      mask;
    for (let probe = 1; ; probe++) {
      const item = table[bucket];
      if (item === NONE) {
        table[bucket] = remap[i] = i;
        break;
      }
      if (
        positions[item * 3] === positions[i * 3] &&
        positions[item * 3 + 1] === positions[i * 3 + 1] &&
        positions[item * 3 + 2] === positions[i * 3 + 2]
      ) {
        remap[i] = item;
        break;
      }
      bucket = (bucket + probe) & mask;
    }
  }
  for (let i = 0; i < count; i++) wedge[i] = i;
  for (let i = 0; i < count; i++) {
    const r = remap[i];
    if (r !== i) {
      wedge[i] = wedge[r];
      wedge[r] = i;
    }
  }
  return { remap, wedge };
}

function hasEdge({ offsets, edges }: Adjacency, a: number, b: number): boolean {
  for (let i = offsets[a], end = offsets[a + 1]; i < end; i++)
    if (edges[i * 2] === b) return true;
  return false;
}

/** Finds the kind and the open edges of every vertex. */
function classifyVertices(
  adjacency: Adjacency,
  remap: Int32Array,
  wedge: Int32Array,
): Topology {
  const count = remap.length,
    { offsets, edges } = adjacency,
    kind = new Uint8Array(count),
    // Open outgoing and incoming edges. A vertex with several refers to itself.
    loop = new Int32Array(count).fill(NONE),
    loopback = new Int32Array(count).fill(NONE);
  for (let vertex = 0; vertex < count; vertex++)
    for (let j = offsets[vertex], end = offsets[vertex + 1]; j < end; j++) {
      const target = edges[j * 2];
      if (target === vertex) {
        // A degenerate triangle could close another triangle's open edge.
        loopback[vertex] = loop[vertex] = vertex;
      } else if (!hasEdge(adjacency, target, vertex)) {
        loopback[target] = loopback[target] === NONE ? vertex : target;
        loop[vertex] = loop[vertex] === NONE ? target : vertex;
      }
    }

  for (let i = 0; i < count; i++) {
    if (remap[i] !== i) {
      kind[i] = kind[remap[i]];
      continue;
    }
    const w = wedge[i],
      incoming = loopback[i],
      outgoing = loop[i];
    if (w === i) {
      if (incoming === NONE && outgoing === NONE) kind[i] = MANIFOLD;
      else if (
        incoming !== NONE &&
        outgoing !== NONE &&
        remap[incoming] === remap[outgoing] &&
        incoming !== i
      )
        // Both ends of a seam meet here, so the seam can collapse onto this vertex.
        kind[i] = SEAM;
      else kind[i] = incoming !== i && outgoing !== i ? BORDER : LOCKED;
    } else if (wedge[w] === i) {
      const incomingW = loopback[w],
        outgoingW = loop[w];
      // Each side of a seam has one open edge, and the edges connect the same positions.
      kind[i] =
        incoming !== NONE &&
        incoming !== i &&
        outgoing !== NONE &&
        outgoing !== i &&
        incomingW !== NONE &&
        incomingW !== w &&
        outgoingW !== NONE &&
        outgoingW !== w &&
        remap[incoming] === remap[outgoingW] &&
        remap[outgoing] === remap[incomingW] &&
        remap[incoming] !== remap[outgoing]
          ? SEAM
          : LOCKED;
    } else kind[i] = LOCKED;
  }
  return { remap, wedge, kind, loop, loopback };
}

/** Moves the positions to the origin and scales their largest extent to one. */
function rescalePositions(source: Float32Array): Float32Array {
  const result = new Float32Array(source.length),
    low = new Float32Array(3).fill(FLOAT_MAX),
    high = new Float32Array(3).fill(-FLOAT_MAX);
  for (let i = 0; i < source.length; i++) {
    const value = source[i],
      axis = i % 3;
    if (low[axis] > value) low[axis] = value;
    if (high[axis] < value) high[axis] = value;
  }
  let extent = 0;
  for (let axis = 0; axis < 3; axis++) {
    const size = f(high[axis] - low[axis]);
    if (!(size < extent)) extent = size;
  }
  const scale = extent === 0 ? 0 : f(1 / extent);
  for (let i = 0; i < source.length; i++)
    result[i] = f(source[i] - low[i % 3]) * scale;
  return result;
}

/** Adds `size` floats of one stream to another. */
function add(
  target: Float32Array,
  to: number,
  source: Float32Array,
  from: number,
  size: number,
): void {
  for (let i = 0; i < size; i++) target[to + i] += source[from + i];
}

/** Adds `size` floats to three corners of the same stream. */
function addToCorners(
  target: Float32Array,
  a: number,
  b: number,
  c: number,
  source: Float32Array,
  size: number,
): void {
  a *= size;
  b *= size;
  c *= size;
  for (let i = 0; i < size; i++) {
    const value = source[i];
    target[a + i] += value;
    target[b + i] += value;
    target[c + i] += value;
  }
}

function length3(x: number, y: number, z: number): number {
  return f(Math.sqrt(f(f(f(x * x) + f(y * y)) + f(z * z))));
}

function dot3(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  return f(f(f(ax * bx) + f(ay * by)) + f(az * bz));
}

/** Writes the weighted squared distance to the plane ax + by + cz + d. */
function quadricFromPlane(
  q: Float32Array,
  a: number,
  b: number,
  c: number,
  d: number,
  w: number,
): void {
  const aw = f(a * w),
    bw = f(b * w),
    cw = f(c * w),
    dw = f(d * w);
  q[0] = a * aw;
  q[1] = b * bw;
  q[2] = c * cw;
  q[3] = a * bw;
  q[4] = a * cw;
  q[5] = b * cw;
  q[6] = a * dw;
  q[7] = b * dw;
  q[8] = c * dw;
  q[9] = d * dw;
  q[WEIGHT] = w;
}

/** Writes the quadric of a triangle's plane, weighted by the root of its doubled area. */
function quadricFromTriangle(
  q: Float32Array,
  p: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  weight: number,
): void {
  const x = p[i0],
    y = p[i0 + 1],
    z = p[i0 + 2],
    x1 = f(p[i1] - x),
    y1 = f(p[i1 + 1] - y),
    z1 = f(p[i1 + 2] - z),
    x2 = f(p[i2] - x),
    y2 = f(p[i2 + 1] - y),
    z2 = f(p[i2 + 2] - z);
  let nx = f(f(y1 * z2) - f(z1 * y2)),
    ny = f(f(z1 * x2) - f(x1 * z2)),
    nz = f(f(x1 * y2) - f(y1 * x2));
  const area = length3(nx, ny, nz);
  if (area > 0) {
    nx = f(nx / area);
    ny = f(ny / area);
    nz = f(nz / area);
  }
  const distance = dot3(nx, ny, nz, x, y, z);
  quadricFromPlane(q, nx, ny, nz, -distance, f(f(Math.sqrt(area)) * weight));
}

/** Writes the quadric of the plane through edge i0-i1, perpendicular to the triangle. */
function quadricFromEdge(
  q: Float32Array,
  p: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  weight: number,
): void {
  const x = p[i0],
    y = p[i0 + 1],
    z = p[i0 + 2],
    x1 = f(p[i1] - x),
    y1 = f(p[i1 + 1] - y),
    z1 = f(p[i1 + 2] - z),
    squared = dot3(x1, y1, z1, x1, y1, z1),
    x2 = f(p[i2] - x),
    y2 = f(p[i2 + 1] - y),
    z2 = f(p[i2 + 2] - z),
    along = dot3(x2, y2, z2, x1, y1, z1);
  let nx = f(f(x2 * squared) - f(x1 * along)),
    ny = f(f(y2 * squared) - f(y1 * along)),
    nz = f(f(z2 * squared) - f(z1 * along));
  const size = length3(nx, ny, nz);
  if (size > 0) {
    nx = f(nx / size);
    ny = f(ny / size);
    nz = f(nz / size);
  }
  const distance = dot3(nx, ny, nz, x, y, z);
  quadricFromPlane(q, nx, ny, nz, -distance, f(f(Math.sqrt(squared)) * weight));
}

/** Sums the face, regularization and open-edge quadrics of each position. */
function buildPositionQuadrics(
  indices: Uint32Array,
  p: Float32Array,
  { remap, kind, loop, loopback }: Topology,
): Float32Array {
  const quadrics = new Float32Array(remap.length * QUADRIC),
    q = new Float32Array(QUADRIC),
    plane = new Float32Array(QUADRIC);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i],
      i1 = indices[i + 1],
      i2 = indices[i + 2];
    quadricFromTriangle(q, p, i0 * 3, i1 * 3, i2 * 3, 1);
    addToCorners(quadrics, remap[i0], remap[i1], remap[i2], q, QUADRIC);
  }

  // A small distance to the original point keeps flat regions stable.
  const factor = f(1e-7);
  for (let i = 0; i < remap.length; i++) {
    if (remap[i] !== i) continue;
    const o = i * QUADRIC,
      x = p[i * 3],
      y = p[i * 3 + 1],
      z = p[i * 3 + 2],
      w = f(quadrics[o + WEIGHT] * factor);
    quadrics[o] += w;
    quadrics[o + 1] += w;
    quadrics[o + 2] += w;
    quadrics[o + 6] += f(-x * w);
    quadrics[o + 7] += f(-y * w);
    quadrics[o + 8] += f(-z * w);
    quadrics[o + 9] += f(dot3(x, y, z, x, y, z) * w);
    quadrics[o + WEIGHT] += w;
  }

  for (let i = 0; i < indices.length; i += 3)
    for (let e = 0; e < 3; e++) {
      const i0 = indices[i + e],
        i1 = indices[i + ((e + 1) % 3)],
        k0 = kind[i0],
        k1 = kind[i1];
      if (k0 === MANIFOLD || k1 === MANIFOLD) continue;
      if (k0 === LOCKED && k1 === LOCKED) continue;
      if (k0 !== LOCKED && loop[i0] !== i1) continue;
      if (k1 !== LOCKED && loopback[i1] !== i0) continue;
      const i2 = indices[i + ((e + 2) % 3)],
        // A seam edge is visited from both sides.
        weight = k0 === SEAM || k1 === SEAM ? 0.5 : 10;
      quadricFromEdge(q, p, i0 * 3, i1 * 3, i2 * 3, weight);
      quadricFromTriangle(plane, p, i0 * 3, i1 * 3, i2 * 3, weight);
      plane[WEIGHT] = 0;
      add(q, 0, plane, 0, QUADRIC);
      add(quadrics, remap[i0] * QUADRIC, q, 0, QUADRIC);
      add(quadrics, remap[i1] * QUADRIC, q, 0, QUADRIC);
    }
  return quadrics;
}

/** Sums the squared difference to each triangle's interpolated attributes. */
function buildAttributes(
  indices: Uint32Array,
  p: Float32Array,
  source: Float32Array,
  weights: readonly number[],
): Attributes {
  const count = weights.length,
    stride = count * 4,
    vertexCount = p.length / 3,
    values = new Float32Array(source.length),
    quadrics = new Float32Array(vertexCount * QUADRIC),
    gradients = new Float32Array(vertexCount * stride),
    q = new Float32Array(QUADRIC),
    g = new Float32Array(stride);
  for (let i = 0; i < source.length; i++)
    values[i] = source[i] * f(weights[i % count]);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i],
      i1 = indices[i + 1],
      i2 = indices[i + 2],
      x = p[i0 * 3],
      y = p[i0 * 3 + 1],
      z = p[i0 * 3 + 2],
      x1 = f(p[i1 * 3] - x),
      y1 = f(p[i1 * 3 + 1] - y),
      z1 = f(p[i1 * 3 + 2] - z),
      x2 = f(p[i2 * 3] - x),
      y2 = f(p[i2 * 3 + 1] - y),
      z2 = f(p[i2 * 3 + 2] - z),
      nx = f(f(y1 * z2) - f(z1 * y2)),
      ny = f(f(z1 * x2) - f(x1 * z2)),
      nz = f(f(x1 * y2) - f(y1 * x2)),
      w = f(length3(nx, ny, nz) * 0.5),
      // Gradients come from the barycentric coordinates of the triangle.
      d00 = dot3(x1, y1, z1, x1, y1, z1),
      d01 = dot3(x1, y1, z1, x2, y2, z2),
      d11 = dot3(x2, y2, z2, x2, y2, z2),
      denominator = f(f(d00 * d11) - f(d01 * d01)),
      inverse = denominator === 0 ? 0 : f(1 / denominator),
      gx1 = f(f(f(d11 * x1) - f(d01 * x2)) * inverse),
      gx2 = f(f(f(d00 * x2) - f(d01 * x1)) * inverse),
      gy1 = f(f(f(d11 * y1) - f(d01 * y2)) * inverse),
      gy2 = f(f(f(d00 * y2) - f(d01 * y1)) * inverse),
      gz1 = f(f(f(d11 * z1) - f(d01 * z2)) * inverse),
      gz2 = f(f(f(d00 * z2) - f(d01 * z1)) * inverse);
    q.fill(0);
    q[WEIGHT] = w;
    for (let k = 0; k < count; k++) {
      const a0 = values[i0 * count + k],
        a1 = f(values[i1 * count + k] - a0),
        a2 = f(values[i2 * count + k] - a0),
        gx = f(f(gx1 * a1) + f(gx2 * a2)),
        gy = f(f(gy1 * a1) + f(gy2 * a2)),
        gz = f(f(gz1 * a1) + f(gz2 * a2)),
        gw = f(f(f(a0 - f(x * gx)) - f(y * gy)) - f(z * gz));
      q[0] += f(w * f(gx * gx));
      q[1] += f(w * f(gy * gy));
      q[2] += f(w * f(gz * gz));
      q[3] += f(w * f(gy * gx));
      q[4] += f(w * f(gz * gx));
      q[5] += f(w * f(gz * gy));
      q[6] += f(w * f(gx * gw));
      q[7] += f(w * f(gy * gw));
      q[8] += f(w * f(gz * gw));
      q[9] += f(w * f(gw * gw));
      g[k * 4] = w * gx;
      g[k * 4 + 1] = w * gy;
      g[k * 4 + 2] = w * gz;
      g[k * 4 + 3] = w * gw;
    }
    addToCorners(quadrics, i0, i1, i2, q, QUADRIC);
    addToCorners(gradients, i0, i1, i2, g, stride);
  }
  return { count, values, quadrics, gradients };
}

/** Evaluates the quadric of one vertex at the position of another. */
function evaluate(
  q: Float32Array,
  vertex: number,
  p: Float32Array,
  at: number,
): number {
  const o = vertex * QUADRIC,
    x = p[at * 3],
    y = p[at * 3 + 1],
    z = p[at * 3 + 2],
    rx = f(f(f(q[o + 6] + f(q[o + 3] * y)) * 2) + f(q[o] * x)),
    ry = f(f(f(q[o + 7] + f(q[o + 5] * z)) * 2) + f(q[o + 1] * y)),
    rz = f(f(f(q[o + 8] + f(q[o + 4] * x)) * 2) + f(q[o + 2] * z));
  return f(f(f(q[o + 9] + f(rx * x)) + f(ry * y)) + f(rz * z));
}

/** The mean squared distance error of moving one vertex onto another. */
function positionError(
  quadrics: Float32Array,
  vertex: number,
  p: Float32Array,
  at: number,
): number {
  const weight = quadrics[vertex * QUADRIC + WEIGHT];
  return f(
    Math.abs(evaluate(quadrics, vertex, p, at)) *
      (weight === 0 ? 0 : f(1 / weight)),
  );
}

/** The squared attribute error of moving one vertex onto another. */
function attributeError(
  { count, values, quadrics, gradients: g }: Attributes,
  vertex: number,
  p: Float32Array,
  at: number,
): number {
  const x = p[at * 3],
    y = p[at * 3 + 1],
    z = p[at * 3 + 2],
    weight = quadrics[vertex * QUADRIC + WEIGHT];
  let error = evaluate(quadrics, vertex, p, at),
    o = vertex * count * 4;
  for (let k = 0; k < count; k++, o += 4) {
    const a = values[at * count + k],
      gradient = f(
        f(f(f(x * g[o]) + f(y * g[o + 1])) + f(z * g[o + 2])) + g[o + 3],
      );
    error = f(error + f(a * f(f(a * weight) - f(2 * gradient))));
  }
  return Math.abs(error);
}

/** Returns an upper bound for the number of edges that can collapse. */
function collapseCapacity(
  { offsets }: Adjacency,
  indexCount: number,
  kind: Uint8Array,
): number {
  let paired = 0;
  for (let i = 0; i < kind.length; i++)
    if (kind[i] === MANIFOLD || kind[i] === SEAM)
      paired += offsets[i + 1] - offsets[i];
  // The extra slots allow one overflow check per triangle.
  return indexCount - Math.floor(paired / 2) + 3;
}

/** Collects the edges that can collapse, in index order. */
function pickCollapses(
  { from, to, bidirectional }: Collapses,
  indices: Uint32Array,
  indexCount: number,
  { remap, kind, loop, loopback }: Topology,
): number {
  let count = 0;
  for (let i = 0; i < indexCount; i += 3) {
    if (count + 3 > from.length) break;
    for (let e = 0; e < 3; e++) {
      const i0 = indices[i + e],
        i1 = indices[e === 2 ? i : i + e + 1],
        r0 = remap[i0],
        r1 = remap[i1];
      if (r0 === r1) continue;
      const k0 = kind[i0],
        k1 = kind[i1],
        forward = CAN_COLLAPSE[k0 * 4 + k1],
        backward = CAN_COLLAPSE[k1 * 4 + k0];
      if (!(forward | backward)) continue;
      // Paired edges occur twice.
      if (HAS_OPPOSITE[k0 * 4 + k1] && r1 > r0) continue;
      // Two border or seam vertices without an open edge between them are on different loops.
      if ((k0 === BORDER || k0 === SEAM) && k1 !== MANIFOLD && loop[i0] !== i1)
        continue;
      if (
        (k1 === BORDER || k1 === SEAM) &&
        k0 !== MANIFOLD &&
        loopback[i1] !== i0
      )
        continue;
      from[count] = forward ? i0 : i1;
      to[count] = forward ? i1 : i0;
      bidirectional[count++] = forward & backward;
    }
  }
  return count;
}

/** The other side of a seam vertex's target. */
function seamTarget(
  { wedge, loop, loopback }: Topology,
  from: number,
  to: number,
): number {
  const pair = wedge[from],
    target = loop[from] === to ? loopback[pair] : loop[pair];
  return target === NONE ? wedge[to] : target;
}

/** Computes the error of each collapse and picks the better direction. */
function rankCollapses(
  { from, to, bidirectional, error }: Collapses,
  count: number,
  p: Float32Array,
  quadrics: Float32Array,
  attributes: Attributes | undefined,
  topology: Topology,
): void {
  const { remap, wedge, kind } = topology;
  for (let i = 0; i < count; i++) {
    const i0 = from[i],
      i1 = to[i],
      both = bidirectional[i];
    let e0 = positionError(quadrics, remap[i0], p, i1),
      e1 = both ? positionError(quadrics, remap[i1], p, i0) : FLOAT_MAX;
    if (attributes) {
      const seam = kind[i0] === SEAM,
        // Both sides of a seam move together.
        s0 = seam ? wedge[i0] : i0,
        s1 = seam ? seamTarget(topology, i0, i1) : i1;
      e0 = f(e0 + attributeError(attributes, i0, p, i1));
      if (seam) e0 = f(e0 + attributeError(attributes, s0, p, s1));
      // More terms cannot make this direction the better one.
      if (both && e1 < e0) {
        e1 = f(e1 + attributeError(attributes, i1, p, i0));
        if (seam) e1 = f(e1 + attributeError(attributes, s1, p, s0));
      }
    }
    if (both && e1 < e0) {
      from[i] = i1;
      to[i] = i0;
    }
    error[i] = e1 < e0 ? e1 : e0;
  }
}

/** Orders collapses by the exponent and the top four mantissa bits of their error. */
function sortCollapses(
  order: Int32Array,
  bits: Int32Array,
  count: number,
  histogram: Int32Array,
): void {
  const last = histogram.length - 1;
  histogram.fill(0);
  for (let i = 0; i < count; i++) {
    const key = (bits[i] << 1) >>> 20;
    histogram[key < last ? key : last]++;
  }
  let sum = 0;
  for (let i = 0; i <= last; i++) {
    const size = histogram[i];
    histogram[i] = sum;
    sum += size;
  }
  for (let i = 0; i < count; i++) {
    const key = (bits[i] << 1) >>> 20;
    order[histogram[key < last ? key : last]++] = i;
  }
}

/** Whether moving vertex `from` to `to` turns an adjacent triangle by more than about 75 degrees. */
function flipsTriangle(
  { offsets, edges }: Adjacency,
  p: Float32Array,
  collapsed: Int32Array,
  from: number,
  to: number,
): boolean {
  const cx = p[from * 3],
    cy = p[from * 3 + 1],
    cz = p[from * 3 + 2],
    dx = p[to * 3],
    dy = p[to * 3 + 1],
    dz = p[to * 3 + 2];
  for (let i = offsets[from], end = offsets[from + 1]; i < end; i++) {
    const a = collapsed[edges[i * 2]],
      b = collapsed[edges[i * 2 + 1]];
    if (a === to || b === to || a === b) continue;
    const ax = p[a * 3],
      ay = p[a * 3 + 1],
      az = p[a * 3 + 2],
      bx = f(p[b * 3] - ax),
      by = f(p[b * 3 + 1] - ay),
      bz = f(p[b * 3 + 2] - az),
      x0 = f(cx - ax),
      y0 = f(cy - ay),
      z0 = f(cz - az),
      x1 = f(dx - ax),
      y1 = f(dy - ay),
      z1 = f(dz - az),
      nx0 = f(f(by * z0) - f(bz * y0)),
      ny0 = f(f(bz * x0) - f(bx * z0)),
      nz0 = f(f(bx * y0) - f(by * x0)),
      nx1 = f(f(by * z1) - f(bz * y1)),
      ny1 = f(f(bz * x1) - f(bx * z1)),
      nz1 = f(f(bx * y1) - f(by * x1)),
      size = f(
        dot3(nx0, ny0, nz0, nx0, ny0, nz0) * dot3(nx1, ny1, nz1, nx1, ny1, nz1),
      );
    if (dot3(nx0, ny0, nz0, nx1, ny1, nz1) <= f(0.25 * f(Math.sqrt(size))))
      return true;
  }
  return false;
}

/**
 * Applies collapses in order, at most one per vertex, and writes them to
 * `collapsed`. Returns the largest error so far, or -1 without a collapse.
 */
function performCollapses(
  { from, to, error }: Collapses,
  count: number,
  order: Int32Array,
  collapsed: Int32Array,
  locked: Uint8Array,
  topology: Topology,
  p: Float32Array,
  adjacency: Adjacency,
  triangleGoal: number,
  errorLimit: number,
  largest: number,
): number {
  const { remap, wedge, kind } = topology;
  let removed = 0,
    edgeGoal = Math.floor(triangleGoal / 2);
  const minimum = Math.floor(triangleGoal / 6);
  for (let i = 0; i < count; i++) {
    const c = order[i],
      cost = error[c];
    if (cost > errorLimit || removed >= triangleGoal) break;
    // Leave expensive collapses to the next pass, which ranks them again.
    const errorGoal =
      edgeGoal < count ? f(1.5 * error[order[edgeGoal]]) : FLOAT_MAX;
    if (cost > errorGoal && cost > largest && removed > minimum) break;
    const i0 = from[c],
      i1 = to[c],
      r0 = remap[i0],
      r1 = remap[i1];
    if (locked[r0] | locked[r1]) continue;
    if (flipsTriangle(adjacency, p, collapsed, r0, r1)) {
      edgeGoal++;
      continue;
    }
    collapsed[i0] = i1;
    // Where two seam ends meet, the vertex is its own pair and takes this target.
    if (kind[i0] === SEAM) collapsed[wedge[i0]] = seamTarget(topology, i0, i1);
    locked[r0] = 1;
    locked[r1] = 1;
    removed += kind[i0] === BORDER ? 1 : 2;
    if (largest < cost) largest = cost;
  }
  return removed ? largest : -1;
}

/** Adds the quadrics of moved vertices to their targets. */
function mergeQuadrics(
  collapsed: Int32Array,
  quadrics: Float32Array,
  attributes: Attributes | undefined,
  remap: Int32Array,
): void {
  for (let i = 0; i < collapsed.length; i++) {
    const target = collapsed[i];
    if (target === i) continue;
    if (remap[i] === i)
      add(quadrics, remap[target] * QUADRIC, quadrics, i * QUADRIC, QUADRIC);
    if (attributes) {
      const { quadrics: q, gradients: g, count } = attributes;
      add(q, target * QUADRIC, q, i * QUADRIC, QUADRIC);
      add(g, target * count * 4, g, i * count * 4, count * 4);
    }
  }
}

/** Follows collapsed vertices along open edges. */
function remapLoop(loop: Int32Array, collapsed: Int32Array): void {
  for (let i = 0; i < loop.length; i++) {
    const next = loop[i];
    if (next === NONE) continue;
    const target = collapsed[next];
    // The edge collapsed against the direction of the loop.
    if (target === i)
      loop[i] = loop[next] === NONE ? NONE : collapsed[loop[next]];
    else loop[i] = target;
  }
}

/** Rewrites the indices, drops empty triangles and returns the new count. */
function remapIndices(
  indices: Uint32Array,
  count: number,
  collapsed: Int32Array,
  remap: Int32Array,
): number {
  let write = 0;
  for (let i = 0; i < count; i += 3) {
    const a = collapsed[indices[i]],
      b = collapsed[indices[i + 1]],
      c = collapsed[indices[i + 2]],
      ra = remap[a],
      rb = remap[b],
      rc = remap[c];
    if (ra === rb || ra === rc || rb === rc) continue;
    indices[write++] = a;
    indices[write++] = b;
    indices[write++] = c;
  }
  return write;
}

/**
 * Collapses edges until at most `targetIndexCount` indices remain, no edge can
 * collapse, or the relative error exceeds `targetError`. The vertices do not
 * change. `attributes` holds `weights.length` floats per vertex.
 */
export function simplifyIndices(
  source: ArrayLike<number>,
  positions: Float32Array,
  attributes: Float32Array,
  weights: readonly number[],
  targetIndexCount: number,
  targetError: number,
): Uint32Array {
  const indices = Uint32Array.from(source),
    vertexCount = positions.length / 3,
    adjacency = {
      offsets: new Int32Array(vertexCount + 1),
      edges: new Int32Array(indices.length * 2),
    };
  let count = indices.length;
  updateAdjacency(adjacency, indices, count, vertexCount);
  const { remap, wedge } = buildPositionRemap(positions, vertexCount),
    topology = classifyVertices(adjacency, remap, wedge),
    p = rescalePositions(positions),
    quadrics = buildPositionQuadrics(indices, p, topology),
    weighted = weights.length
      ? buildAttributes(indices, p, attributes, weights)
      : undefined,
    capacity = collapseCapacity(adjacency, count, topology.kind),
    collapses = {
      from: new Int32Array(capacity),
      to: new Int32Array(capacity),
      bidirectional: new Uint8Array(capacity),
      error: new Float32Array(capacity),
    },
    errorBits = new Int32Array(collapses.error.buffer),
    order = new Int32Array(capacity),
    // Errors of 2^32 and above share the last bin.
    histogram = new Int32Array(2560),
    collapsed = new Int32Array(vertexCount),
    locked = new Uint8Array(vertexCount),
    errorLimit = f(f(targetError) * f(targetError));
  let largest = 0;
  while (count > targetIndexCount) {
    updateAdjacency(adjacency, indices, count, vertexCount, remap);
    const candidates = pickCollapses(collapses, indices, count, topology);
    if (!candidates) break;
    rankCollapses(collapses, candidates, p, quadrics, weighted, topology);
    sortCollapses(order, errorBits, candidates, histogram);
    for (let i = 0; i < vertexCount; i++) collapsed[i] = i;
    locked.fill(0);
    const error = performCollapses(
      collapses,
      candidates,
      order,
      collapsed,
      locked,
      topology,
      p,
      adjacency,
      Math.floor((count - targetIndexCount) / 3),
      errorLimit,
      largest,
    );
    if (error < 0) break;
    largest = error;
    mergeQuadrics(collapsed, quadrics, weighted, remap);
    remapLoop(topology.loop, collapsed);
    remapLoop(topology.loopback, collapsed);
    count = remapIndices(indices, count, collapsed, remap);
  }
  return indices.slice(0, count);
}

/**
 * Renumbers the vertices in order of first use and rewrites the indices in
 * place. Returns the old number of each new vertex.
 */
export function compactIndices(
  indices: Uint32Array,
  vertexCount: number,
): Uint32Array {
  const remap = new Int32Array(vertexCount).fill(NONE),
    order = new Uint32Array(vertexCount);
  let unique = 0;
  for (let i = 0; i < indices.length; i++) {
    const vertex = indices[i];
    if (remap[vertex] === NONE) {
      remap[vertex] = unique;
      order[unique++] = vertex;
    }
    indices[i] = remap[vertex];
  }
  return order.slice(0, unique);
}
