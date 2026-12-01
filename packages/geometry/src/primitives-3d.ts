/**
 * The nine 3D primitives §53 requires beyond the box and the plane — sphere,
 * cylinder, cone, capsule, torus, lathe, extrusion, tube, and height field
 * (R-20, 2026-08-07).
 *
 * §53 names eleven 3D primitives. `primitives.ts` shipped two of them with the
 * §120 MVP renderer; this module is the other nine, and it closes the gap the
 * §53 note in that file's header had been carrying since Phase 3: `@fourjs/physics`
 * ships sphere, capsule, cylinder, and height-field *colliders*, so every
 * physics scene had to draw a box where a round body was, and §119's motor
 * model — cylinders and tori — was unbuildable.
 *
 * ## Conventions, identical to `primitives.ts` (§7a, §7b)
 *
 * - Right-handed, **Y-up**. Every surface of revolution here revolves about the
 *   **+Y axis** and is centred on the node origin, so a node's transform
 *   positions the shape's centre; another anchor is `Transform.pivot`'s job.
 * - **Front faces wind counter-clockwise seen from outside.** No builder below
 *   states its winding by listing vertices: the shared grid stitcher in
 *   `primitive-support.ts` emits every quad, and the winding tests recompute
 *   each face's normal from its positions and check it agrees with the authored
 *   vertex normals. A builder that got the winding wrong would fail there
 *   whatever its comments claimed.
 * - **Angles are radians**; segment counts are integers.
 *
 * ## Attributes (§53)
 *
 * Every builder emits `positions`, `normals`, and `uvs`. Normals are analytic —
 * derived from the surface's own parameterization, not from averaged face
 * normals — because for all nine the analytic form is both exact and cheaper,
 * and because an averaged normal quietly rounds a cone's tip and a capsule's
 * seam. `colors`, tangents, and joints/weights are not emitted: they are
 * per-instance or per-authoring data, not properties of a primitive shape.
 *
 * The uv convention throughout is **`u` around, `v` along**: `u` advances with
 * the revolution or sweep angle and wraps at the duplicated seam column, `v`
 * advances along the shape's axis with `v = 0` at the `-Y` (or path-start) end.
 * That matches §7a's Y-up and the bottom-row-first texel order
 * `@fourjs/render`'s `TextureSource` documents, so a texture painted for a
 * cylinder is not upside down on a capsule.
 *
 * ## Validation (§85)
 *
 * Extents must be finite and positive, segment counts finite integers at or
 * above the minimum that can make a surface, arrays the length they claim.
 * Violations throw `RangeError` — see `buffer-geometry.ts` for why these are not
 * `FourError`s.
 */

import { doubleSignedArea } from "./contour-area.js";
import {
  extrusionLayers,
  type ExtrusionProfileOptions,
} from "./extrusion-layers.js";
import {
  projectedExtrusionGeometry,
  type ExtrusionPath,
} from "./projected-extrusion.js";
import { mergeGeometries } from "./merge-geometries.js";
import type { PolygonGeometry2DOptions } from "./primitives.js";
import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  gridIndices,
  requireNonNegative,
  requirePositive,
  requireSegments,
  writeCap,
  type IndexArray,
} from "./primitive-support.js";
import {
  openPolygonRing,
  triangulatePolygon,
  type Point2D,
} from "./tessellation.js";

/** A point in 3D space, as {@link tubeGeometry} takes its path. */
export interface Point3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Options of {@link sphereGeometry}. */
export interface SphereGeometryOptions {
  /** Distance from the centre to the surface; defaults to 1. */
  radius?: number;
  /**
   * Meridians — segments around the +Y axis. Defaults to 32. Must be a finite
   * integer ≥ 3, since fewer cannot enclose a volume.
   */
  widthSegments?: number;
  /**
   * Parallels — segments from the south pole to the north pole. Defaults to 16.
   * Must be a finite integer ≥ 2, since one ring would make a bicone.
   */
  heightSegments?: number;
}

/** Options shared by {@link cylinderGeometry} and {@link coneGeometry}. */
export interface TaperedGeometryOptions {
  /** Radius of the `-Y` end; defaults to 1. */
  radius?: number;
  /** Extent along Y; defaults to 1. The shape spans `[-height/2, height/2]`. */
  height?: number;
  /** Segments around the axis; defaults to 32. A finite integer ≥ 1. */
  radialSegments?: number;
  /** Subdivisions along the axis; defaults to 1. A finite integer ≥ 1. */
  heightSegments?: number;
  /** Starting angle about Y, measured from +X towards +Z. Defaults to zero. */
  thetaStart?: number;
  /** Signed angular sweep in radians. Defaults to one full turn. */
  thetaLength?: number;
  /** Whether to close the flat end(s) with a cap disc; defaults to `true`. */
  capped?: boolean;
}

/** End radii of a cylinder or frustum. Each defaults to the shared radius. */
export interface CylinderGeometryOptions extends TaperedGeometryOptions {
  /** Radius at +Y. A zero radius produces an apex without a cap. */
  radiusTop?: number;
  /** Radius at -Y. A zero radius produces an inverted apex without a cap. */
  radiusBottom?: number;
}

/** Options of {@link capsuleGeometry}. */
export interface CapsuleGeometryOptions {
  /** Use r187's meridian arc length and half-segment pole offsets; defaults to uniform rings. */
  uvLayout?: "rings" | "arc-length";
  /** Subdivisions along the cylindrical body. Defaults to one. */
  heightSegments?: number;
  /** Radius of the cylindrical middle and of both hemispherical caps; 0.5. */
  radius?: number;
  /**
   * Length of the **cylindrical section only**, so the total extent along Y is
   * `height + 2 · radius`. Defaults to 1.
   *
   * That is the same measurement `@fourjs/physics`' capsule collider takes (§24),
   * which is the whole point: a capsule body and the capsule drawn for it are
   * built from the same two numbers and cannot disagree.
   */
  height?: number;
  /** Segments around the axis; defaults to 32. A finite integer ≥ 3. */
  radialSegments?: number;
  /** Rings per hemispherical cap; defaults to 8. A finite integer ≥ 1. */
  capSegments?: number;
}

/** Options of {@link torusGeometry}. */
export interface TorusGeometryOptions {
  /** Angular extent around the main ring in radians. Defaults to a full turn. */
  arc?: number;
  /** Starting angle around the tube cross-section in radians. Defaults to zero. */
  thetaStart?: number;
  /** Angular extent of the tube cross-section in radians. Defaults to a full turn. */
  thetaLength?: number;
  /** Distance from the centre to the middle of the tube; defaults to 1. */
  radius?: number;
  /** Radius of the tube itself; defaults to 0.4. */
  tubeRadius?: number;
  /** Segments around the main ring; defaults to 32. A finite integer ≥ 1. */
  tubularSegments?: number;
  /** Segments around the tube's cross-section; defaults to 16, integer ≥ 1. */
  radialSegments?: number;
}

