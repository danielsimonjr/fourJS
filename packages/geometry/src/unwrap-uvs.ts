/*! Mesh chart topology and seam mapping adapted from Three.js r187. Copyright © 2010–2026 three.js authors. MIT license and permission notice in uv-charts.ts. */
import { Vector3, type Matrix4 } from "@fourjs/math";
import {
  BufferGeometry,
  copyGeometryDrawState,
  copyGeometryStreams,
} from "./buffer-geometry.js";
import { createIndices } from "./primitive-support.js";
import {
  growCharts,
  parameterize,
  splitFaces,
  validateFloat32Chart,
  type AtlasFace,
  type AtlasRecord,
  type Chart,
  type ChartSettings,
} from "./uv-charts.js";

/** Selects the native UV stream, chart parameterization and common atlas density. */
export interface UvAtlasOptions {
  attribute?: "uvs" | "uvs1";
  mode?: "lightmap" | "normal";
  resolution?: number;
  padding?: number;
  texelsPerUnit?: number;
  respectUVSeams?: boolean;
  useInputUVs?: boolean;
}

/** The authored mesh is remapped; optional posed positions and world transform measure its charts. */
export interface UvAtlasInput {
  geometry: BufferGeometry;
  positions?: Float32Array;
  transform?: Matrix4;
}

/** Independent indexed geometry and maps from output vertices and original triangles. */
export interface UvAtlasMesh {
  geometry: BufferGeometry;
  sourceVertices: Uint32Array;
  faceCharts: Int32Array;
}

/** A shared square atlas. Chart rectangles include their texel gutters and use pixel units. */
export interface UvAtlas {
  attribute: "uvs" | "uvs1";
  resolution: number;
  padding: number;
  texelsPerUnit: number;
  charts: { x: number; y: number; width: number; height: number }[];
  meshes: UvAtlasMesh[];
  warnings: {
    excludedFaces: number;
    tinyFaces: number;
    singleTriangleCharts: number;
  };
}

interface Edge {
  face: number;
  corner: number;
  a: number;
  b: number;
}
function readMesh(input: UvAtlasInput, respect: boolean): AtlasRecord {
  const { geometry, transform } = input;
  if (geometry.disposed || geometry.mode !== "triangles")
    throw new RangeError("UV unwrapping requires live triangle geometry.");
  const positions = input.positions ?? geometry.positions;
  if (positions.length !== geometry.positions.length)
    throw new RangeError("UV atlas pose must match the source vertex count.");
  if (transform) {
    const m = transform.elements;
    if (
      !m.every(Number.isFinite) ||
      m[3] !== 0 ||
      m[7] !== 0 ||
      m[11] !== 0 ||
      m[15] !== 1
    )
      throw new RangeError(
        "UV atlas requires a finite affine world transform.",
      );
  }
  const points: Vector3[] = [],
    ids = new Map<string, number>(),
    welds: number[] = [],
    vertexKeys: (string | number)[] = [];
  const uv = geometry.uvs;
  for (let i = 0; i < geometry.vertexCount; i++) {
    const p = new Vector3().fromArray(geometry.positions, i * 3);
    const key = [p.x, p.y, p.z].join(",");
    const id = ids.get(key) ?? ids.size;
    ids.set(key, id);
    welds.push(id);
    vertexKeys.push(
      respect && uv ? [id, uv[2 * i], uv[2 * i + 1]].join(",") : id,
    );
    p.fromArray(positions, 3 * i);
    if (transform) p.applyMatrix4(transform);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z))
      throw new RangeError("UV atlas positions must be finite.");
    points.push(p);
  }
  const edges = new Map<string, Edge[]>(),
    faces: AtlasFace[] = [];
  for (let i = 0; i < geometry.drawCount; i += 3) {
    const vertices = [0, 1, 2].map((k) => geometry.indices?.[i + k] ?? i + k),
      [a, b, c] = vertices.map((v) => points[v]);
    const normal = new Vector3()
      .subVectors(b, a)
      .cross(new Vector3().subVectors(c, a));
    const area = normal.length() / 2;
    if (!Number.isFinite(area))
      throw new RangeError("UV atlas world-space face area overflow.");
    const longest = Math.max(
      a.distanceToSquared(b),
      b.distanceToSquared(c),
      c.distanceToSquared(a),
    );
    const ignored = !(area > longest * 1e-6);
    const face = faces.length;
    faces.push({
      vertices,
      welds: vertices.map((v) => welds[v]),
      area,
      normal: normal.normalize(),
      ignored,
      neighbors: [],
    });
    if (ignored) continue;
    for (let j = 0; j < 3; j++) {
      const a = welds[vertices[j]],
        b = welds[vertices[(j + 1) % 3]];
      const key = Math.min(a, b) + "," + Math.max(a, b);
      const edge = { face, corner: j, a, b };
      const list = edges.get(key);
      if (list) list.push(edge);
      else edges.set(key, [edge]);
    }
  }
  for (const list of edges.values()) {
    const paired = new Set<Edge>();
    for (const e of list) {
      if (paired.has(e)) continue;
      let best: Edge | undefined,
        similarity = -Infinity;
      for (const other of list) {
        if (paired.has(other) || e.a !== other.b || e.b !== other.a) continue;
        const dot = faces[e.face].normal.dot(faces[other.face].normal);
        if (dot > similarity) {
          best = other;
          similarity = dot;
        }
      }
      if (!best) continue;
      paired.add(e);
      paired.add(best);
      const a = faces[e.face],
        b = faces[best.face];
      if (
        vertexKeys[a.vertices[e.corner]] !==
          vertexKeys[b.vertices[(best.corner + 1) % 3]] ||
        vertexKeys[a.vertices[(e.corner + 1) % 3]] !==
          vertexKeys[b.vertices[best.corner]]
      )
        continue;
      a.neighbors.push(best.face);
      b.neighbors.push(e.face);
    }
  }
  return {
    geometry,
    faces,
    points,
    vertexKeys,
    faceCharts: new Int32Array(faces.length).fill(-1),
  };
}

