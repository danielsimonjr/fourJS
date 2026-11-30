import {
  polyhedronGeometry,
  tetrahedronGeometry,
  octahedronGeometry,
  dodecahedronGeometry,
  icosahedronGeometry,
  torusKnotGeometry,
  BufferGeometry,
  parseThreeBufferGeometry,
  ringGeometry,
  type ThreeGeometryAsset,
} from "@fourjs/geometry";

type RecordData = Readonly<Record<string, unknown>>;
const turn = 2 * Math.PI;
function scalar(d: RecordData, key: string, fallback: number) {
  const value = d[key] ?? fallback;
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new TypeError("Invalid primitive parameter " + key);
  return value;
}
function segments(d: RecordData, key: string, fallback: number, min = 1) {
  return Math.max(min, Math.floor(scalar(d, key, fallback)));
}
function reserve(count: number) {
  if (count > 1_000_000)
    throw new RangeError("Primitive exceeds vertex limit.");
}
class Surface {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  groups: [number, number, number][] = [];
  vertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
  ) {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
  }
  finish() {
    const Index =
      this.positions.length / 3 >= 65536 ? Uint32Array : Uint16Array;
    const result = new BufferGeometry({
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      indices: new Index(this.indices),
    });
    for (const [start, count, material] of this.groups)
      result.addGroup(start, count, material);
    return result;
  }
}
function planar(d: RecordData) {
  const box = d.type === "BoxGeometry",
    out = new Surface();
  const extents = [
    scalar(d, "width", 1),
    scalar(d, "height", 1),
    box ? scalar(d, "depth", 1) : 0,
  ];
  const steps = [
    segments(d, "widthSegments", 1),
    segments(d, "heightSegments", 1),
    segments(d, "depthSegments", 1),
  ];
  function face(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    side: number,
  ) {
    const cols = steps[x],
      rows = steps[y],
      base = out.positions.length / 3,
      start = out.indices.length;
    reserve(base + (cols + 1) * (rows + 1));
    const p = [0, 0, 0],
      n = [0, 0, 0];
    p[z] = (extents[z] * side) / 2;
    n[z] = side;
    for (let row = 0; row <= rows; row++)
      for (let col = 0; col <= cols; col++) {
        const u = col / cols,
          v = row / rows;
        p[x] = (u - 0.5) * extents[x] * sx;
        p[y] = (v - 0.5) * extents[y] * sy;
        out.vertex(p[0], p[1], p[2], n[0], n[1], n[2], u, 1 - v);
        if (row < rows && col < cols) {
          const a = base + row * (cols + 1) + col,
            b = a + cols + 1;
          out.indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    if (box)
      out.groups.push([start, out.indices.length - start, out.groups.length]);
  }
  if (box) {
    face(2, 1, 0, -1, -1, 1);
    face(2, 1, 0, 1, -1, -1);
    face(0, 2, 1, 1, 1, 1);
    face(0, 2, 1, 1, -1, -1);
  }
  face(0, 1, 2, 1, -1, 1);
  if (box) face(0, 1, 2, -1, -1, -1);
  return out.finish();
}
function circle(d: RecordData) {
  const out = new Surface(),
    count = segments(d, "segments", 32, 3),
    r = scalar(d, "radius", 1),
    start = scalar(d, "thetaStart", 0),
    sweep = scalar(d, "thetaLength", turn);
  reserve(count + 2);
  out.vertex(0, 0, 0, 0, 0, 1, 0.5, 0.5);
  for (let i = 0; i <= count; i++) {
    const a = start + (sweep * i) / count,
      x = Math.cos(a),
      y = Math.sin(a);
    out.vertex(r * x, r * y, 0, 0, 0, 1, (x + 1) / 2, (y + 1) / 2);
    if (i > 0) out.indices.push(i, i + 1, 0);
  }
  return out.finish();
}
function sphere(d: RecordData) {
  const out = new Surface(),
    cols = segments(d, "widthSegments", 32, 3),
    rows = segments(d, "heightSegments", 16, 2),
    r = scalar(d, "radius", 1),
    phi = scalar(d, "phiStart", 0),
    width = scalar(d, "phiLength", turn),
    theta = scalar(d, "thetaStart", 0),
    height = scalar(d, "thetaLength", Math.PI),
    end = Math.min(theta + height, Math.PI);
  reserve((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    const v = j / rows,
      y = r * Math.cos(theta + v * height),
      ring = Math.sqrt(r * r - y * y);
    const offset =
      j === 0 && theta === 0
        ? 0.5 / cols
        : j === rows && end === Math.PI
          ? -0.5 / cols
          : 0;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        a = phi + width * u,
        x = -ring * Math.cos(a),
        z = ring * Math.sin(a),
        length = Math.abs(r) || 1;
      out.vertex(
        x,
        y,
        z,
        x / length,
        y / length,
        z / length,
        u + offset,
        1 - v,
      );
      if (j < rows && i < cols) {
        const b = j * (cols + 1) + i,
          c = b + cols + 1;
        if (j > 0 || theta > 0) out.indices.push(b + 1, b, c + 1);
        if (j < rows - 1 || end < Math.PI) out.indices.push(b, c, c + 1);
      }
    }
  }
  return out.finish();
}
function annulus(d: RecordData) {
  const thetaSegments = segments(d, "thetaSegments", 32, 3),
    phiSegments = segments(d, "phiSegments", 1);
  reserve((thetaSegments + 1) * (phiSegments + 1));
  return ringGeometry({
    innerRadius: scalar(d, "innerRadius", 0.5),
    outerRadius: scalar(d, "outerRadius", 1),
    thetaStart: scalar(d, "thetaStart", 0),
    thetaLength: scalar(d, "thetaLength", turn),
    thetaSegments,
    phiSegments,
  });
}
function torus(d: RecordData) {
  const out = new Surface(),
    cols = segments(d, "tubularSegments", 48),
    rows = segments(d, "radialSegments", 12),
    r = scalar(d, "radius", 1),
    tube = scalar(d, "tube", 0.4),
    arc = scalar(d, "arc", turn),
    start = scalar(d, "thetaStart", 0),
    sweep = scalar(d, "thetaLength", turn);
  reserve((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows,
        a = u * arc,
        b = start + sweep * v,
        c = Math.cos(a),
        s = Math.sin(a),
        cb = Math.cos(b),
        sb = Math.sin(b);
      out.vertex(
        (r + tube * cb) * c,
        (r + tube * cb) * s,
        tube * sb,
        cb * c,
        cb * s,
        sb,
        u,
        v,
      );
      if (i < cols && j < rows) {
        const upper = j * (cols + 1) + i,
          lower = upper + cols + 1;
        out.indices.push(lower, upper, lower + 1, upper, upper + 1, lower + 1);
      }
    }
  return out.finish();
}
function tapered(d: RecordData) {
  const cone = d.type === "ConeGeometry",
    top = cone ? 0 : scalar(d, "radiusTop", 1),
    bottom = scalar(d, cone ? "radius" : "radiusBottom", 1),
    height = scalar(d, "height", 1),
    cols = segments(d, "radialSegments", 32),
    rows = segments(d, "heightSegments", 1),
    start = scalar(d, "thetaStart", 0),
    sweep = scalar(d, "thetaLength", turn),
    out = new Surface();
  reserve((cols + 1) * (rows + 1) + 4 * cols + 2);
  const slope = (bottom - top) / height,
    norm = Math.hypot(1, slope);
  for (let row = 0; row <= rows; row++)
    for (let col = 0; col <= cols; col++) {
      const v = row / rows,
        u = col / cols,
        a = start + sweep * u,
        x = Math.sin(a),
        z = Math.cos(a),
        r = top + v * (bottom - top);
      out.vertex(
        r * x,
        height * (0.5 - v),
        r * z,
        x / norm,
        slope / norm,
        z / norm,
        u,
        1 - v,
      );
    }
  for (let col = 0; col < cols; col++)
    for (let row = 0; row < rows; row++) {
      const a = row * (cols + 1) + col,
        b = a + cols + 1;
      if (top > 0 || row > 0) out.indices.push(a, b, a + 1);
      if (bottom > 0 || row < rows - 1) out.indices.push(b, b + 1, a + 1);
    }
  out.groups.push([0, out.indices.length, 0]);
  function cap(r: number, sign: number, material: number) {
    if (r <= 0) return;
    const startIndex = out.indices.length,
      center = out.positions.length / 3,
      y = (sign * height) / 2;
    for (let i = 0; i < cols; i++) out.vertex(0, y, 0, 0, sign, 0, 0.5, 0.5);
    for (let i = 0; i <= cols; i++) {
      const a = start + (sweep * i) / cols,
        x = Math.sin(a),
        z = Math.cos(a),
        rim = center + cols + i;
      out.vertex(r * x, y, r * z, 0, sign, 0, (1 + z) / 2, (1 + sign * x) / 2);
      if (i < cols)
        out.indices.push(
          sign > 0 ? rim : rim + 1,
          sign > 0 ? rim + 1 : rim,
          center + i,
        );
    }
    out.groups.push([startIndex, out.indices.length - startIndex, material]);
  }
  if (d.openEnded !== true) {
    cap(top, 1, 1);
    cap(bottom, -1, 2);
  }
  return out.finish();
}
function solid(d: RecordData) {
  const radius = scalar(d, "radius", 1),
    detail = segments(d, "detail", 0, 0);
  const baseTriangles = {
    TetrahedronGeometry: 4,
    OctahedronGeometry: 8,
    DodecahedronGeometry: 36,
    IcosahedronGeometry: 20,
  } as const;
  reserve(
    3 * baseTriangles[d.type as keyof typeof baseTriangles] * (detail + 1) ** 2,
  );
  const types = {
    TetrahedronGeometry: tetrahedronGeometry,
    OctahedronGeometry: octahedronGeometry,
    DodecahedronGeometry: dodecahedronGeometry,
    IcosahedronGeometry: icosahedronGeometry,
  };
  return types[d.type as keyof typeof types]({ radius, detail });
}
function knot(d: RecordData) {
  const tubularSegments = segments(d, "tubularSegments", 64),
    radialSegments = segments(d, "radialSegments", 8);
  reserve((tubularSegments + 1) * (radialSegments + 1));
  return torusKnotGeometry({
    radius: scalar(d, "radius", 1),
    tube: scalar(d, "tube", 0.4),
    p: scalar(d, "p", 2),
    q: scalar(d, "q", 3),
    tubularSegments,
    radialSegments,
  });
}

function capsule(d: RecordData) {
  const out = new Surface(),
    r = scalar(d, "radius", 1),
    h = Math.max(0, scalar(d, "height", 1)),
    caps = segments(d, "capSegments", 4),
    body = segments(d, "heightSegments", 1),
    cols = segments(d, "radialSegments", 8, 3),
    rows = 2 * caps + body,
    capLength = (Math.PI * r) / 2;
  reserve((cols + 1) * (rows + 1));
  for (let row = 0; row <= rows; row++) {
    const lower = row <= caps,
      upper = row > caps + body;
    const part = lower
      ? row / caps
      : upper
        ? (row - caps - body) / caps
        : (row - caps) / body;
    const angle = (part * Math.PI) / 2,
      ny = lower ? -Math.cos(angle) : upper ? Math.sin(angle) : 0,
      nr = lower ? Math.sin(angle) : upper ? Math.cos(angle) : 1;
    const center = lower ? -h / 2 : upper ? h / 2 : (part - 0.5) * h;
    const v =
      (lower
        ? part * capLength
        : upper
          ? capLength + h + part * capLength
          : capLength + part * h) /
      (2 * capLength + h);
    const offset = row === 0 ? 0.5 / cols : row === rows ? -0.5 / cols : 0;
    for (let col = 0; col <= cols; col++) {
      const u = col / cols,
        x = -nr * Math.cos(turn * u),
        z = nr * Math.sin(turn * u);
      out.vertex(x * r, center + ny * r, z * r, x, ny, z, u + offset, v);
      if (row < rows && col < cols) {
        const a = row * (cols + 1) + col,
          b = a + cols + 1;
        out.indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  return out.finish();
}
function lathe(d: RecordData) {
  const input: unknown = d.points ?? [
      { x: 0, y: -0.5 },
      { x: 0.5, y: 0 },
      { x: 0, y: 0.5 },
    ],
    cols = segments(d, "segments", 12),
    start = scalar(d, "phiStart", 0),
    sweep = Math.max(0, Math.min(turn, scalar(d, "phiLength", turn))),
    out = new Surface();
  if (!Array.isArray(input) || input.length < 2)
    throw new TypeError("Invalid lathe profile.");
  reserve((cols + 1) * input.length);
  const points = input.map((p: unknown) => {
    if (!p || typeof p !== "object" || !("x" in p) || !("y" in p))
      throw new TypeError("Invalid profile point.");
    return {
      x: scalar(p, "x", 0),
      y: scalar(p, "y", 0),
    };
  });
  for (let col = 0; col <= cols; col++) {
    const u = col / cols,
      a = start + sweep * u,
      x = Math.sin(a),
      z = Math.cos(a);
    for (let row = 0; row < points.length; row++) {
      const p = points[row],
        before = points[Math.max(0, row - 1)],
        after = points[Math.min(points.length - 1, row + 1)],
        nr = after.y - before.y,
        ny = before.x - after.x,
        len = Math.hypot(nr, ny) || 1;
      out.vertex(
        p.x * x,
        p.y,
        p.x * z,
        (nr * x) / len,
        ny / len,
        (nr * z) / len,
        u,
        row / (points.length - 1),
      );
      if (col < cols && row < points.length - 1) {
        const base = col * points.length + row,
          b = base + points.length;
        out.indices.push(base, b, base + 1, b, b + 1, base + 1);
      }
    }
  }
  return out.finish();
}
function customSolid(d: RecordData) {
  const detail = segments(d, "detail", 0, 0);
  const vertices = d.vertices,
    indices = d.indices;
  if (!Array.isArray(vertices) || !Array.isArray(indices))
    throw new TypeError("Invalid polyhedron data.");
  reserve(indices.length * (detail + 1) ** 2);
  return polyhedronGeometry({
    radius: scalar(d, "radius", 1),
    detail,
    vertices,
    indices,
  });
}

const primitives = new Map<string, (source: RecordData) => BufferGeometry>([
  ["CylinderGeometry", tapered],
  ["ConeGeometry", tapered],
  ["TorusGeometry", torus],
  ["TorusKnotGeometry", knot],
  ["TetrahedronGeometry", solid],
  ["OctahedronGeometry", solid],
  ["DodecahedronGeometry", solid],
  ["IcosahedronGeometry", solid],
  ["CapsuleGeometry", capsule],
  ["LatheGeometry", lathe],
  ["PolyhedronGeometry", customSolid],
  ["BoxGeometry", planar],
  ["PlaneGeometry", planar],
  ["CircleGeometry", circle],
  ["SphereGeometry", sphere],
  ["RingGeometry", annulus],
]);
/** Resolves native parametric primitives or explicit buffer streams from an Object JSON geometry record. */
export function parseObjectGeometry(
  d: RecordData,
  mode: "points" | "triangles" = "triangles",
): ThreeGeometryAsset {
  const make = primitives.get(String(d.type));
  if (!make) return parseThreeBufferGeometry(d, { mode });
  const metadata = d.userData ?? {};
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
    throw new TypeError("Invalid primitive userData.");
  return {
    geometry: make(d),
    uuid: typeof d.uuid === "string" ? d.uuid : undefined,
    name: typeof d.name === "string" ? d.name : "",
    userData: metadata as RecordData,
  };
}