/** Options of {@link latheGeometry}. */
export interface LatheGeometryOptions {
  /**
   * The profile to revolve, in the XY half-plane: `x` is a radius (≥ 0) and `y`
   * a height. At least two points, ordered from the `-Y` end to the `+Y` end.
   */
  points: readonly Point2D[];
  /** Segments around the +Y axis; defaults to 32. A finite integer ≥ 1. */
  segments?: number;
  /** Starting angle in radians, from +X toward +Z. Defaults to zero. */
  phiStart?: number;
  /** Angular sweep in radians, clamped to a full turn. Defaults to a full turn. */
  phiLength?: number;
}

/** Options of {@link extrudeGeometry}. */
export interface ExtrudeGeometryOptions extends ExtrusionProfileOptions {
  /**
   * The closed outline to extrude, in the XY plane. At least three points, in
   * either winding — the builder normalizes to counter-clockwise. A single repeated
   * closing point is optional.
   *
   * Concave outlines are fine, capped or not, as of the §52 tessellation
   * packet (2026-08-09). The outline must be **simple** — no edge crossing
   * another — while the caps are on; see {@link extrudeGeometry}.
   */
  shape: readonly Point2D[];
  /** Interior rings, in either winding. Each gets an inward-facing wall and a matching cap opening. */
  holes?: readonly (readonly Point2D[])[];
  /** Sweeps the profile along an arc-length curve using transported frames and disables beveling. */
  extrudePath?: ExtrusionPath;
  /** Places a straight body around Z=0 (default) or starts it at Z=0. Path sweeps follow the supplied curve. */
  depthOrigin?: "center" | "start";
  /** UVs for a straight extrusion. World projection uses XY on caps and the dominant horizontal edge axis with 1-Z on walls. Path sweeps use world projection. */
  linearUVs?: "normalized" | "world";
  /** Body extent along Z. Beveled caps extend beyond each end. Defaults to 1. */
  depth?: number;
  /** Whether to close both ends with a cap; defaults to `true`. */
  capped?: boolean;
}

/** Shares the depth, bevel, or sweep path across independent polygon profiles in one draw stream. */
export interface MultiShapeExtrudeGeometryOptions extends Omit<
  ExtrudeGeometryOptions,
  "shape" | "holes"
> {
  shapes: readonly Pick<PolygonGeometry2DOptions, "outline" | "holes">[];
}

/** Options of {@link tubeGeometry}. */
export interface TubeGeometryOptions {
  /** A polyline or a distance-parameterized curve, such as a motion ArcLengthPath. */
  path: readonly Point3D[] | { getPointAt(fraction: number): Point3D };
  /** Rings along a curve (default 64). A polyline supplies its own ring centers. */
  tubularSegments?: number;
  /** Close the sweep back to the first ring and align the transported seam frames. */
  closed?: boolean;
  /** Radius of the swept circle; defaults to 0.1. */
  radius?: number;
  /** Segments around the path; defaults to 16. A finite integer ≥ 3. */
  radialSegments?: number;
}

/** Options of {@link heightFieldGeometry}. */
export interface HeightFieldGeometryOptions {
  /**
   * Row-major heights — `heights[row * columns + column]` is the Y of the
   * sample at grid position `(row, column)`, where `column` advances along +X
   * and `row` along +Z. Length must be exactly `rows * columns`, every value
   * finite (§85).
   */
  heights: ArrayLike<number>;
  /** Samples along X. A finite integer ≥ 2. */
  columns: number;
  /** Samples along Z. A finite integer ≥ 2. */
  rows: number;
  /** Total extent along X; defaults to 1. The field is centred on the origin. */
  width?: number;
  /** Total extent along Z; defaults to 1. */
  depth?: number;
}

/**
 * A UV sphere centred on the origin (§53 "sphere").
 *
 * ```ts
 * const geometry = sphereGeometry({ radius: 0.5, widthSegments: 24 });
 * geometry.vertexCount; // (widthSegments + 1) × (heightSegments + 1)
 * ```
 *
 * Latitude/longitude tessellation rather than an icosphere: it is the layout
 * whose uv is a plain rectangle, which is what makes an equirectangular texture
 * — the one people actually have for spheres — map without a seam chart.
 * The cost is the pole singularity, where a row of quads degenerates into
 * zero-area triangles; those rasterize to nothing and the surrounding normals
 * stay exact, because they are the analytic `position / radius`.
 *
 * Uv is `u = θ / 2π` (0 at +X, advancing with the winding) and `v = 0` at the
 * south pole, `1` at the north — so `v` grows with `+Y`, matching §7a.
 */
