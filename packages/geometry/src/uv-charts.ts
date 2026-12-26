/*!
 * Chart parameterization adapted from the Three.js r187 unwrapUVs addon.
 * The MIT License
 *
 * Copyright © 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
import { Box2, Vector2, Vector3 } from "@fourjs/math";
import type { BufferGeometry } from "./buffer-geometry.js";
import { solveLSCM, triangleFrame } from "./uv-conformal.js";
/** Distortion limits and atlas scale shared by the chart solvers. */
export interface ChartSettings {
  mode: "normal" | "lightmap";
  useInputUVs: boolean;
  maxStretch: number;
  maxAreaRatio: number;
  resolution: number;
  padding: number;
}
/** The original triangle, its welded corners and adjacent face IDs. */
export interface AtlasFace {
  vertices: number[];
  welds: number[];
  normal: Vector3;
  area: number;
  ignored: boolean;
  neighbors: number[];
}
/** World-space chart topology and face assignments for one source mesh. */
export interface AtlasRecord {
  geometry: BufferGeometry;
  points: Vector3[];
  faces: AtlasFace[];
  vertexKeys: (number | string)[];
  faceCharts: Int32Array;
}
/** A connected surface patch with its parameterization and packed pixel rectangle. */
export interface Chart {
  record: AtlasRecord;
  faces: number[];
  vertexMap: Map<string | number, number>;
  uv: number[][];
  worldArea: number;
  width: number;
  height: number;
  positions: Vector3[];
  triangles: number[][];
  outputUV: number[][];
  dropped: Set<number>;
  box: { x: number; y: number; width: number; height: number };
}
/** Collects connected face patches within the angular limit of each seed. */
export function growCharts(
  record: AtlasRecord,
  settings: ChartSettings,
): number[][] {
  const assigned = new Uint8Array(record.faces.length),
    charts = [];
  // Lightmap charts use planar projection; keep the costlier LSCM charts smaller.
  const limit = settings.mode === "lightmap" ? 8192 : 2048;
  // Wider normal cones in normal mode give LSCM useful curved patches to solve.
  const cosine =
    settings.useInputUVs && record.geometry.uvs
      ? -1
      : settings.mode === "normal"
        ? 0.35
        : 1 / settings.maxStretch;
  for (let seed = 0; seed < assigned.length; seed++) {
    if (assigned[seed] || record.faces[seed].ignored) continue;
    const faces = [seed],
      normal = record.faces[seed].normal;
    assigned[seed] = 1;
    for (let i = 0; i < faces.length && faces.length < limit; i++) {
      for (const neighbor of record.faces[faces[i]].neighbors) {
        if (
          assigned[neighbor] ||
          record.faces[neighbor].normal.dot(normal) < cosine
        )
          continue;
        assigned[neighbor] = 1;
        faces.push(neighbor);
        if (faces.length === limit) break;
      }
    }

    charts.push(faces);
  }

  return charts;
}