function pack(
  charts: Chart[],
  resolution: number,
  padding: number,
  requested: number,
): number | null {
  if (!charts.length) return 0;
  const margin = 2 * padding + 1;
  function layout(density: number) {
    const boxes = charts.map((chart) => ({
      chart,
      width: Math.ceil(chart.width * density + margin),
      height: Math.ceil(chart.height * density + margin),
    }));
    boxes.sort((a, b) => b.height - a.height || b.width - a.width);
    const shelves: { x: number; y: number; height: number }[] = [];
    let height = 0;
    for (const box of boxes) {
      if (box.width > resolution) return false;
      let best: (typeof shelves)[number] | undefined;
      for (const shelf of shelves)
        if (
          shelf.height >= box.height &&
          shelf.x + box.width <= resolution &&
          (!best || shelf.x > best.x)
        )
          best = shelf;
      if (!best) {
        if (height + box.height > resolution) return false;
        best = { x: 0, y: height, height: box.height };
        shelves.push(best);
        height += box.height;
      }
      box.chart.box = {
        x: best.x,
        y: best.y,
        width: box.width,
        height: box.height,
      };
      best.x += box.width;
    }
    return true;
  }
  if (requested > 0 && layout(requested)) return requested;
  const area = charts.reduce((sum, c) => sum + c.width * c.height, 0);
  let low = 0,
    high = resolution / Math.sqrt(area);
  for (let i = 0; i < 32; i++) {
    const mid = (low + high) / 2;
    if (layout(mid)) low = mid;
    else high = mid;
  }
  return low > 0 && layout(low) ? low : null;
}