export function sphereGeometry(
  options: SphereGeometryOptions = {},
): BufferGeometry {
  const radius = requirePositive("radius", options.radius ?? 1);
  const columns = requireSegments(
    "widthSegments",
    options.widthSegments ?? 32,
    3,
  );
  const rings = requireSegments(
    "heightSegments",
    options.heightSegments ?? 16,
    2,
  );

  const stride = columns + 1;
  const vertexCount = stride * (rings + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  for (let ring = 0; ring <= rings; ring += 1) {
    const v = ring / rings;
    const phi = Math.PI * v;
    // `-cos` so that ring 0 is the south pole: v = 0 at −Y (§7a).
    const y = -radius * Math.cos(phi);
    const rowRadius = radius * Math.sin(phi);
    for (let column = 0; column <= columns; column += 1) {
      const u = column / columns;
      const theta = 2 * Math.PI * u;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const index = ring * stride + column;
      positions[index * 3] = rowRadius * cos;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = rowRadius * sin;
      // Exact on a sphere: the outward normal *is* the normalized position.
      normals[index * 3] = Math.sin(phi) * cos;
      normals[index * 3 + 1] = -Math.cos(phi);
      normals[index * 3 + 2] = Math.sin(phi) * sin;
      uvs[index * 2] = u;
      uvs[index * 2 + 1] = v;
    }
  }

  const indices = createIndices(rings * columns * 6, vertexCount);
  gridIndices(rings, columns, indices);
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
}

/**
 * Builds the lateral surface of a body of revolution that tapers linearly from
 * `radiusBottom` at `-height/2` to `radiusTop` at `+height/2`, optionally
 * capped, and wraps it in a geometry — the shared body of
 * {@link cylinderGeometry} and {@link coneGeometry}.
 *
 * The side normal is the surface's own: in the `(r, y)` half-plane the profile
 * runs `(radiusBottom, -h/2) → (radiusTop, +h/2)`, whose outward normal is
 * `(h, radiusBottom − radiusTop)` normalized. For a cylinder that reduces to
 * the radial `(1, 0)`; for a cone it is the slope normal, which is why a cone's
 * side does not shade like a cylinder's.
 */
function taperedGeometry(
  radiusBottom: number,
  radiusTop: number,
  options: TaperedGeometryOptions,
): BufferGeometry {
  const height = requirePositive("height", options.height ?? 1);
  const radialSegments = requireSegments(
    "radialSegments",
    options.radialSegments ?? 32,
    1,
  );
  const heightSegments = requireSegments(
    "heightSegments",
    options.heightSegments ?? 1,
    1,
  );
  const capped = options.capped ?? true;
  const thetaStart = options.thetaStart ?? 0;
  if (!Number.isFinite(thetaStart))
    throw new RangeError("thetaStart must be finite.");
  const thetaLength = options.thetaLength ?? 2 * Math.PI;
  if (!Number.isFinite(thetaLength))
    throw new RangeError("thetaLength must be finite.");
  const stride = radialSegments + 1;
  const sideVertices = stride * (heightSegments + 1);
  const capCount = capped
    ? Number(radiusTop > 0) + Number(radiusBottom > 0)
    : 0;
  const capVertices =
    radialSegments + 1 + Number(Math.abs(thetaLength) !== 2 * Math.PI);
  const vertexCount = sideVertices + capCount * capVertices;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  const halfHeight = height / 2;
  const slopeLength = Math.hypot(height, radiusBottom - radiusTop);
  const normalY = (radiusBottom - radiusTop) / slopeLength;
  const normalR = height / slopeLength;

  for (let ring = 0; ring <= heightSegments; ring += 1) {
    const v = ring / heightSegments;
    const rowRadius = radiusBottom + (radiusTop - radiusBottom) * v;
    const y = -halfHeight + height * v;
    for (let column = 0; column <= radialSegments; column += 1) {
      const u = column / radialSegments;
      const theta = thetaStart + thetaLength * u;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const index = ring * stride + column;
      positions[index * 3] = rowRadius * cos;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = rowRadius * sin;
      normals[index * 3] = normalR * cos;
      normals[index * 3 + 1] = normalY;
      normals[index * 3 + 2] = normalR * sin;
      uvs[index * 2] = u;
      uvs[index * 2 + 1] = v;
    }
  }

  const sides =
    radialSegments *
    3 *
    (2 * heightSegments - Number(radiusBottom === 0) - Number(radiusTop === 0));
  const indices = createIndices(
    sides + capCount * radialSegments * 3,
    vertexCount,
  );
  let nextIndex = 0;
  for (let row = 0; row < heightSegments; row++) {
    for (let col = 0; col < radialSegments; col++) {
      const lower = row * stride + col,
        upper = lower + stride;
      if (radiusTop > 0 || row < heightSegments - 1) {
        indices[nextIndex++] = upper;
        indices[nextIndex++] = upper + 1;
        indices[nextIndex++] = lower;
      }
      if (radiusBottom > 0 || row > 0) {
        indices[nextIndex++] = lower;
        indices[nextIndex++] = upper + 1;
        indices[nextIndex++] = lower + 1;
      }
    }
  }
  let nextVertex = sideVertices;
  if (capped && radiusBottom > 0) {
    nextVertex += writeCap(
      positions,
      normals,
      uvs,
      indices,
      nextVertex,
      nextIndex,
      radiusBottom,
      -halfHeight,
      -1,
      radialSegments,
      thetaStart,
      thetaLength,
    );
    nextIndex += radialSegments * 3;
  }
  if (capped && radiusTop > 0) {
    writeCap(
      positions,
      normals,
      uvs,
      indices,
      nextVertex,
      nextIndex,
      radiusTop,
      halfHeight,
      1,
      radialSegments,
      thetaStart,
      thetaLength,
    );
  }

  const geometry = new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
  const cap = radialSegments * 3;
  geometry.addGroup(0, sides, 0);
  if (capped) {
    if (radiusTop > 0)
      geometry.addGroup(sides + (radiusBottom > 0 ? cap : 0), cap, 1);
    if (radiusBottom > 0) geometry.addGroup(sides, cap, 2);
  }
  return geometry;
}

/**
 * A cylinder about the **+Y axis**, centred on the origin (§53 "cylinder").
 *
 * ```ts
 * const geometry = cylinderGeometry({ radius: 0.25, height: 2 });
 * ```
 *
 * The axis is +Y rather than +Z because §7a's world is Y-up in 2D and 3D alike:
 * an upright cylinder is the common case (a pillar, a shaft, a rotor), and one
 * that has to lie down is rotated by its node. `@fourjs/physics`' cylinder
 * collider (§24) takes the same radius and height about the same axis.
 *
 * `capped: false` omits both discs and leaves an open tube — cheaper, and what
 * a scene wants when the ends are never seen or are closed by something else.
 * Uv is `u` around, `v` from `0` at `-Y` to `1` at `+Y`; each cap disc carries
 * its own unit square with `(0.5, 0.5)` at the centre.
 */
export function cylinderGeometry(
  options: CylinderGeometryOptions = {},
): BufferGeometry {
  const radius = requireNonNegative("radius", options.radius ?? 1);
  const bottom = requireNonNegative(
    "radiusBottom",
    options.radiusBottom ?? radius,
  );
  const top = requireNonNegative("radiusTop", options.radiusTop ?? radius);
  if (bottom === 0 && top === 0)
    throw new RangeError(
      "At least one cylinder end must have a positive radius.",
    );
  return taperedGeometry(bottom, top, options);
}

/**
 * A cone about the **+Y axis**, base at `-height/2` and apex at `+height/2`,
 * centred on the origin (§53 "cone").
 *
 * ```ts
 * const geometry = coneGeometry({ radius: 0.5, height: 1 });
 * ```
 *
 * Built as a cylinder whose top radius is zero, so the apex is a degenerate
 * ring of `radialSegments + 1` coincident vertices rather than one shared
 * vertex. That is deliberate: a single apex vertex could carry only one normal
 * and one uv, which would shade the whole cone from one direction and smear the
 * texture. Each wedge emits only the triangle with two distinct base-ring vertices.
 *
 * Only the base is capped (`capped: false` omits it); an apex needs no disc.
 */
export function coneGeometry(
  options: TaperedGeometryOptions = {},
): BufferGeometry {
  const radius = requirePositive("radius", options.radius ?? 1);
  return taperedGeometry(radius, 0, options);
}

/**
 * A capsule about the **+Y axis** — a cylinder of `height` closed by two
 * hemispheres of `radius` — centred on the origin (§53 "capsule").
 *
 * ```ts
 * const geometry = capsuleGeometry({ radius: 0.3, height: 1 });
 * geometry.computeBounds();   // y spans ±(height / 2 + radius)
 * ```
 *
 * The whole surface is **one grid**, hemispheres and cylinder alike: the
 * cylindrical bands share their end rings and have radial normals, so there is no seam ring to weld, no duplicated vertices at the
 * tangency, and one uv chart over the lot. Normals are analytic — radial about
 * the *cap centre* on a hemisphere and about the *axis* on the cylinder — which
 * is what makes the tangent circle shade continuously.
 *
 * `height` measures the cylindrical section only, matching §24's capsule
 * collider, so the total extent along Y is `height + 2 · radius`. `v` runs `0`
 * at the bottom tip to `1` at the top tip, uniformly **in ring index** rather
 * than in arc length: the caps therefore take `capSegments / (2·capSegments+1)`
 * of the texture each, whatever the cylinder's length. A texture that must not
 * stretch at the caps is a uv-parameterization option for the packet that needs
 * one (decision, R-20).
 */
export function capsuleGeometry(
  options: CapsuleGeometryOptions = {},
): BufferGeometry {
  const radius = requirePositive("radius", options.radius ?? 0.5);
  const authoredHeight = options.height ?? 1;
  if (!Number.isFinite(authoredHeight))
    throw new RangeError("Capsule height must be finite.");
  const height = Math.max(0, authoredHeight);
  const arcUVs = options.uvLayout === "arc-length";
  const columns = requireSegments(
    "radialSegments",
    options.radialSegments ?? 32,
    3,
  );
  const capSegments = requireSegments(
    "capSegments",
    options.capSegments ?? 8,
    1,
  );

  const halfHeight = height / 2;
  const heightSegments = requireSegments(
    "heightSegments",
    options.heightSegments ?? 1,
    1,
  );
  const rowCount = 2 * capSegments + heightSegments + 1;
  const stride = columns + 1;
  const vertexCount = rowCount * stride;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  for (let row = 0; row < rowCount; row += 1) {
    // The body has a constant radius. Only the two hemispheres tilt the normal.
    const bodyStep = Math.min(heightSegments, Math.max(0, row - capSegments));
    const capStep = row - capSegments - bodyStep;
    const angle = (Math.PI / 2) * (capStep / capSegments);
    const rowRadius = radius * Math.cos(angle);
    const y =
      height * (bodyStep / heightSegments) -
      halfHeight +
      radius * Math.sin(angle);
    const normalY = Math.sin(angle);
    const normalR = Math.cos(angle);
    const v = arcUVs
      ? ((angle + Math.PI / 2) * radius +
          (height * bodyStep) / heightSegments) /
        (Math.PI * radius + height)
      : row / (rowCount - 1);
    const poleOffset =
      arcUVs && (row === 0 || row === rowCount - 1)
        ? (row === 0 ? 0.5 : -0.5) / columns
        : 0;
    for (let column = 0; column <= columns; column += 1) {
      const u = column / columns;
      const theta = 2 * Math.PI * u;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const index = row * stride + column;
      positions[index * 3] = rowRadius * cos;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = rowRadius * sin;
      normals[index * 3] = normalR * cos;
      normals[index * 3 + 1] = normalY;
      normals[index * 3 + 2] = normalR * sin;
      uvs[index * 2] = u + poleOffset;
      uvs[index * 2 + 1] = v;
    }
  }

  const rings = rowCount - 1;
  const indices = createIndices(rings * columns * 6, vertexCount);
  gridIndices(rings, columns, indices);
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
}

/**
 * A torus lying in the **XZ plane**, its axis along +Y, centred on the origin
 * (§53 "torus").
 *
 * ```ts
 * const geometry = torusGeometry({ radius: 1, tubeRadius: 0.25 });
 * ```
 *
 * ```text
 * P(u, v) = ((R + r·cos v)·cos u,  r·sin v,  (R + r·cos v)·sin u)
 * N(u, v) = (cos v·cos u,  sin v,  cos v·sin u)
 * ```
 *
 * — with `u` around the main ring and `v` around the tube's cross-section, both
 * from `0` to `2π`. The normal is the analytic one, so it is exact at every
 * sample rather than at the ones a face-average happens to get right; `v = 0`
 * is the **outer** equator, which is where a texture's bottom edge lands.
 *
 * XZ rather than XY so the ring lies flat on the ground plane of a Y-up world
 * (§7a) — a gear, a bearing race, a rotor lamination — and a torus that has to
 * stand up is rotated by its node.
 */
export function torusGeometry(
  options: TorusGeometryOptions = {},
): BufferGeometry {
  const radius = requirePositive("radius", options.radius ?? 1);
  const tubeRadius = requirePositive("tubeRadius", options.tubeRadius ?? 0.4);
  const columns = requireSegments(
    "tubularSegments",
    options.tubularSegments ?? 32,
    1,
  );
  const rings = requireSegments(
    "radialSegments",
    options.radialSegments ?? 16,
    1,
  );

  const arc = options.arc ?? 2 * Math.PI;
  const start = options.thetaStart ?? 0;
  const sweep = options.thetaLength ?? 2 * Math.PI;
  if (![arc, start, sweep].every(Number.isFinite))
    throw new RangeError("Torus angles must be finite.");
  const stride = columns + 1;
  const vertexCount = stride * (rings + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  for (let ring = 0; ring <= rings; ring += 1) {
    const vFraction = ring / rings;
    const v = start + sweep * vFraction;
    const cosV = Math.cos(v);
    const sinV = Math.sin(v);
    const rowRadius = radius + tubeRadius * cosV;
    for (let column = 0; column <= columns; column += 1) {
      const uFraction = column / columns;
      const u = arc * uFraction;
      const cosU = Math.cos(u);
      const sinU = Math.sin(u);
      const index = ring * stride + column;
      positions[index * 3] = rowRadius * cosU;
      positions[index * 3 + 1] = tubeRadius * sinV;
      positions[index * 3 + 2] = rowRadius * sinU;
      normals[index * 3] = cosV * cosU;
      normals[index * 3 + 1] = sinV;
      normals[index * 3 + 2] = cosV * sinU;
      uvs[index * 2] = uFraction;
      uvs[index * 2 + 1] = vFraction;
    }
  }

  const indices = createIndices(rings * columns * 6, vertexCount);
  gridIndices(rings, columns, indices);
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
}

/**
 * A surface of revolution: the `points` profile revolved about the
 * **+Y axis** (§53 "lathe").
 *
 * ```ts
 * // A wine-glass bowl: radius against height, bottom first.
 * const geometry = latheGeometry({
 *   points: [
 *     { x: 0.05, y: 0 },
 *     { x: 0.4, y: 0.3 },
 *     { x: 0.45, y: 0.7 },
 *   ],
 * });
 * ```
 *
 * This is the general case the sphere, the cylinder, and the cone are special
 * cases of — they are written out separately because their analytic normals are
 * exact and their option names are the ones a caller reaches for, not because
 * they are different machines.
 *
 * **Normals come from the profile, not from the faces**: at profile point `i`
 * the tangent is the central difference `P[i+1] − P[i−1]` (one-sided at the
 * ends), and the outward normal in the `(r, y)` half-plane is that tangent
 * turned a quarter turn, `(tangent.y, −tangent.x)`. Revolved, that gives
 * `(n_r·cos θ, n_y, n_r·sin θ)`. Feeding a circular arc in therefore reproduces
 * the sphere's exact radial normals, which is the property the tests check —
 * except at the two **end** rings, where the difference is necessarily
 * one-sided and the normal leans by half a segment. That is visible only if a
 * profile ends on a silhouette; {@link sphereGeometry} exists partly so the one
 * shape where it would matter has analytic normals instead.
 *
 * A profile point with `x = 0` is a pole: its ring collapses and the quads
 * touching it degenerate, exactly as at a sphere's poles. Negative radii are
 * rejected (§85) — they turn the surface inside out rather than doing anything
 * useful. Uv is `u` around and `v = i / (points.length − 1)` along the profile,
 * so `v = 0` is the first point given.
 */
export function latheGeometry(
  options: LatheGeometryOptions = {
    points: [
      { x: 0, y: -0.5 },
      { x: 0.5, y: 0 },
      { x: 0, y: 0.5 },
    ],
    segments: 12,
  },
): BufferGeometry {
  const points = options.points;
  if (points.length < 2) {
    throw new RangeError(
      `latheGeometry needs at least 2 profile points to sweep a surface; got ` +
        `${String(points.length)} (§85).`,
    );
  }
  const columns = requireSegments("segments", options.segments ?? 32, 1);
  const start = options.phiStart ?? 0;
  const length = options.phiLength ?? 2 * Math.PI;
  if (!Number.isFinite(start) || !Number.isFinite(length)) {
    throw new RangeError("Lathe angles must be finite.");
  }
  const sweep = Math.min(2 * Math.PI, Math.max(0, length));
  for (let i = 0; i < points.length; i += 1) {
    requireNonNegative(`points[${String(i)}].x`, points[i].x);
    if (!Number.isFinite(points[i].y)) {
      throw new RangeError(
        `points[${String(i)}].y must be finite; got ${String(points[i].y)} ` +
          "(§85).",
      );
    }
  }

  const rings = points.length - 1;
  const stride = columns + 1;
  const vertexCount = stride * points.length;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  for (let ring = 0; ring < points.length; ring += 1) {
    const previous = points[ring === 0 ? 0 : ring - 1];
    const next = points[ring === rings ? rings : ring + 1];
    const tangentX = next.x - previous.x;
    const tangentY = next.y - previous.y;
    // Quarter turn: the profile's outward normal in the (r, y) half-plane.
    const length = Math.hypot(tangentX, tangentY) || 1;
    const normalR = tangentY / length;
    const normalY = -tangentX / length;
    const v = ring / rings;
    for (let column = 0; column <= columns; column += 1) {
      const u = column / columns;
      const theta = start + sweep * u;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const index = ring * stride + column;
      positions[index * 3] = points[ring].x * cos;
      positions[index * 3 + 1] = points[ring].y;
      positions[index * 3 + 2] = points[ring].x * sin;
      normals[index * 3] = normalR * cos;
      normals[index * 3 + 1] = normalY;
      normals[index * 3 + 2] = normalR * sin;
      uvs[index * 2] = u;
      uvs[index * 2 + 1] = v;
    }
  }

  const indices = createIndices(rings * columns * 6, vertexCount);
  gridIndices(rings, columns, indices);
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
}

/**
 * A 2D outline extruded along a supplied curve or linearly along Z, centered on the origin (§53
 * "extrusion").
 *
 * ```ts
 * const geometry = extrudeGeometry({
 *   shape: [{ x: -1, y: -0.2 }, { x: 1, y: -0.2 }, { x: 1, y: 0.2 }, { x: -1, y: 0.2 }],
 *   depth: 0.1,
 * });
 * ```
 *
 * Along **Z**, not Y, because the outline is authored in the XY plane that §7a
 * makes the 2D plane of this engine: an extruded logo, gear tooth, or panel
 * profile is drawn flat and given thickness towards the viewer, and one that
 * has to stand up is rotated by its node. The solid spans `[-depth/2, depth/2]`.
 *
 * ## Flat side walls, tessellated caps
 *
 * Each outline edge becomes **its own quad with its own normal** — four
 * vertices, not two shared ones — because an extruded profile's edges are
 * meant to look like edges; smoothing them would round a gear tooth. The
 * outward normal of edge `a → b` is `(b − a)` turned a quarter turn, which for
 * a counter-clockwise outline points out of the solid (the builder normalizes
 * either input winding to counter-clockwise first).
 *
 * The **caps are ear-clipped** by §52's tessellator (`tessellation.ts`), which
 * is what makes a concave outline — an L, a star, a gear tooth, a letter — cap
 * correctly. Until 2026-08-09 this paragraph read:
 *
 * > The **caps are a centroid fan**, which is exact for a convex outline and
 * > folds over itself for a concave one — so a concave outline with
 * > `capped: true` is **rejected** (§85) rather than drawn wrongly. §52 makes
 * > tessellation an isolated, replaceable module of this package with a stable
 * > interface; when it lands, this restriction lifts and nothing else here
 * > changes.
 *
 * §52's module landed, and that is what happened: the fan and its centroid
 * vertex are gone, one call to `triangulatePolygon` replaced them, and a capped
 * extrusion now carries `2n` cap vertices rather than `2(n + 1)`. The **same**
 * index list drives both caps (§52 "index-buffer reuse"), reversed for the `-Z`
 * end so both face outwards. What is still refused is what the tessellator
 * refuses — a **self-intersecting** outline, and one enclosing no area —
 * because §52's "self-intersections where well-defined" tier needs a fill rule
 * and a planar-subdivision pass this release does not ship, and refusing loudly
 * beats emitting overlapping triangles (§85). `capped: false` has no
 * restriction beyond finiteness: the side walls are correct for any outline.
 *
 * Optional interior rings cut openings through both caps and carry inward-facing walls.
 * Each ring has its own side-wall UV seam. With `bevelEnabled`, quarter-ellipse
 * bands run from the cap offset to the body offset on both ends. Positive
 * offsets expand the outer wall and narrow each hole. The body stays centered
 * on Z; cap planes lie at ±(depth/2 + bevelThickness) for nonzero segment counts.
 *
 * Uv: the side wall's `u` is arc length around the outline normalized to the
 * perimeter, `v` runs `0` at `-Z` to `1` at `+Z`; each cap's uv is the
 * outline's own bounding box normalized to `[0, 1]²`.
 */
export function extrudeGeometry(
  options: ExtrudeGeometryOptions | MultiShapeExtrudeGeometryOptions = {
    shape: [
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
    ],
    bevelEnabled: true,
  },
): BufferGeometry {
  if ("shapes" in options) {
    const { shapes, ...shared } = options;
    const parts: BufferGeometry[] = [];
    try {
      for (const { outline, holes } of shapes)
        parts.push(extrudeGeometry({ ...shared, shape: outline, holes }));
      if (parts.length === 1) return parts.pop()!;
      if (!parts.length)
        return new BufferGeometry({
          positions: new Float32Array(),
          normals: new Float32Array(),
          uvs: new Float32Array(),
        });
      return mergeGeometries(parts, "preserve");
    } finally {
      for (const part of parts) part.dispose();
    }
  }
  const capped = options.capped ?? true;
  const rings = [options.shape, ...(options.holes ?? [])].map(
    (source, index) => {
      const ring = openPolygonRing(source);
      if (ring.length < 3)
        throw new RangeError(
          `An extruded outline needs at least 3 points; got ${String(ring.length)} (§85).`,
        );
      for (let i = 0; i < ring.length; i++) {
        if (!Number.isFinite(ring[i].x) || !Number.isFinite(ring[i].y))
          throw new RangeError(
            `Outline point ${String(i)} is not finite (§85: NaN and infinite values).`,
          );
      }
      const reverse =
        index === 0 ? doubleSignedArea(ring) < 0 : doubleSignedArea(ring) > 0;
      return reverse ? [...ring].reverse() : ring;
    },
  );
  if (options.extrudePath)
    return projectedExtrusionGeometry(
      rings,
      1,
      { steps: options.steps },
      options.extrudePath,
      capped,
    );
  const depth = options.depth ?? 1;
  if (!Number.isFinite(depth))
    throw new RangeError("Extrusion depth must be finite.");
  const zOffset = options.depthOrigin === "start" ? depth / 2 : 0;
  const worldUVs = options.linearUVs === "world";
  const layers = extrusionLayers(rings, depth, options);
  const capRings = layers[0].rings;
  const shape = capRings.length === 1 ? capRings[0] : capRings.flat();
  const capIndices = capped
    ? triangulatePolygon(capRings[0], capRings.slice(1))
    : undefined;
  const n = shape.length;
  const halfDepth = -layers[0].z;
  const capVertices = capIndices === undefined ? 0 : 2 * n;
  const walls = layers.slice(0, -1);
  const distancesZ = [0];
  for (let i = 0; i < walls.length; i++)
    distancesZ.push(distancesZ[i] + Math.abs(layers[i + 1].z - layers[i].z));
  const totalZ = distancesZ[walls.length];
  const wallV = distancesZ.map((distance, i) =>
    totalZ ? distance / totalZ : i / walls.length,
  );
  const vertexCount = walls.reduce(
    (sum, l) => sum + n * (l.bevelToNext ? 6 : 4),
    capVertices,
  );
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indexCount =
    6 * n * walls.length +
    (capIndices === undefined ? 0 : 2 * capIndices.length);
  const indices = createIndices(indexCount, vertexCount);

  let vertex = 0;
  let index = 0;
  for (const [ringIndex, ring] of rings.entries()) {
    // Arc length around the outline, for the side wall's u.
    const distances = new Float64Array(ring.length + 1);
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      distances[i + 1] = distances[i] + Math.hypot(b.x - a.x, b.y - a.y);
    }
    // A wholly degenerate uncapped outline — every point the same — has no
    // perimeter to normalize u by; fall back to 1 so uv is `0` everywhere rather
    // than NaN, which §85 would then reject and blame on the caller's arithmetic.
    // Unreachable while `capped`, since that path requires a non-zero area.
    const perimeter = distances[ring.length] || 1;

    for (let i = 0; i < ring.length; i += 1) {
      const u0 = distances[i] / perimeter;
      const u1 = distances[i + 1] / perimeter;
      for (let layer = 0; layer < walls.length; layer++) {
        const low = layers[layer],
          high = layers[layer + 1];
        const j = (i + 1) % ring.length;
        const p0 = low.rings[ringIndex][i],
          p1 = low.rings[ringIndex][j],
          p2 = high.rings[ringIndex][j],
          p3 = high.rings[ringIndex][i];
        const v0 = wallV[layer],
          v1 = wallV[layer + 1];
        const horizontalAxis =
          Math.abs(p1.x - p0.x) > Math.abs(p1.y - p0.y) ? "x" : "y";
        const base = vertex;
        const emit = (
          p: Point2D,
          z: number,
          u: number,
          v: number,
          nx: number,
          ny: number,
          nz: number,
        ) => {
          positions[vertex * 3] = p.x;
          positions[vertex * 3 + 1] = p.y;
          positions[vertex * 3 + 2] = z + zOffset;
          normals[vertex * 3] = nx;
          normals[vertex * 3 + 1] = ny;
          normals[vertex * 3 + 2] = nz;
          uvs[vertex * 2] = worldUVs ? p[horizontalAxis] : u;
          uvs[vertex * 2 + 1] = worldUVs ? 1 - (z + zOffset) : v;
          vertex++;
        };
        if (low.bevelToNext) {
          // Capped miters can make a bevel quad nonplanar. Each triangle
          // therefore has its own geometric normal.
          const dz = high.z - low.z;
          const face = (
            a: Point2D,
            b: Point2D,
            c: Point2D,
            second: boolean,
          ) => {
            const bx = b.x - a.x,
              by = b.y - a.y,
              cx = c.x - a.x,
              cy = c.y - a.y,
              bz = second ? dz : 0;
            const nx = by * dz - bz * cy,
              ny = bz * cx - bx * dz,
              nz = bx * cy - by * cx;
            const length = Math.hypot(nx, ny, nz) || 1;
            emit(a, low.z, u0, v0, nx / length, ny / length, nz / length);
            emit(
              b,
              second ? high.z : low.z,
              u1,
              second ? v1 : v0,
              nx / length,
              ny / length,
              nz / length,
            );
            emit(
              c,
              high.z,
              second ? u0 : u1,
              v1,
              nx / length,
              ny / length,
              nz / length,
            );
          };
          face(p0, p1, p2, false);
          face(p0, p2, p3, true);
          for (let k = 0; k < 6; k++) indices[index++] = base + k;
        } else {
          const dx = p1.x - p0.x,
            dy = p1.y - p0.y,
            length = Math.hypot(dx, dy) || 1;
          const direction = Math.sign(high.z - low.z);
          const nx = (dy / length) * direction,
            ny = (-dx / length) * direction;
          emit(p0, low.z, u0, v0, nx, ny, 0);
          emit(p1, low.z, u1, v0, nx, ny, 0);
          emit(p2, high.z, u1, v1, nx, ny, 0);
          emit(p3, high.z, u0, v1, nx, ny, 0);
          for (const k of [0, 1, 2, 0, 2, 3]) indices[index++] = base + k;
        }
      }
    }
  }

  if (capIndices !== undefined) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of shape) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    // Both spans are strictly positive: `triangulatePolygon` has already
    // rejected an outline enclosing no area, and a zero span in either axis
    // means a degenerate segment, which encloses none.
    const spanX = maxX - minX;
    const spanY = maxY - minY;

    for (const front of [true, false]) {
      const z = front ? halfDepth : -halfDepth;
      const sign = front ? 1 : -1;
      const base = vertex;
      for (const point of shape) {
        positions[vertex * 3] = point.x;
        positions[vertex * 3 + 1] = point.y;
        positions[vertex * 3 + 2] = z + zOffset;
        normals[vertex * 3 + 2] = sign;
        uvs[vertex * 2] = worldUVs ? point.x : (point.x - minX) / spanX;
        uvs[vertex * 2 + 1] = worldUVs ? point.y : (point.y - minY) / spanY;
        vertex += 1;
      }
      for (let i = 0; i < capIndices.length; i += 3) {
        indices[index] = base + capIndices[i];
        // The +Z cap keeps the tessellator's counter-clockwise order; the -Z
        // cap reverses each triangle, so both face outwards (§7a).
        indices[index + 1] = base + capIndices[front ? i + 1 : i + 2];
        indices[index + 2] = base + capIndices[front ? i + 2 : i + 1];
        index += 3;
      }
    }
  }

  const geometry = new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
  const sideCount = 6 * n * walls.length;
  if (capIndices) geometry.addGroup(sideCount, 2 * capIndices.length, 0);
  geometry.addGroup(0, sideCount, 1);
  return geometry;
}