/** Assigns a planar or conformal map to a patch, subdividing distorted islands. */
export function parameterize(
  record: AtlasRecord,
  faces: number[],
  settings: ChartSettings,
  charts: Chart[],
): void {
  const normal = new Vector3();
  for (const f of faces)
    normal.addScaledVector(record.faces[f].normal, record.faces[f].area);
  normal.normalize();
  const axis =
    Math.abs(normal.x) < 0.8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const u = axis.cross(normal).normalize(),
    v = new Vector3().crossVectors(normal, u);
  const vertexMap = new Map<string | number, number>(),
    positions: Vector3[] = [],
    uv: number[][] = [],
    triangles: number[][] = [];
  const useInput = settings.useInputUVs && record.geometry.uvs;
  const origin = record.points[record.faces[faces[0]].vertices[0]];
  let worldArea = 0;
  for (const f of faces) {
    const face = record.faces[f];
    worldArea += face.area;
    triangles.push(
      face.vertices.map((vertex) => {
        const key = record.vertexKeys[vertex];
        if (!vertexMap.has(key)) {
          vertexMap.set(key, positions.length);
          const p = record.points[vertex].clone().sub(origin);
          positions.push(p);
          uv.push(
            useInput
              ? [useInput[2 * vertex], useInput[2 * vertex + 1]]
              : [p.dot(u), p.dot(v)],
          );
        }

        return vertexMap.get(key)!;
      }),
    );
  }

  if (
    useInput &&
    triangles.reduce(
      (sum, tri) => sum + cross2(uv[tri[0]], uv[tri[1]], uv[tri[2]]),
      0,
    ) < 0
  ) {
    for (const p of uv) p[1] = -p[1];
  }

  let candidate = uv;
  const initialQuality = checkChart(
    positions,
    triangles,
    uv,
    worldArea,
    settings,
  );
  let quality = initialQuality;
  if (
    settings.mode === "normal" &&
    faces.length > 1 &&
    !(initialQuality && (useInput || initialQuality.maxStretch < 1.000001))
  ) {
    const conformal = solveLSCM(positions, triangles, uv);
    const conformalQuality =
      conformal &&
      checkChart(positions, triangles, conformal, worldArea, settings);
    if (conformalQuality) {
      candidate = conformal;
      quality = conformalQuality;
    }
  }

  if (!quality) {
    if (useInput && (settings.mode === "lightmap" || faces.length === 1)) {
      // Reproject a rejected lightmap island before splitting its authored UVs
      // into one chart per triangle. Normal mode already tries LSCM above.
      parameterize(record, faces, { ...settings, useInputUVs: false }, charts);
      return;
    }

    if (faces.length === 1) {
      record.faces[faces[0]].ignored = true;
      return;
    }

    splitFaces(record, faces, settings, charts);
    return;
  }

  const scale = Math.sqrt(worldArea / quality.area);
  for (const p of candidate) {
    p[0] *= scale;
    p[1] *= scale;
  }

  // Principal-axis alignment reduces rectangle waste without reflection.
  alignChart(candidate);
  const bounds = getBounds(candidate);
  for (const p of candidate) {
    p[0] -= bounds.min.x;
    p[1] -= bounds.min.y;
  }

  charts.push({
    record,
    faces,
    vertexMap,
    uv: candidate,
    worldArea,
    width: bounds.max.x - bounds.min.x,
    height: bounds.max.y - bounds.min.y,
    positions,
    triangles,
    outputUV: [],
    dropped: new Set(),
    box: { x: 0, y: 0, width: 0, height: 0 },
  });
}

/** Bisects an island and parameterizes each resulting connected component. */
export function splitFaces(
  record: AtlasRecord,
  faces: number[],
  settings: ChartSettings,
  charts: Chart[],
): void {
  const half = Math.floor(faces.length / 2);
  for (const subset of [faces.slice(0, half), faces.slice(half)]) {
    for (const component of connectedComponents(record, subset))
      parameterize(record, component, settings, charts);
  }
}

function connectedComponents(record: AtlasRecord, faces: number[]): number[][] {
  const remaining = new Set(faces),
    components = [];
  for (const seed of faces) {
    if (!remaining.delete(seed)) continue;
    const component = [seed];
    for (let i = 0; i < component.length; i++) {
      for (const neighbor of record.faces[component[i]].neighbors) {
        if (remaining.delete(neighbor)) component.push(neighbor);
      }
    }

    components.push(component);
  }

  return components;
}

function checkChart(
  positions: Vector3[],
  triangles: number[][],
  uv: number[][],
  worldArea: number,
  settings: ChartSettings,
): { area: number; maxStretch: number } | null {
  if (uv.some((p) => !Number.isFinite(p[0] + p[1]))) return null;
  let area = 0,
    maxStretch = 1,
    minRatio = Infinity,
    maxRatio = 0;
  for (const tri of triangles) {
    const { length, x, y, cross } = triangleFrame(positions, tri);
    const [p, q, r] = tri.map((i) => uv[i]);
    const determinant = cross2(p, q, r);
    if (!(determinant > 0)) return null;
    area += determinant * 0.5;
    const ux = (q[0] - p[0]) / length,
      vx = (q[1] - p[1]) / length;
    const uy = (r[0] - p[0] - ux * x) / y,
      vy = (r[1] - p[1] - vx * x) / y;
    const aa = ux * ux + vx * vx,
      bb = uy * uy + vy * vy,
      cc = ux * uy + vx * vy;
    const trace = aa + bb,
      difference = aa - bb,
      delta = Math.sqrt(difference * difference + 4 * cc * cc);
    // Use determinant for the small eigenvalue to avoid subtractive cancellation.
    const largest = (trace + delta) * 0.5;
    const jacobianDet = determinant / cross;
    const stretch = largest / jacobianDet;
    if (!Number.isFinite(stretch) || stretch > settings.maxStretch * (1 + 1e-8))
      return null;
    maxStretch = Math.max(maxStretch, stretch);
    minRatio = Math.min(minRatio, jacobianDet);
    maxRatio = Math.max(maxRatio, jacobianDet);
  }

  const mean = area / worldArea;
  if (
    minRatio / mean < 1 / settings.maxAreaRatio - 1e-8 ||
    maxRatio / mean > settings.maxAreaRatio + 1e-8
  )
    return null;
  if (hasOverlap(uv, triangles)) return null;
  return { area, maxStretch };
}