function rebuild(
  record: AtlasRecord,
  charts: Chart[],
  attribute: "uvs" | "uvs1",
): UvAtlasMesh {
  const vertices: number[] = [],
    values: number[] = [],
    indices: number[] = [],
    lookup = new Map<string, number>(),
    weldUV = new Map<number, number[]>();
  const chartUV = (chart: Chart, v: number) =>
    chart.outputUV[chart.vertexMap.get(record.vertexKeys[v])!];
  for (let f = 0; f < record.faces.length; f++) {
    const chart = charts[record.faceCharts[f]];
    const face = record.faces[f];
    if (chart)
      for (let k = 0; k < 3; k++)
        weldUV.set(face.welds[k], chartUV(chart, face.vertices[k]));
  }
  for (let f = 0; f < record.faces.length; f++) {
    const face = record.faces[f],
      chartId = record.faceCharts[f],
      chart = charts[chartId];
    const fallback = chart
      ? undefined
      : (face.welds.map((w) => weldUV.get(w)).find((p) => p !== undefined) ?? [
          0, 0,
        ]);
    for (const v of face.vertices) {
      const point = chart ? chartUV(chart, v) : fallback!;
      const key = chart
        ? v + ":" + chartId
        : v + ":excluded:" + point.join(",");
      let index = lookup.get(key);
      if (index === undefined) {
        index = vertices.length;
        lookup.set(key, index);
        vertices.push(v);
        values.push(point[0], point[1]);
      }
      indices.push(index);
    }
  }
  const sourceVertices = Uint32Array.from(vertices),
    order = createIndices(indices.length, vertices.length);
  order.set(indices);
  const geometry = copyGeometryStreams(record.geometry, sourceVertices, order);
  // Splitting vertices at chart seams leaves draw elements in their original order.
  copyGeometryDrawState(record.geometry, geometry);
  geometry[attribute] = Float32Array.from(values);
  return { geometry, sourceVertices, faceCharts: record.faceCharts };
}

/** Packs one geometry or an ordered set of meshes into a shared atlas. Returns null when the padded charts cannot fit. */
export function unwrapUVs(
  source: BufferGeometry | readonly UvAtlasInput[],
  options: UvAtlasOptions = {},
): UvAtlas | null {
  const {
    attribute = "uvs1",
    mode = "lightmap",
    resolution = 1024,
    padding = 4,
    texelsPerUnit = 0,
    useInputUVs = false,
    respectUVSeams = mode === "normal",
  } = options;
  if (
    (attribute !== "uvs" && attribute !== "uvs1") ||
    (mode !== "normal" && mode !== "lightmap") ||
    !Number.isSafeInteger(resolution) ||
    resolution < 4 ||
    !Number.isFinite(padding) ||
    padding < 0 ||
    2 * padding + 1 >= resolution ||
    !Number.isFinite(texelsPerUnit) ||
    texelsPerUnit < 0
  )
    throw new RangeError(
      "Invalid UV atlas channel, mode, resolution, padding or density.",
    );
  const settings: ChartSettings = {
    mode,
    resolution,
    padding,
    useInputUVs,
    maxAreaRatio: 2,
    maxStretch: mode === "normal" ? 2 : 1.5,
  };
  const records = (
    source instanceof BufferGeometry ? [{ geometry: source }] : source
  ).map((input) => readMesh(input, respectUVSeams || useInputUVs));
  const charts: Chart[] = [];
  for (const record of records)
    for (const faces of growCharts(record, settings))
      parameterize(record, faces, settings, charts);
  let density: number | null;
  for (;;) {
    density = pack(charts, resolution, padding, texelsPerUnit);
    if (density === null) return null;
    const failed: Chart[] = [];
    for (let i = charts.length - 1; i >= 0; i--)
      if (!validateFloat32Chart(charts[i], settings, density))
        failed.push(...charts.splice(i, 1));
    if (!failed.length) break;
    for (const c of failed) splitFaces(c.record, c.faces, settings, charts);
  }
  let tinyFaces = 0;
  for (let i = charts.length - 1; i >= 0; i--)
    if (charts[i].dropped.size === charts[i].faces.length) charts.splice(i, 1);
  charts.forEach((chart, id) =>
    chart.faces.forEach((f, i) => {
      if (chart.dropped.has(i)) return;
      chart.record.faceCharts[f] = id;
      const [a, b, c] = chart.triangles[i].map((v) => chart.outputUV[v]);
      const area =
        Math.abs(
          (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
        ) / 2;
      if (area * resolution ** 2 < 0.01) tinyFaces++;
    }),
  );
  const meshes: UvAtlasMesh[] = [];
  try {
    for (const record of records)
      meshes.push(rebuild(record, charts, attribute));
  } catch (error) {
    for (const mesh of meshes) mesh.geometry.dispose();
    throw error;
  }
  const excludedFaces = records.reduce(
    (sum, record) => sum + record.faceCharts.filter((v) => v === -1).length,
    0,
  );
  return {
    attribute,
    resolution,
    padding,
    texelsPerUnit: density,
    charts: charts.map((c) => c.box),
    meshes,
    warnings: {
      excludedFaces,
      tinyFaces,
      singleTriangleCharts: charts.filter((c) => c.faces.length === 1).length,
    },
  };
}