/**
 * A circular cross-section swept along a 3D polyline (§53 "tube").
 *
 * ```ts
 * const geometry = tubeGeometry({
 *   path: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0.5, z: 0 }, { x: 2, y: 0, z: 0 }],
 *   radius: 0.05,
 * });
 * ```
 *
 * The frame is **parallel-transported**, not rebuilt per point from a fixed
 * up-vector: an initial normal perpendicular to the first tangent is carried
 * along the path by projecting it onto each new tangent's plane and
 * renormalizing. A Frenet frame would flip the tube inside out wherever the
 * curvature vanishes (a straight run) or reverses (an inflection), which is
 * exactly what a cable, a pipe run, or a §119 winding path is full of.
 *
 * An open tube has no end caps. Capping a swept path means answering what a
 * cap looks like at an arbitrary orientation, and a caller who needs closed
 * ends adds a sphere. Normals are the analytic radial direction in the local
 * frame. Uv is `u` around the tube and `v = i / (path.length − 1)` along it.
 */
export function tubeGeometry(options: TubeGeometryOptions): BufferGeometry {
  const source = options.path;
  const closed = options.closed ?? false;
  let path: readonly Point3D[];
  if ("getPointAt" in source) {
    const segments = requireSegments(
      "tubularSegments",
      options.tubularSegments ?? 64,
      closed ? 3 : 1,
    );
    path = Array.from({ length: segments + (closed ? 0 : 1) }, (_, i) => {
      const { x, y, z } = source.getPointAt(i / segments);
      return { x, y, z };
    });
  } else {
    path = source;
  }
  if (closed) {
    if (path.length < 3)
      throw new RangeError("A closed tube needs at least three path points.");
    const first = path[0];
    const last = path[path.length - 1];
    if (first.x !== last.x || first.y !== last.y || first.z !== last.z)
      path = [...path, first];
    if (path.length < 4)
      throw new RangeError(
        "A closed tube needs at least three path points before the seam.",
      );
  }
  if (path.length < 2) {
    throw new RangeError(
      `tubeGeometry needs at least 2 path points to sweep along; got ` +
        `${String(path.length)} (§85).`,
    );
  }
  for (let i = 0; i < path.length; i += 1) {
    if (
      !Number.isFinite(path[i].x) ||
      !Number.isFinite(path[i].y) ||
      !Number.isFinite(path[i].z)
    ) {
      throw new RangeError(
        `Path point ${String(i)} is not finite (§85: NaN and infinite values).`,
      );
    }
  }
  const radius = requirePositive("radius", options.radius ?? 0.1);
  const columns = requireSegments(
    "radialSegments",
    options.radialSegments ?? 16,
    3,
  );

  const rings = path.length - 1;
  const stride = columns + 1;
  const vertexCount = stride * path.length;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  // Carried frame: `n` is the transported normal, `t` the current tangent.
  let normalX = 0;
  let normalY = 0;
  let normalZ = 0;

  for (let ring = 0; ring < path.length; ring += 1) {
    const previous = path[ring === 0 ? (closed ? rings - 1 : 0) : ring - 1];
    const next = path[ring === rings ? (closed ? 1 : rings) : ring + 1];
    let tangentX = next.x - previous.x;
    let tangentY = next.y - previous.y;
    let tangentZ = next.z - previous.z;
    const tangentLength = Math.hypot(tangentX, tangentY, tangentZ);
    if (tangentLength === 0) {
      throw new RangeError(
        `Path points ${String(ring - 1)} and ${String(ring + 1)} coincide, so ` +
          "the tube has no direction to sweep in (§85).",
      );
    }
    tangentX /= tangentLength;
    tangentY /= tangentLength;
    tangentZ /= tangentLength;

    const alignment =
      normalX * tangentX + normalY * tangentY + normalZ * tangentZ;
    if (ring === 0 || Math.abs(alignment) > 1 - 1e-12) {
      // Seed the frame (also handles a corner turning directly into the previous normal) with the axis least aligned with the tangent, so the
      // cross product below is never degenerate.
      const ax = Math.abs(tangentX);
      const ay = Math.abs(tangentY);
      const az = Math.abs(tangentZ);
      const seed =
        ax <= ay && ax <= az ? [1, 0, 0] : ay <= az ? [0, 1, 0] : [0, 0, 1];
      normalX = seed[0];
      normalY = seed[1];
      normalZ = seed[2];
    }
    // Parallel transport: strip the tangential part and renormalize.
    const dot = normalX * tangentX + normalY * tangentY + normalZ * tangentZ;
    normalX -= dot * tangentX;
    normalY -= dot * tangentY;
    normalZ -= dot * tangentZ;
    const normalLength = Math.hypot(normalX, normalY, normalZ);
    normalX /= normalLength;
    normalY /= normalLength;
    normalZ /= normalLength;

    // `binormal = normal × tangent`, the handedness that makes the swept ring
    // advance the way `gridIndices` expects (see `primitive-support.ts`).
    const binormalX = normalY * tangentZ - normalZ * tangentY;
    const binormalY = normalZ * tangentX - normalX * tangentZ;
    const binormalZ = normalX * tangentY - normalY * tangentX;

    const v = ring / rings;
    const centre = path[ring];
    for (let column = 0; column <= columns; column += 1) {
      const u = column / columns;
      const theta = 2 * Math.PI * u;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const nx = normalX * cos + binormalX * sin;
      const ny = normalY * cos + binormalY * sin;
      const nz = normalZ * cos + binormalZ * sin;
      const index = ring * stride + column;
      positions[index * 3] = centre.x + radius * nx;
      positions[index * 3 + 1] = centre.y + radius * ny;
      positions[index * 3 + 2] = centre.z + radius * nz;
      normals[index * 3] = nx;
      normals[index * 3 + 1] = ny;
      normals[index * 3 + 2] = nz;
      uvs[index * 2] = u;
      uvs[index * 2 + 1] = v;
    }
  }

  if (closed) alignClosedTubeFrames(path, stride, radius, positions, normals);
  const indices = createIndices(rings * columns * 6, vertexCount);
  gridIndices(rings, columns, indices);
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
}