function cross2(a: number[], b: number[], c: number[]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function getBounds(points: number[][]): Box2 {
  const bounds = new Box2(),
    point = new Vector2();
  for (const p of points) bounds.expandByPoint(point.set(p[0], p[1]));
  return bounds;
}

/** Internal broad phase. Optional counters distinguish interval visits from SAT tests. */
export function hasOverlap(
  uv: number[][],
  triangles: number[][],
  counts?: { visits: number; candidates: number },
): boolean {
  if (triangles.length < 2) return false;
  const bounds = getBounds(uv);
  const extent = Math.max(
    bounds.max.x - bounds.min.x,
    bounds.max.y - bounds.min.y,
  );
  const epsilon = extent * 1e-10;
  // A long diagonal sliver spans both coordinate axes. Also try sweeping
  // along a normal to the chart's longest edge, across those slivers.
  let longest = 0,
    nx = 0,
    ny = 0;
  for (const tri of triangles) {
    for (let i = 0; i < 3; i++) {
      const a = uv[tri[i]],
        b = uv[tri[(i + 1) % 3]];
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = dx * dx + dy * dy;
      if (length > longest) {
        longest = length;
        nx = -dy;
        ny = dx;
      }
    }
  }
  // Bound rounding in both products and the addition before pruning. Keep
  // touching intervals for SAT, including pairs on a shared chart edge.
  const pad =
    16 *
    Number.EPSILON *
    (Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x)) * Math.abs(nx) +
      Math.max(Math.abs(bounds.min.y), Math.abs(bounds.max.y)) * Math.abs(ny));
  const widths = [0, 0, 0],
    low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity];
  const boxes = triangles.map((tri) => {
    const points = tri.map((i) => uv[i]);
    const [a, b, c] = points;
    const pa = a[0] * nx + a[1] * ny,
      pb = b[0] * nx + b[1] * ny,
      pc = c[0] * nx + c[1] * ny;
    const min = [
      Math.min(a[0], b[0], c[0]),
      Math.min(a[1], b[1], c[1]),
      Math.min(pa, pb, pc) - pad,
    ];
    const max = [
      Math.max(a[0], b[0], c[0]),
      Math.max(a[1], b[1], c[1]),
      Math.max(pa, pb, pc) + pad,
    ];
    for (let axis = 0; axis < 3; axis++) {
      low[axis] = Math.min(low[axis], min[axis]);
      high[axis] = Math.max(high[axis], max[axis]);
      widths[axis] += max[axis] - min[axis];
    }
    return { points, min, max };
  });
  // Prefer the least total interval width relative to the projected span.
  // Sort temporary boxes only. Chart faces and seam remaps retain their order.
  let axis = 0;
  for (let k = 1; k < 3; k++) {
    if (
      widths[k] / (high[k] - low[k]) <
      widths[axis] / (high[axis] - low[axis])
    )
      axis = k;
  }
  boxes.sort((a, b) => a.min[axis] - b.min[axis]);
  const u = (axis + 1) % 3,
    v = (axis + 2) % 3;
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (b.min[axis] > a.max[axis]) break;
      if (counts) counts.visits++;
      if (
        a.max[u] < b.min[u] ||
        b.max[u] < a.min[u] ||
        a.max[v] < b.min[v] ||
        b.max[v] < a.min[v]
      )
        continue;
      if (counts) counts.candidates++;
      if (overlapSAT(a.points, b.points, epsilon)) return true;
    }
  }
  return false;
}