/**
 * Distributes the transported frame's residual rotation around a loop.
 * The final row duplicates the first exactly while retaining its terminal UV.
 */
function alignClosedTubeFrames(
  path: readonly Point3D[],
  stride: number,
  radius: number,
  positions: Float32Array,
  normals: Float32Array,
): void {
  const rings = path.length - 1;
  const seam = rings * stride * 3;
  const tangent = new Vector3();
  const normal = new Vector3().fromArray(normals, seam);
  const first = new Vector3().fromArray(normals);
  const perpendicular = new Vector3().crossVectors(normal, first);
  const before = path[rings - 1];
  const after = path[1];
  tangent
    .set(after.x - before.x, after.y - before.y, after.z - before.z)
    .normalize();
  const twist = Math.atan2(tangent.dot(perpendicular), normal.dot(first));
  for (let ring = 1; ring < rings; ring += 1) {
    const previous = path[ring - 1];
    const next = path[ring + 1];
    tangent
      .set(next.x - previous.x, next.y - previous.y, next.z - previous.z)
      .normalize();
    const angle = twist * (ring / rings);
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const center = path[ring];
    for (let column = 0; column < stride; column += 1) {
      const index = (ring * stride + column) * 3;
      normal.fromArray(normals, index);
      perpendicular.crossVectors(tangent, normal);
      normal.scale(cosine).addScaled(perpendicular, sine);
      normal.toArray(normals, index);
      positions[index] = center.x + radius * normal.x;
      positions[index + 1] = center.y + radius * normal.y;
      positions[index + 2] = center.z + radius * normal.z;
    }
  }
  normals.copyWithin(seam, 0, stride * 3);
  positions.copyWithin(seam, 0, stride * 3);
}