// Strict interior intersection: shared edges and vertices are allowed.
function overlapSAT(a: number[][], b: number[][], epsilon: number): boolean {
  for (const tri of [a, b]) {
    for (let j = 0; j < 3; j++) {
      const p = tri[j],
        q = tri[(j + 1) % 3];
      const nx = p[1] - q[1],
        ny = q[0] - p[0];
      let minA = Infinity,
        maxA = -Infinity,
        minB = Infinity,
        maxB = -Infinity;
      for (let k = 0; k < 3; k++) {
        const da = a[k][0] * nx + a[k][1] * ny,
          db = b[k][0] * nx + b[k][1] * ny;
        minA = Math.min(minA, da);
        maxA = Math.max(maxA, da);
        minB = Math.min(minB, db);
        maxB = Math.max(maxB, db);
      }

      if (
        Math.min(maxA, maxB) - Math.max(minA, minB) <=
        epsilon * Math.sqrt(nx * nx + ny * ny)
      )
        return false;
    }
  }

  return true;
}

function alignChart(uv: number[][]): void {
  let x = 0,
    y = 0,
    xx = 0,
    yy = 0,
    xy = 0;
  for (const p of uv) {
    x += p[0];
    y += p[1];
  }

  x /= uv.length;
  y /= uv.length;
  for (const p of uv) {
    xx += (p[0] - x) ** 2;
    yy += (p[1] - y) ** 2;
    xy += (p[0] - x) * (p[1] - y);
  }

  const angle = 0.5 * Math.atan2(2 * xy, xx - yy),
    cosine = Math.cos(angle),
    sine = Math.sin(angle);
  const rotated = uv.map((p) => [
    cosine * p[0] + sine * p[1],
    -sine * p[0] + cosine * p[1],
  ]);
  const a = getBounds(uv),
    b = getBounds(rotated);
  if (
    (b.max.x - b.min.x) * (b.max.y - b.min.y) <
    (a.max.x - a.min.x) * (a.max.y - a.min.y)
  ) {
    for (let i = 0; i < uv.length; i++) uv[i] = rotated[i];
  }
}

/** Tests packed Float32 UVs and records any faces too small to survive rounding. */
export function validateFloat32Chart(
  chart: Chart,
  settings: ChartSettings,
  density: number,
): true | null {
  const border = settings.padding + 0.5;
  chart.outputUV = chart.uv.map((p) => [
    Math.fround((chart.box.x + border + p[0] * density) / settings.resolution),
    Math.fround((chart.box.y + border + p[1] * density) / settings.resolution),
  ]);
  // Validate the coordinates the GPU actually receives, not just the solver's
  // doubles. Slivers can collapse or reverse after atlas translation/rounding.
  const limits = {
    ...settings,
    maxStretch: settings.maxStretch * (1 + 5e-4),
    maxAreaRatio: settings.maxAreaRatio * (1 + 5e-4),
  };
  // Drops are recomputed on every pass, so a repack at another density can restore them.
  chart.dropped = new Set();
  if (
    checkChart(
      chart.positions,
      chart.triangles,
      chart.outputUV,
      chart.worldArea,
      limits,
    )
  )
    return true;

  // Drop failing single faces and subtexel faces; anything else needs a split.
  const triangles = [];
  let worldArea = chart.worldArea;
  for (let i = 0; i < chart.triangles.length; i++) {
    const triangle = chart.triangles[i],
      face = chart.record.faces[chart.faces[i]];
    if (
      chart.triangles.length === 1 ||
      (face.area * density * density < 1 &&
        !checkChart(
          chart.positions,
          [triangle],
          chart.outputUV,
          face.area,
          limits,
        ))
    ) {
      chart.dropped.add(i);
      worldArea -= face.area;
    } else {
      triangles.push(triangle);
    }
  }

  return triangles.length === 0 ||
    checkChart(chart.positions, triangles, chart.outputUV, worldArea, limits)
    ? true
    : null;
}