/**
 * A regular grid of height samples in the **XZ plane**, displaced along Y (§53
 * "height field").
 *
 * ```ts
 * const geometry = heightFieldGeometry({
 *   heights: samples,        // rows × columns, row-major
 *   columns: 64,
 *   rows: 64,
 *   width: 100,
 *   depth: 100,
 * });
 * ```
 *
 * XZ with Y up is the orientation `@fourjs/physics`' height-field collider (§24)
 * uses, and it is the one terrain, a machined surface, or a scalar field over a
 * plan view arrives in. The field is centred on the origin: `x` spans
 * `[-width/2, width/2]` and `z` spans `[-depth/2, depth/2]`, whatever the
 * heights do.
 *
 * Normals are **central differences** of the sampled surface —
 * `(−∂y/∂x, 1, −∂y/∂z)` normalized, one-sided at the borders — rather than
 * averaged face normals: the height field *is* a sampled function, so its
 * gradient is the honest normal and costs two subtractions per vertex. Uv is
 * the grid's own parameter square, `u` with `+X` and `v` with `+Z`.
 *
 * Unlike every other builder here the grid is **open**: there is no seam to
 * duplicate, so a `rows × columns` field is exactly `rows · columns` vertices.
 */
export function heightFieldGeometry(
  options: HeightFieldGeometryOptions,
): BufferGeometry {
  const columns = requireSegments("columns", options.columns, 2);
  const rows = requireSegments("rows", options.rows, 2);
  const width = requirePositive("width", options.width ?? 1);
  const depth = requirePositive("depth", options.depth ?? 1);
  const heights = options.heights;
  if (heights.length !== rows * columns) {
    throw new RangeError(
      `heightFieldGeometry needs exactly rows × columns = ` +
        `${String(rows * columns)} height samples; got ` +
        `${String(heights.length)} (§85).`,
    );
  }
  for (let i = 0; i < heights.length; i += 1) {
    if (!Number.isFinite(heights[i])) {
      throw new RangeError(
        `Height sample ${String(i)} is ${String(heights[i])}; heights must be ` +
          "finite (§85: NaN and infinite values).",
      );
    }
  }

  const vertexCount = rows * columns;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const stepX = width / (columns - 1);
  const stepZ = depth / (rows - 1);

  const at = (row: number, column: number): number =>
    heights[row * columns + column];

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      positions[index * 3] = -width / 2 + column * stepX;
      positions[index * 3 + 1] = at(row, column);
      positions[index * 3 + 2] = -depth / 2 + row * stepZ;

      const left = column === 0 ? column : column - 1;
      const right = column === columns - 1 ? column : column + 1;
      const back = row === 0 ? row : row - 1;
      const front = row === rows - 1 ? row : row + 1;
      const gradientX =
        (at(row, right) - at(row, left)) / ((right - left) * stepX);
      const gradientZ =
        (at(front, column) - at(back, column)) / ((front - back) * stepZ);
      const length = Math.hypot(gradientX, 1, gradientZ);
      normals[index * 3] = -gradientX / length;
      normals[index * 3 + 1] = 1 / length;
      normals[index * 3 + 2] = -gradientZ / length;

      uvs[index * 2] = column / (columns - 1);
      uvs[index * 2 + 1] = row / (rows - 1);
    }
  }

  const indices: IndexArray = createIndices(
    (rows - 1) * (columns - 1) * 6,
    vertexCount,
  );
  gridIndices(rows - 1, columns - 1, indices, 0, 0, columns);
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices,
    mode: "triangles",
  });
}
