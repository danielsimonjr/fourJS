/**
 * The §51 path model — the vector-level source data every 2D shape, stroke,
 * and text-along-a-curve is built from, and the module that turns it into the
 * polylines §52's tessellator eats.
 *
 * §51 specifies a path as a *command list* built through a fluent API:
 *
 * ```ts
 * const path = new Path();
 * path.moveTo(0, 0);
 * path.lineTo(100, 0);
 * path.quadraticCurveTo(150, 50, 100, 100);
 * path.cubicCurveTo(75, 125, 25, 125, 0, 100);
 * path.arc(0, 50, 25, 0, Math.PI);
 * path.close();
 * ```
 *
 * That is exactly {@link Path}: the six segment kinds §51 lists (move, line,
 * quadratic Bézier, cubic Bézier, circular *and* elliptical arc, close) stored
 * as a readable {@link PathCommand} list, with the builder methods as the only
 * way to append to it. There is deliberately **no** `fromCommands` constructor:
 * every operation below assumes a well-formed list (no segment before a
 * `moveTo`, no `close` without an open subpath), and the builder is what makes
 * that an invariant rather than a hope. §79's serialization packet is the one
 * that will need a validating parse, and it can have one.
 *
 * Placement is §98's: *"`geometry`: 2D and 3D geometry, **path model**,
 * tessellation module (§52)"*. `@fourjs/math` owns curves as math; `@fourjs/scene`
 * owns nodes. A `Path` is neither — it is the 2D geometry source `R-23`'s shape
 * nodes, `R-16`'s paints, `R-26`'s SVG bridge and §56's text-on-a-path all read.
 *
 * ## What ships here, and what is staged (§51, 2026-08-09; offset 2026-12-04)
 *
 * §51 lists seventeen required operations. Fourteen are here:
 *
 * | §51 operation                     | this module                                                 |
 * | --------------------------------- | ----------------------------------------------------------- |
 * | move, line, quadratic, cubic      | {@link Path.moveTo}, {@link Path.lineTo}, {@link Path.quadraticCurveTo}, {@link Path.cubicCurveTo} |
 * | circular and elliptical arc       | {@link Path.arc}, {@link Path.ellipse}                       |
 * | close path                        | {@link Path.close}                                           |
 * | flatten                           | {@link Path.flatten} (adaptive) and {@link Path.fillRings}    |
 * | subdivide                         | {@link Path.subdivide} (exact, curve-preserving)              |
 * | simplify                          | {@link Path.simplify} (polyline runs; curve refitting staged) |
 * | reverse                           | {@link Path.reverse}                                          |
 * | transform                         | {@link Path.transform}                                        |
 * | compute length                    | {@link Path.length}                                           |
 * | evaluate point, tangent, normal   | {@link Path.pointAt}, {@link Path.tangentAt}, {@link Path.normalAt} |
 * | closest-point query               | {@link Path.closestPoint}                                     |
 * | offset path                       | {@link Path.offset} (§58's joins and caps over the flattening) |
 * | fill rules (nonzero, even-odd)    | {@link Path.fillRule}, honoured by {@link Path.fillRings}     |
 *
 * The rest: **union / intersection / subtraction / xor** ship here as
 * flatten-then-clip — see {@link booleanOp}. That is not a planar subdivision
 * of the curve arrangement for Boolean *output*; it is an honest polygon Boolean
 * on flattened closed contours, exact for crossing convex operands and
 * documented-approximate for concave rings and holes. The arrangement itself is
 * built one level down, in {@link Path.fillRings}: a contour whose edges **cross
 * or touch** is filled through the faces it cuts the plane into, so the fill-rule
 * answer exists for self-intersecting input even though the Boolean result is
 * still a polygon clip.
 *
 * ## Flattening feeds §52 directly (the `R-25` handoff)
 *
 * {@link Path.flatten} returns one point array per subpath, and those arrays
 * are the exact input shape {@link triangulatePolygon} documents: a closed ring
 * whose last point is **not** repeated, in either winding. A filled shape is
 * therefore two calls:
 *
 * ```ts
 * for (const { outline, holes } of path.fillRings(0.05)) {
 *   const indices = triangulatePolygon(outline, holes);
 * }
 * ```
 *
 * {@link Path.fillRings} is the half that {@link Path.flatten} cannot do alone:
 * §52's tessellator takes *one* outline plus its holes, and a path with several
 * subpaths (the letter "O", a washer, an "i" with its dot) has to be sorted
 * into those groups first. Which ring is a hole is precisely what §51's **fill
 * rules** decide, so the two arrived together — and the grouping falls out of
 * the same containment pass, which is what lets an island (a filled ring inside
 * a hole) be handed over as its *own* group instead of tripping §52's
 * documented refusal of a hole inside a hole.
 *
 * §52's incremental stroke meshes live in PathStrokeSegments. Draw commands
 * retain their IDs while endpoints move, and a change propagates only to
 * the next section starting at the edited endpoint.
 *
 * ## Determinism (§33) is **per segment kind**, and one kind is different
 *
 * `R-25` established the house rule: a claim of §33's `cross-platform` tier
 * means every step uses only `+`, `-`, `*`, `/`, `%` and comparisons on IEEE-754
 * doubles — the operations ECMA-262 defines as *exactly* rounded — and no
 * `Math.sin`, `Math.cos`, `Math.acos`, `Math.atan2` or `Math.sqrt`, all of
 * which ECMA-262 leaves implementation-approximated. Applied honestly to a path
 * model, that rule does not give one answer, it gives two:
 *
 * | segment kind        | flattening tier | why                                                                     |
 * | ------------------- | --------------- | ----------------------------------------------------------------------- |
 * | move, line, close   | cross-platform  | the points are the caller's                                             |
 * | quadratic, cubic    | cross-platform  | de Casteljau at `t = ½` is `(a + b) × 0.5` — one rounding, exact halving; the flatness test is a cross product compared against a squared tolerance |
 * | **arc, ellipse**    | **same-runtime** | a point on an arc *is* `centre + r·(cos θ, sin θ)`; there is no exact route to it |
 *
 * There is no way to flatten an arc given as a centre and two angles without
 * evaluating a transcendental, so this module does not pretend otherwise: an
 * arc's sample **values** come from `Math.cos`/`Math.sin` and its sample
 * **count** from `Math.acos`, which means two conforming engines may legally
 * disagree in the last bits *and* — at a tolerance that lands exactly on a
 * `Math.ceil` boundary — by one sample. Both are stated, and
 * `tests/determinism/path.test.ts` pins the two tiers **separately**, with two
 * digests and two tier labels in one golden, so a future edit that quietly
 * introduces a `Math.hypot` into the Bézier path breaks a golden whose stated
 * tier is `cross-platform` rather than hiding inside a same-runtime average.
 *
 * The measuring operations sort the same way: {@link Path.closestPoint} *picks*
 * its edge by comparing squared distances (cross-platform), then takes one
 * `Math.sqrt` to report the distance (same-runtime); {@link Path.length},
 * {@link Path.tangentAt} and {@link Path.normalAt} are same-runtime for the
 * same one-line reason. {@link Path.subdivide}, {@link Path.reverse} and
 * {@link Path.simplify} are exact operations on the command list — halving a
 * sweep, swapping two control points, dropping a vertex — and so are
 * cross-platform for every kind, arcs included, with one honest exception:
 * they need to know where each segment *starts*, and the start of a segment
 * that follows an arc is that arc's end point, which costs a `Math.cos` and a
 * `Math.sin`. A path of lines and Béziers is fully cross-platform under all
 * three; a Bézier drawn immediately after an arc inherits the arc's tier.
 * {@link Path.transform} is cross-platform on a path of points and lines and
 * curves, and same-runtime on a path containing an arc — mapping an arc needs
 * the matrix's scale and rotation, which needs `Math.sqrt` and `Math.atan2`.
 * {@link Path.offset} is same-runtime throughout, for the same one-line
 * reason: every offset point divides by a segment length, the miter-limit
 * comparison takes one more `Math.sqrt`, and `round` joins and caps evaluate
 * `Math.cos`/`Math.sin` fans — while its `miter`, `bevel` and crossing
 * corners are exact on axis-aligned and Pythagorean input at binary-fraction
 * distances, which is what the offset tests assert vertex for vertex.
 *
 * Order-dependence is closed the way `R-25` closed it: commands are processed
 * in list order, subpaths in command order, rings in subpath order, and every
 * tie — the closest edge in {@link Path.closestPoint}, the immediate container
 * in {@link Path.fillRings} — is broken by the lower index. There is no hash
 * iteration, no `Array.prototype.sort`, no clock and no RNG below.
 *
 * ## Refusals (§85)
 *
 * The house rule is refuse loudly rather than rewrite silently. `RangeError` is
 * thrown for: a non-finite coordinate, angle, radius or tolerance; a
 * non-positive radius or tolerance; a segment appended before any `moveTo`; a
 * `close` with no open subpath; a `t` outside `[0, 1]`; an evaluation on a path
 * of zero length; a projective (non-affine) matrix; and a non-similarity matrix
 * applied to a path containing an arc — the one case where the honest answer is
 * "this needs the staged ellipse decomposition", not a silently wrong ellipse.
 *
 * ## Cost
 *
 * Flattening is linear in the emitted point count. Bézier subdivision is
 * recursive with a hard depth cap of {@link MAX_SUBDIVISION_DEPTH} (2^16
 * segments per curve), which is what guarantees termination for a tolerance so
 * small that the flatness test can never pass. {@link Path.fillRings} is
 * O(rings² × points) — a containment probe of every ring against every other —
 * which is the same order as the tessellation that follows it and is dominated
 * by it for anything with a handful of subpaths. The measuring operations share
 * one cached flattening per tolerance, so a text layout sampling a hundred
 * glyph origins along a path flattens it once.
 *
 * Measured (2026-08-09, Node 22): flattening a four-cubic circle of radius 100
 * to a 0.05 tolerance — 256 points — takes 0.047 ms, and a 500-quadratic path
 * (1 137 points) 0.15 ms; `fillRings` on a two-ring frame is 0.006 ms;
 * `length()` on the circle is 0.038 ms. The §52 tessellation that follows is
 * **twenty times** the cost of the flattening that feeds it (0.99 ms for those
 * 256 points), which is where the attention goes when 2D gets slow — this
 * module is not the bottleneck it would be easy to assume it is.
 */

import { BufferGeometry } from "./buffer-geometry.js";
import { doubleSignedArea } from "./contour-area.js";
import type { Matrix3 } from "@fourjs/math";

import {
  countFillBandEdge,
  countFillCorner,
  countFillPairCheck,
  countFillPoint,
  countFillPredicate,
  countFillRetraceCheck,
  countFillRingPairCheck,
  countFillTileOp,
  countFillVertexPair,
  countIndexedRing,
  MAXIMUM_FILL_WORK,
  resetFillWork,
} from "./fill-work.js";
import { booleanPolygons, type BooleanOp } from "./path-boolean.js";
import { requirePositive } from "./primitive-support.js";
import { GeometryWorkLimitError } from "./work-limit.js";
import {
  DEFAULT_MITER_LIMIT,
  expandStroke,
  triangulatePolygon,
  type Point2D,
  type Polyline2D,
} from "./tessellation.js";

export type { BooleanOp } from "./path-boolean.js";

/** A full turn in radians — the period every arc sweep is normalized into. */
const TAU = Math.PI * 2;

/**
 * Default flattening tolerance in world units (§7a/§40): the greatest distance
 * a flattened polyline is allowed to stray from the true curve.
 *
 * One hundredth of a world unit. A caller that knows its scale — a glyph
 * outline in em units, a chart in data units, a shape authored in pixels —
 * should pass its own; this default exists so `path.flatten()` means something
 * sensible for content authored at the tens-of-units scale §120's 2D tier
 * assumes, not so it can be left alone forever.
 */
export const DEFAULT_FLATTEN_TOLERANCE = 0.01;

/**
 * Hard ceiling on Bézier subdivision depth: 2^16 = 65 536 line segments per
 * curve.
 *
 * A termination guarantee, not a quality target. Subdivision error falls by
 * roughly 4× per level, so a curve spanning a thousand world units reaches a
 * 0.001-unit tolerance in about ten levels; the cap is only reached by a
 * tolerance small enough that no finite polyline could satisfy it, and reaching
 * it produces the finest polyline this module will ever emit rather than an
 * error or a hang.
 */
export const MAX_SUBDIVISION_DEPTH = 16;

/**
 * Hard ceiling on the chords of one flattened arc, the same 2^16 that
 * {@link MAX_SUBDIVISION_DEPTH} allows one curve.
 *
 * The angular step reaches zero when `tolerance / radius` is below what a
 * double can subtract from one. Without the cap the chord count would then be
 * infinite and the arc would never end.
 */
const MAX_ARC_SEGMENTS = 1 << MAX_SUBDIVISION_DEPTH;

/**
 * The most points one flattening may emit, over all subpaths (§85).
 *
 * A curve or arc can ask for 2^16 points, so a short command list with huge
 * coordinates could otherwise ask for billions. Past this count the flattening
 * throws a `RangeError` and the caller should pass a larger tolerance.
 */
const MAXIMUM_FLATTENED_POINTS = 1 << 22;

/**
 * Highest {@link Path.subdivide} count: each curve becomes 2^16 curves of the
 * same kind. Past it the caller wants {@link Path.flatten}, not a command list
 * with sixty-five thousand entries per curve, and saying so is more useful than
 * running out of memory.
 */
const MAX_SUBDIVIDE_TIMES = 16;

/**
 * Relative slack when classifying a matrix as a similarity (uniform scale plus
 * rotation, optionally with a reflection).
 *
 * An exact test is the wrong tool here: a rotation matrix built from
 * `Math.cos`/`Math.sin` satisfies it exactly, but the *product* of a rotation
 * and a translation and a scale accumulates a few ulps, and refusing to
 * transform an arc by a matrix that is a similarity to within a part in 10^12
 * would be a bug rather than rigour. The slack applies to the classification
 * only — never to the transformed coordinates, which are whatever the matrix
 * says they are.
 */
const SIMILARITY_EPSILON = 1e-12;

/**
 * How a path's subpaths combine into a filled region (§51 "Fill rules").
 *
 * - `nonzero`: a point is inside when the signed number of times the path winds
 *   around it is not zero. Two nested rings drawn the same way therefore fill
 *   solid; the inner one only cuts a hole if it winds the other way.
 * - `even-odd`: a point is inside when a ray from it crosses the path an odd
 *   number of times. Nesting alternates filled and empty regardless of winding.
 *
 * `nonzero` is the default, matching SVG and Canvas.
 */
export type FillRule = "nonzero" | "even-odd";

/** Starts a new subpath at a point (§51 "move"). */
export interface PathMoveCommand {
  readonly kind: "move";
  /** Horizontal coordinate of the new current point. */
  readonly x: number;
  /** Vertical coordinate of the new current point. */
  readonly y: number;
}

/** A straight segment from the current point (§51 "line"). */
export interface PathLineCommand {
  readonly kind: "line";
  /** Horizontal coordinate of the segment's end. */
  readonly x: number;
  /** Vertical coordinate of the segment's end. */
  readonly y: number;
}

/** A quadratic Bézier from the current point (§51 "quadratic Bézier"). */
export interface PathQuadraticCommand {
  readonly kind: "quadratic";
  /** Horizontal coordinate of the single control point. */
  readonly controlX: number;
  /** Vertical coordinate of the single control point. */
  readonly controlY: number;
  /** Horizontal coordinate of the curve's end. */
  readonly x: number;
  /** Vertical coordinate of the curve's end. */
  readonly y: number;
}

/** A cubic Bézier from the current point (§51 "cubic Bézier"). */
export interface PathCubicCommand {
  readonly kind: "cubic";
  /** Horizontal coordinate of the control point leaving the current point. */
  readonly control1X: number;
  /** Vertical coordinate of the control point leaving the current point. */
  readonly control1Y: number;
  /** Horizontal coordinate of the control point entering the end point. */
  readonly control2X: number;
  /** Vertical coordinate of the control point entering the end point. */
  readonly control2Y: number;
  /** Horizontal coordinate of the curve's end. */
  readonly x: number;
  /** Vertical coordinate of the curve's end. */
  readonly y: number;
}

/**
 * A circular or elliptical arc (§51 "circular and elliptical arc"), in centre
 * parameterization: the point at angle `θ` is
 * `centre + R(rotation) · (radiusX·cos θ, radiusY·sin θ)`.
 *
 * The command stores a **signed sweep** rather than the end angle the builder
 * was given. Two different `(startAngle, endAngle, counterclockwise)` triples
 * can describe the same arc — `(0, π)` and `(0, −π, true)` differ, `(0, 3π)`
 * and `(0, π)` do not — and a model that kept the raw triple would have to
 * re-derive the sweep in every operation that touches an arc.
 * {@link Path.arc} and {@link Path.ellipse} normalize once, here, into
 * `|deltaAngle| ≤ 2π`; reversing an arc negates it, splitting one halves it.
 *
 * When the current point is not the arc's start point, the arc contributes an
 * implicit straight segment to it first — the Canvas rule, and the one that
 * makes a rounded rectangle expressible as alternating lines and arcs.
 */
export interface PathArcCommand {
  readonly kind: "arc";
  /** Horizontal coordinate of the ellipse's centre. */
  readonly centerX: number;
  /** Vertical coordinate of the ellipse's centre. */
  readonly centerY: number;
  /** Semi-axis along the ellipse's local X axis. Always positive. */
  readonly radiusX: number;
  /** Semi-axis along the ellipse's local Y axis. Always positive. */
  readonly radiusY: number;
  /** Rotation of the ellipse's local axes about its centre, in radians (§7b). */
  readonly rotation: number;
  /** Angle of the arc's first point, in the ellipse's local frame, in radians. */
  readonly startAngle: number;
  /**
   * Signed sweep in radians, `−2π … 2π`. Positive sweeps counter-clockwise in
   * the Y-up plane (§7a).
   */
  readonly deltaAngle: number;
}

/**
 * Closes the current subpath with a straight segment back to its first point
 * (§51 "close path").
 *
 * The closing segment is implicit: it is not a {@link PathLineCommand}, it
 * carries no coordinates, and it exists in the flattened output only as the
 * edge from the ring's last point back to its first.
 */
export interface PathCloseCommand {
  readonly kind: "close";
}

/**
 * A command that draws — everything except `move` and `close`, which position
 * the pen rather than mark the page.
 *
 * Having the narrower type is what lets the operations that walk *segments*
 * (reversing one, splitting one) be exhaustive over four kinds instead of
 * carrying two cases that cannot arise.
 */
export type PathSegmentCommand =
  PathLineCommand | PathQuadraticCommand | PathCubicCommand | PathArcCommand;

/** One entry of a {@link Path}'s command list — §51's six segment kinds. */
export type PathCommand =
  | PathMoveCommand
  | PathLineCommand
  | PathQuadraticCommand
  | PathCubicCommand
  | PathArcCommand
  | PathCloseCommand;

/** Options of the {@link Path} constructor. */
export interface PathOptions {
  /** How subpaths combine into a filled region. Defaults to `nonzero`. */
  fillRule?: FillRule;
}

/**
 * One filled region: an outer ring and the rings cut out of it — exactly the
 * two arguments {@link triangulatePolygon} takes.
 *
 * Produced by {@link Path.fillRings}. Both the outline and each hole are closed
 * rings whose last point is **not** repeated, in whatever winding the path was
 * authored with (§52's tessellator accepts either, per ring).
 */
export interface PathFillRings {
  /** The region's outer boundary. */
  readonly outline: readonly Point2D[];
  /** Rings cut out of {@link PathFillRings.outline}. */
  readonly holes: readonly (readonly Point2D[])[];
}

/** The answer to a {@link Path.closestPoint} query (§51 "closest-point query"). */
export interface PathClosestPoint {
  /** The closest point found on the flattened path. */
  readonly point: Point2D;
  /**
   * Distance from the queried point to {@link PathClosestPoint.point}.
   *
   * The only same-runtime number in this record: the *choice* of point compares
   * squared distances and is cross-platform, the square root that reports it is
   * not (see this module's determinism section).
   */
  readonly distance: number;
  /**
   * Normalized arc-length position of {@link PathClosestPoint.point} along the
   * path, `0 … 1` — the same parameter {@link Path.pointAt} takes.
   */
  readonly t: number;
}

/** How two offset segments meet at a corner (§58 `StrokeStyle.lineJoin`). */
export type PathOffsetLineJoin = "miter" | "bevel" | "round";

/** How an open subpath's offset ends are finished (§58 `StrokeStyle.lineCap`). */
export type PathOffsetLineCap = "butt" | "round" | "square";

/** Options of {@link Path.offset}. */
export interface PathOffsetOptions {
  /** How corners are filled (§58). Defaults to `"miter"`. */
  lineJoin?: PathOffsetLineJoin;
  /** How an open subpath's offset ends are finished (§58). Defaults to `"butt"`. */
  lineCap?: PathOffsetLineCap;
  /**
   * Ratio of the miter's reach past the corner to the offset distance past
   * which a `"miter"` join is drawn as a `"bevel"`; at least 1, defaults to
   * {@link DEFAULT_MITER_LIMIT} — the same ratio the stroke band applies, so
   * one limit serves both operations.
   */
  miterLimit?: number;
  /**
   * Flattening tolerance for the subpaths, and the sagitta tolerance for
   * round joins and caps, in world units. Defaults to
   * {@link DEFAULT_FLATTEN_TOLERANCE}.
   */
  tolerance?: number;
}

/**
 * A 2D path: an ordered list of §51's segment commands, built through a fluent
 * API and read through the operations §51 requires.
 *
 * ```ts
 * const path = new Path()
 *   .moveTo(0, 0)
 *   .lineTo(100, 0)
 *   .quadraticCurveTo(150, 50, 100, 100)
 *   .cubicCurveTo(75, 125, 25, 125, 0, 100)
 *   .arc(0, 50, 25, 0, Math.PI)
 *   .close();
 *
 * path.length();                 // world units along the path
 * path.flatten(0.05);            // one polyline per subpath
 * path.fillRings(0.05);          // outline/hole groups, per the fill rule
 * path.union(other);             // §51 Boolean, flatten-then-clip
 * ```
 *
 * ## Mutation, and what returns what
 *
 * The **builder** methods mutate the path and return `this`, so they chain.
 * Every **operation** that produces a different shape —
 * {@link Path.transform}, {@link Path.reverse}, {@link Path.subdivide},
 * {@link Path.simplify}, {@link Path.clone}, {@link Path.union} and the other
 * §51 Booleans — returns a **new** `Path` and
 * leaves the receiver untouched. That split is deliberate: a path is source
 * data that other objects hold references to, and an in-place `transform` would
 * be the kind of silent shared-state rewrite §85 exists to prevent.
 *
 * The command objects themselves are deeply readonly and are shared, not
 * copied, between a path and its clone.
 */
export class Path {
  /** The appended commands, in order. Never rewritten in place. */
  #commands: PathCommand[] = [];

  /** Whether a current point exists — true after any command at all. */
  #hasCurrent = false;

  /** Whether a subpath is open — true except at the start and after `close`. */
  #openSubpath = false;

  /**
   * Cached flattening behind the measuring operations, keyed by tolerance.
   *
   * {@link Path.flatten} and {@link Path.fillRings} deliberately do *not* use
   * it: they hand their arrays to the caller, and a cache whose contents a
   * caller can mutate is a bug waiting for a second caller. The measuring
   * operations only read, so they share.
   */
  #sampleCache:
    { readonly tolerance: number; readonly sample: SampledPath } | undefined;

  /**
   * How this path's subpaths combine into a filled region (§51 "Fill rules").
   * Read by {@link Path.fillRings}; carried by every operation that returns a
   * new path.
   */
  fillRule: FillRule;

  /** Constructs an empty path. */
  constructor(options: PathOptions = {}) {
    this.fillRule = options.fillRule ?? "nonzero";
  }

  /**
   * The command list, in append order (§51's model, readable).
   *
   * Live, not a copy: appending to the path is visible here immediately. The
   * commands are readonly objects, so reading them cannot corrupt the path.
   */
  get commands(): readonly PathCommand[] {
    return this.#commands;
  }

  /** Whether no command has been appended yet. */
  get isEmpty(): boolean {
    return this.#commands.length === 0;
  }

  /** Starts a new subpath at `(x, y)` (§51 "move"). */
  moveTo(x: number, y: number): this {
    requireFinite("x", x);
    requireFinite("y", y);
    return this.#append({ kind: "move", x, y });
  }

  /** Appends a straight segment from the current point to `(x, y)` (§51 "line"). */
  lineTo(x: number, y: number): this {
    this.#requireCurrent("lineTo");
    requireFinite("x", x);
    requireFinite("y", y);
    return this.#append({ kind: "line", x, y });
  }

  /**
   * Appends a quadratic Bézier from the current point through control point
   * `(controlX, controlY)` to `(x, y)` (§51 "quadratic Bézier").
   */
  quadraticCurveTo(
    controlX: number,
    controlY: number,
    x: number,
    y: number,
  ): this {
    this.#requireCurrent("quadraticCurveTo");
    requireFinite("controlX", controlX);
    requireFinite("controlY", controlY);
    requireFinite("x", x);
    requireFinite("y", y);
    return this.#append({ kind: "quadratic", controlX, controlY, x, y });
  }

  /**
   * Appends a cubic Bézier from the current point through control points
   * `(control1X, control1Y)` and `(control2X, control2Y)` to `(x, y)`
   * (§51 "cubic Bézier").
   *
   * Named as §51 names it — `cubicCurveTo`, not Canvas's `bezierCurveTo`.
   */
  cubicCurveTo(
    control1X: number,
    control1Y: number,
    control2X: number,
    control2Y: number,
    x: number,
    y: number,
  ): this {
    this.#requireCurrent("cubicCurveTo");
    requireFinite("control1X", control1X);
    requireFinite("control1Y", control1Y);
    requireFinite("control2X", control2X);
    requireFinite("control2Y", control2Y);
    requireFinite("x", x);
    requireFinite("y", y);
    return this.#append({
      kind: "cubic",
      control1X,
      control1Y,
      control2X,
      control2Y,
      x,
      y,
    });
  }

  /**
   * Appends a circular arc centred on `(centerX, centerY)` (§51 "circular …
   * arc").
   *
   * ```ts
   * path.arc(0, 50, 25, 0, Math.PI); // §51's own example
   * ```
   *
   * Angles are radians (§7b) measured from the +X axis, and a positive sweep
   * turns counter-clockwise in the Y-up plane (§7a). `counterclockwise` selects
   * the other way round the circle.
   *
   * The sweep is measured **in the requested direction** and wrapped into one
   * turn, the Canvas rule: `arc(…, 0, 4π)` is a whole circle, `arc(…, 0, 2π)`
   * is a whole circle, and `arc(…, 0, 2π, true)` is *nothing at all* — going
   * clockwise from `0` to `2π` arrives immediately. A clockwise whole circle is
   * `arc(…, 0, −2π, true)`.
   *
   * If the path has a current point that is not the arc's first point, the arc
   * contributes an implicit straight segment to it. If the path has **no**
   * current point, an explicit `moveTo` the arc's first point is appended
   * first, so the command list stays well formed on its own terms.
   */
  arc(
    centerX: number,
    centerY: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise = false,
  ): this {
    return this.ellipse(
      centerX,
      centerY,
      radius,
      radius,
      0,
      startAngle,
      endAngle,
      counterclockwise,
    );
  }

  /**
   * Appends an elliptical arc (§51 "… and elliptical arc") — {@link Path.arc}
   * with two semi-axes and a rotation of the ellipse's local frame.
   *
   * ```ts
   * path.ellipse(0, 0, 40, 20, Math.PI / 4, 0, Math.PI);
   * ```
   */
  ellipse(
    centerX: number,
    centerY: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise = false,
  ): this {
    requireFinite("centerX", centerX);
    requireFinite("centerY", centerY);
    requirePositive("radiusX", radiusX);
    requirePositive("radiusY", radiusY);
    requireFinite("rotation", rotation);
    requireFinite("startAngle", startAngle);
    requireFinite("endAngle", endAngle);
    const deltaAngle = arcSweep(startAngle, endAngle, counterclockwise);
    const command: PathArcCommand = {
      kind: "arc",
      centerX,
      centerY,
      radiusX,
      radiusY,
      rotation,
      startAngle,
      deltaAngle,
    };
    if (!this.#hasCurrent) {
      const start = arcPoint(command, startAngle);
      this.#append({ kind: "move", x: start.x, y: start.y });
    }
    return this.#append(command);
  }

  /**
   * Closes the current subpath with an implicit straight segment back to its
   * first point (§51 "close path"), leaving the current point there.
   *
   * Refuses (§85) when no subpath is open — a `close` that closes nothing is a
   * mistake in the caller, and Canvas's silent no-op is exactly the kind of
   * swallowed error this repository does not do.
   */
  close(): this {
    if (!this.#openSubpath) {
      throw new RangeError(
        "Path.close: no subpath is open — call moveTo first (§85).",
      );
    }
    return this.#append({ kind: "close" });
  }

  /** A copy of this path, sharing its (readonly) command objects. */
  clone(): Path {
    return this.#derive(this.#commands.slice());
  }

  /**
   * Flattens every subpath into a polyline no further than `tolerance` world
   * units from the true curve (§51 "flatten"), one point array per subpath, in
   * command order.
   *
   * ```ts
   * const [ring] = new Path()
   *   .moveTo(0, 0).lineTo(2, 0).lineTo(2, 2).lineTo(0, 2).close()
   *   .flatten();
   * ring.length; // 4 — the closing edge is implicit, the first point is not repeated
   * ```
   *
   * ## What the arrays are
   *
   * Fresh arrays of fresh points on every call; the caller owns them. A
   * **closed** subpath comes back as a ring whose last point is not the first —
   * the shape {@link triangulatePolygon} documents, so the output feeds §52
   * directly. An **open** subpath comes back as its polyline; nothing is
   * appended to close it, because whether an open subpath is filled as if
   * closed is a *fill* question ({@link Path.fillRings} answers it) and not a
   * flattening one.
   *
   * Two consecutive points are never exactly equal: a duplicate would be a
   * zero-length edge, which §52's tessellator refuses and which no stroke can
   * find a direction for. Points that are merely *close* are left alone —
   * moving them is {@link Path.simplify}'s job and its caller's decision (§85).
   * One consequence is worth knowing: a hand-written `lineTo` aimed at the
   * coordinates of an arc's first point will usually miss it by an ulp, since
   * that point is `centre + r·(cos θ, sin θ)`, and the pair survives as a
   * hairline spike that §52 then refuses by name. Let the arc's *implicit*
   * connecting segment draw that edge instead — which is how a rounded
   * rectangle is written anyway, as a `moveTo` and four arcs.
   *
   * A subpath that received no segment (a lone `moveTo`) comes back as a single
   * point rather than being dropped: for a fill it is nothing, but for a round
   * cap it is a dot, and this method does not get to decide which one the
   * caller meant.
   *
   * ## Adaptive subdivision
   *
   * Béziers are split at their midpoint until a flatness test passes: the
   * distance of the control points from the chord, compared against `tolerance`
   * — for a cubic, `(d₁ + d₂)² ≤ tolerance² · |chord|²`, which bounds the true
   * deviation by `¾ · tolerance` since a cubic stays within `¾ max(d₁, d₂)` of
   * its chord. Straight stretches of a curve therefore cost two points and
   * tight corners cost many, which is what "adaptive" buys over a fixed segment
   * count (§52's "adaptive curve subdivision", delegated here by that module).
   * Arcs are sampled at a uniform angular step chosen so the sagitta of each
   * chord is within `tolerance`.
   *
   * @param tolerance Greatest allowed distance from the true curve, in world
   *   units. Must be finite and positive.
   */
  flatten(tolerance = DEFAULT_FLATTEN_TOLERANCE): Point2D[][] {
    requirePositive("tolerance", tolerance);
    return flattenSubpaths(this.#commands, tolerance).map(
      (subpath) => subpath.points,
    );
  }

  /**
   * {@link Path.flatten}, keeping the one bit a `Point2D[]` cannot carry:
   * whether each subpath closes back on its first point (§52 stroke
   * expansion).
   *
   * ```ts
   * const [outline] = new Path()
   *   .moveTo(0, 0).lineTo(2, 0).lineTo(2, 2).close()
   *   .polylines();
   * outline.closed;         // true — the closing edge is implicit
   * outline.points.length;  // 3 — the first point is not repeated
   * ```
   *
   * The arrays and points are the same fresh, caller-owned ones
   * {@link Path.flatten} hands back, under exactly the same rules; this is not
   * a different flattening, it is the same one reported with its `closed`
   * flag intact.
   *
   * It exists because a **stroke** is the one consumer for which the flag is
   * load-bearing: a closed ring is joined at every vertex and capped at none,
   * an open one is capped at both ends, and the difference is not recoverable
   * from the points (a polyline that happens to end where it began is not a
   * ring — `Path.flatten`'s own note about the ulp trap is the reason a
   * coordinate comparison cannot be made to answer it). `fillRings` needs the
   * opposite — an open subpath fills as if closed — which is why the fill path
   * does not take this route.
   *
   * @param tolerance Flattening tolerance, as {@link Path.flatten}.
   */
  polylines(tolerance = DEFAULT_FLATTEN_TOLERANCE): Polyline2D[] {
    requirePositive("tolerance", tolerance);
    return flattenSubpaths(this.#commands, tolerance).map((subpath) => ({
      points: subpath.points,
      closed: subpath.closed,
    }));
  }

  /**
   * Flattens this path and sorts the resulting rings into filled regions and
   * the holes cut out of them, according to {@link Path.fillRule} (§51 "Fill
   * rules") — the input {@link triangulatePolygon} takes.
   *
   * ```ts
   * const letterO = new Path()
   *   .moveTo(-2, -3).lineTo(2, -3).lineTo(2, 3).lineTo(-2, 3).close()
   *   .moveTo(-1, -2).lineTo(-1, 2).lineTo(1, 2).lineTo(1, -2).close();
   * const [region] = letterO.fillRings();
   * region.holes.length; // 1 — the counter, under either fill rule
   * ```
   *
   * ## How the grouping is decided
   *
   * For each ring, compare the fill state on either side of its boundary.
   * A transition into filled space starts an outline. A transition out cuts a
   * hole in the innermost containing outline. A ring with filled space on both
   * sides contributes no boundary, including nested rings of the same winding.
   *
   * That grouping is what makes an **island** — a filled ring inside a hole,
   * the middle of a letter "e" drawn as three rings — expressible: it comes
   * back as its own region rather than as a hole inside a hole, which is a
   * configuration §52's tessellator documents that it refuses.
   *
   * ## Crossing and touching contours
   *
   * Nesting is the easy case. When the path's edges **meet** — a bowtie, a
   * pentagram drawn as one self-crossing contour, two overlapping squares — the
   * fill state on either side of a ring's boundary is no longer one value, and
   * "is this ring a hole" stops being well posed. The painted set is measured by
   * y-banded trapezoids, then adjacent tiles that share an edge are dissolved
   * back into the maximal simple outlines and holes of that set — one region per
   * connected component, not one region per band.
   *
   * The two rules agree on a bowtie — its lobes wind `+1` and `−1` and neither
   * rule reads the sign, so both are painted, giving area `0.5` either way —
   * and disagree on a pentagram, whose centre pentagon winds twice: painted by
   * nonzero, cut out by even-odd. See `tests/path-bowtie.test.ts`.
   *
   * ## What is dropped, and why that is not a rewrite
   *
   * Rings of fewer than three points contribute nothing to any fill and are
   * left out of the result. A ring whose shoelace is exactly zero is dropped
   * **when nothing crosses** (it then encloses no area at all); when edges cross
   * the arrangement decides, because a bowtie's lobes cancel to a zero shoelace
   * while the region they fill is real. The path is untouched either way: this
   * method answers "what does filling this path produce", and a degenerate
   * ring's honest answer is "nothing". Open subpaths are filled as if closed,
   * the SVG and Canvas rule — so an open subpath that happened to end where it
   * began loses that final point, which under the closing rule is the implicit
   * edge drawn a second time.
   *
   * @param tolerance Flattening tolerance, as {@link Path.flatten}.
   */
  fillRings(tolerance = DEFAULT_FLATTEN_TOLERANCE): PathFillRings[] {
    requirePositive("tolerance", tolerance);
    return groupPathRings(
      flattenSubpaths(this.#commands, tolerance),
      this.fillRule,
    );
  }

  /**
   * §51 Boolean combination of this path with `other`. See {@link booleanOp}.
   */
  booleanOp(
    other: Path,
    op: BooleanOp,
    tolerance = DEFAULT_FLATTEN_TOLERANCE,
  ): Path {
    return booleanOp(this, other, op, tolerance);
  }

  /** §51 union of the filled regions. See {@link booleanOp}. */
  union(other: Path, tolerance = DEFAULT_FLATTEN_TOLERANCE): Path {
    return booleanOp(this, other, "union", tolerance);
  }

  /** §51 intersection of the filled regions. See {@link booleanOp}. */
  intersect(other: Path, tolerance = DEFAULT_FLATTEN_TOLERANCE): Path {
    return booleanOp(this, other, "intersect", tolerance);
  }

  /**
   * §51 subtraction: this path's fill minus `other`'s.
   * See {@link booleanOp}.
   */
  subtract(other: Path, tolerance = DEFAULT_FLATTEN_TOLERANCE): Path {
    return booleanOp(this, other, "subtract", tolerance);
  }

  /** §51 exclusive-or of the filled regions. See {@link booleanOp}. */
  xor(other: Path, tolerance = DEFAULT_FLATTEN_TOLERANCE): Path {
    return booleanOp(this, other, "xor", tolerance);
  }

  /**
   * Offsets every subpath by `distance` world units perpendicular to its
   * direction of travel (§51 "offset path"), returning a **new path** of
   * straight segments — a path, never a mesh; §52's tessellator is what turns
   * one into the other.
   *
   * ```ts
   * const grown = new Path()
   *   .moveTo(-0.5, -0.5).lineTo(0.5, -0.5).lineTo(0.5, 0.5).lineTo(-0.5, 0.5)
   *   .close()
   *   .offset(0.5, { lineJoin: "miter" });
   * grown.flatten(); // (−1, −1), (1, −1), (1, 1), (−1, 1) — a square of side 2
   * ```
   *
   * ## The signed distance
   *
   * The offset lies to the **right** of the direction of travel for a positive
   * `distance` and to the left for a negative one (§7a's Y-up plane): a
   * counter-clockwise ring — the winding every §50 shape produces — grows for
   * a positive distance and shrinks for a negative one, which is what "offset
   * a shape outward" means without a second rule. The receiver is untouched;
   * the result carries this path's {@link Path.fillRule}.
   *
   * ## What the result is made of
   *
   * Each subpath is taken on its flattening at `tolerance` — the same
   * polylines {@link Path.polylines} reports and §52's stroke expansion
   * consumes — so a curve offsets as the polygon its flattening already is,
   * and the result holds only `moveTo`, `lineTo` and `close` commands.
   * Subpaths are offset independently, in command order.
   *
   * A **closed** subpath stays closed: its offset ring is joined at every
   * vertex, on the side the offset occupies. Where the two offset segments
   * **separate** — a convex corner of a ring grown outward — the join is
   * §58's: a `miter` extends both offset edges to their intersection and
   * falls back to a `bevel` when the spike reaches `miterLimit` times the
   * offset distance (the stroke band's rule and the same ratio), a `bevel`
   * bridges the two offset points directly, and a `round` sweeps the arc of
   * radius `|distance|` about the original vertex with chords no further than
   * `tolerance` from it. Where the two offset segments **cross** — a reflex
   * corner grown outward, or any convex corner of a ring shrunk inward — the
   * contour takes the intersection of the two offset lines when that point
   * lies on both segments' extents. When it does not — a notch narrower than
   * the band, whose offset walls would meet far outside the true dilation —
   * the swallowed vertices are dropped and the gap is joined through the
   * offset-side intersection of the radius-`|distance|` disks at the two
   * surviving vertices (a vertex-centred round fan when `lineJoin` is
   * `round`). That construction is a function of the two vertices and the
   * signed distance; it does not prefer an axis.
   *
   * An **open** subpath offsets to the closed boundary of the region between
   * the subpath and its offset curve — the ribbon — because a lone offset
   * curve has no place where §58's caps can live. The boundary runs along the
   * offset curve, across the far cap, back along the subpath itself and
   * across the starting cap; this is the answer the standard offsetting
   * libraries give open paths (Clipper's `etOpen*` end types). The cap is
   * §58's: `butt` cuts straight across through the endpoint, `square`
   * extends the cut `|distance|` beyond it — half the width of the band the
   * two chains bound, which is the stroke square cap's extension — and
   * `round` sweeps the semicircle of radius `|distance|` about the endpoint.
   * A hairpin — a subpath doubling exactly back on itself — is its own open
   * end on the inside, and its join follows the same three rules about the
   * vertex.
   *
   * ## What contributes nothing, and what is not handled
   *
   * A subpath with fewer than two distinct points offsets to nothing, and so
   * does any result that collapses below three distinct points. Offsetting a
   * ring **inward past its inradius** inverts it: the per-corner arithmetic
   * still runs, and what comes back is the inverted ring that arithmetic
   * describes — not an error, and not a cleaned union. Detecting and
   * resolving those self-crossings is the planar-subdivision pass §52 still
   * wants (the same gap the Boolean operations document), and until it lands
   * an inverted offset is the caller's to notice.
   *
   * ## Determinism and cost
   *
   * Same-runtime tier (§33), like {@link Path.length}: every offset point
   * divides by a segment length, the miter-limit comparison takes one more
   * square root, and `round` joins and caps evaluate `Math.cos`/`Math.sin`
   * fans. `miter`, `bevel` and crossing corners are exact floating-point
   * results for axis-aligned and Pythagorean segments when the distance is
   * itself a binary fraction — which is what the offset tests assert vertex
   * for vertex. Emission is
   * command order, vertices in list order; there are no ties to break.
   *
   * @param distance Signed offset distance in world units; positive to the
   *   right of travel. Must be finite; zero is allowed and closes the
   *   flattened subpaths in place.
   * @param options Joins, caps, miter limit and tolerances — see
   *   {@link PathOffsetOptions}.
   */
  offset(distance: number, options: PathOffsetOptions = {}): Path {
    requireFinite("distance", distance);
    const tolerance = options.tolerance ?? DEFAULT_FLATTEN_TOLERANCE;
    requirePositive("tolerance", tolerance);
    const miterLimit = options.miterLimit ?? DEFAULT_MITER_LIMIT;
    if (!Number.isFinite(miterLimit) || miterLimit < 1) {
      throw new RangeError(
        `Path.offset miterLimit must be a finite number of at least 1; got ` +
          `${String(miterLimit)} (§85).`,
      );
    }
    const result = new Path({ fillRule: this.fillRule });
    offsetWork = 0;
    for (const polyline of this.polylines(tolerance)) {
      const ring = offsetPolyline(
        polyline,
        distance,
        options.lineJoin ?? "miter",
        options.lineCap ?? "butt",
        miterLimit,
        tolerance,
      );
      if (ring === undefined) {
        continue;
      }
      result.moveTo(ring[0].x, ring[0].y);
      for (let i = 1; i < ring.length; i += 1) {
        result.lineTo(ring[i].x, ring[i].y);
      }
      result.close();
    }
    return result;
  }

  /**
   * Splits every curve segment at its midpoint, `times` times, returning a new
   * path of the **same shape** (§51 "subdivide").
   *
   * ```ts
   * const finer = path.subdivide(); // every curve becomes two of the same kind
   * ```
   *
   * Not to be confused with {@link Path.flatten}, which throws the curves away.
   * This is the exact operation: a cubic becomes two cubics through de
   * Casteljau at `t = ½`, a quadratic two quadratics, an arc two arcs of half
   * the sweep; lines, moves and closes pass through untouched. It is what an
   * editor's "add a point" does, what a subdivision-based intersection search
   * needs, and — because halving a double is exact and `(a + b) × 0.5` rounds
   * once — it is cross-platform for every segment kind, arcs included (a curve
   * that *follows* an arc needs that arc's end point, which is the one
   * same-runtime number in the operation; see this module's header).
   *
   * @param times How many halvings, `0 … 16`. Each curve becomes `2^times`
   *   curves, so the ceiling is where a command list stops being the right
   *   representation.
   */
  subdivide(times = 1): Path {
    if (!Number.isInteger(times) || times < 0 || times > MAX_SUBDIVIDE_TIMES) {
      throw new RangeError(
        `Path.subdivide: times must be an integer in 0…${String(MAX_SUBDIVIDE_TIMES)}; ` +
          `got ${String(times)} — beyond that, flatten() is the operation you want (§85).`,
      );
    }
    let commands: PathCommand[] = this.#commands.slice();
    for (let pass = 0; pass < times; pass += 1) {
      const next: PathCommand[] = [];
      const cursor = newCursor();
      for (const command of commands) {
        splitCommand(command, cursor.x, cursor.y, next);
        advance(command, cursor);
      }
      commands = next;
    }
    return this.#derive(commands);
  }

  /**
   * Removes vertices that a straight run does not need (§51 "simplify"),
   * returning a new path in which no removed vertex lies further than
   * `tolerance` from the segment that replaced it.
   *
   * Two things are removed: a `lineTo` that lands within `tolerance` of the
   * current point (a zero-length segment), and a vertex between two `lineTo`s
   * that is within `tolerance` of the chord joining its neighbours. Every
   * vertex removed from a run is re-checked against the growing chord, so the
   * guarantee holds for the run and not just for one step.
   *
   * **Curves are never touched.** Refitting a Bézier to a tolerance is curve
   * fitting, a different algorithm with a different failure mode, and a
   * `simplify` that quietly replaced a designer's cubic with a different cubic
   * would be the silent rewrite §85 forbids. Vertex removal on the polyline
   * runs is what ships; curve refitting, and the globally optimal
   * Douglas–Peucker pass that removes fewer vertices than this greedy one
   * misses, are the staged upgrades.
   *
   * Cross-platform (§33): squared distances and a cross product, no square
   * roots.
   *
   * @param tolerance Greatest distance a removed vertex may be from its
   *   replacement segment. Must be finite and positive.
   */
  simplify(tolerance = DEFAULT_FLATTEN_TOLERANCE): Path {
    requirePositive("tolerance", tolerance);
    const toleranceSquared = tolerance * tolerance;
    const next: PathCommand[] = [];
    const cursor = newCursor();
    // The run being merged: the point the pending line started from, the line
    // itself, and every vertex dropped from the run so far.
    let anchorX = 0;
    let anchorY = 0;
    let pending: PathLineCommand | undefined;
    let dropped: Point2D[] = [];

    const flush = (): void => {
      if (pending !== undefined) {
        next.push(pending);
        pending = undefined;
        dropped = [];
      }
    };

    for (const command of this.#commands) {
      if (command.kind !== "line") {
        flush();
        next.push(command);
        advance(command, cursor);
        continue;
      }
      if (pending === undefined) {
        if (
          squaredDistance(cursor.x, cursor.y, command.x, command.y) <=
          toleranceSquared
        ) {
          // A segment shorter than the tolerance: nothing to draw, and the
          // endpoint it would have moved to is within tolerance of where the
          // path already is.
          continue;
        }
        anchorX = cursor.x;
        anchorY = cursor.y;
        pending = command;
        advance(command, cursor);
        continue;
      }
      const candidate = [...dropped, { x: pending.x, y: pending.y }];
      const mergeable = candidate.every((point) =>
        withinChord(
          anchorX,
          anchorY,
          point.x,
          point.y,
          command.x,
          command.y,
          toleranceSquared,
        ),
      );
      if (mergeable) {
        dropped = candidate;
      } else {
        flush();
        anchorX = cursor.x;
        anchorY = cursor.y;
      }
      pending = command;
      advance(command, cursor);
    }
    flush();
    return this.#derive(next);
  }

  /**
   * Reverses the direction the path is traversed in (§51 "reverse"), returning
   * a new path: subpaths come back in reverse order, each walked from its last
   * point to its first.
   *
   * The visible consequence is winding: every ring's signed area flips sign,
   * which under the `nonzero` fill rule is how a subpath is turned from a solid
   * into a hole. Closed subpaths stay closed; the implicit closing segment is
   * traversed in its new direction like any other.
   *
   * Exact for every segment kind (a cubic's two control points swap, an arc's
   * sweep negates), so cross-platform (§33).
   */
  reverse(): Path {
    const next: PathCommand[] = [];
    for (const subpath of splitSubpaths(this.#commands).reverse()) {
      const entry: Point2D[] = [];
      const cursor = newCursor();
      cursor.x = subpath.startX;
      cursor.y = subpath.startY;
      for (const segment of subpath.segments) {
        entry.push({ x: cursor.x, y: cursor.y });
        advance(segment, cursor);
      }
      next.push({ kind: "move", x: cursor.x, y: cursor.y });
      for (let i = subpath.segments.length - 1; i >= 0; i -= 1) {
        const from = entry[i];
        pushReversed(subpath.segments[i], from, next);
      }
      if (subpath.closed) {
        next.push({ kind: "close" });
      }
    }
    return this.#derive(next);
  }

  /**
   * Applies a 2D affine transform to every command (§51 "transform"),
   * returning a new path.
   *
   * `matrix` is read as `@fourjs/math`'s column-major 3×3 with the translation in
   * its third column: a point maps to `(e0·x + e3·y + e6, e1·x + e4·y + e7)`.
   *
   * ## Points are exact; arcs are the interesting case
   *
   * Move, line and Bézier commands are matrix-vector products — `+`, `-`, `*`
   * only, so cross-platform (§33) and exact for any affine matrix.
   *
   * An **arc** is stored as a centre, two radii, a rotation and a sweep, and a
   * general affine map takes that ellipse to a *different* ellipse whose axes
   * and rotation require an eigen decomposition to recover. This method
   * therefore handles the case that is both common and exactly expressible — a
   * **similarity**: uniform scale, rotation, translation, optionally with a
   * reflection, which maps radii by the scale, adds (or mirrors) the rotation,
   * and leaves the sweep alone (negating it under a reflection). Recovering
   * that scale and angle costs one `Math.sqrt` and one `Math.atan2`, so
   * transforming a path **containing an arc** is same-runtime tier while
   * transforming one without is cross-platform.
   *
   * A non-similarity matrix applied to a path containing an arc is **refused**
   * (§85), naming the operation that would fix it. Silently squashing the
   * circle into another circle, or converting it to Béziers behind the
   * caller's back, are both worse answers than saying so.
   *
   * A projective matrix — a third row that is not `(0, 0, 1)` — is refused for
   * any path: a path model has no perspective divide.
   */
  transform(matrix: Matrix3): Path {
    const e = matrix.elements;
    const a = e[0];
    const b = e[1];
    const c = e[3];
    const d = e[4];
    const tx = e[6];
    const ty = e[7];
    if (e[2] !== 0 || e[5] !== 0 || e[8] !== 1) {
      throw new RangeError(
        "Path.transform: the matrix is projective (its third row is not " +
          "(0, 0, 1)); a path model has no perspective divide (§85).",
      );
    }
    const mapX = (x: number, y: number): number => a * x + c * y + tx;
    const mapY = (x: number, y: number): number => b * x + d * y + ty;

    const next: PathCommand[] = [];
    for (const command of this.#commands) {
      switch (command.kind) {
        case "move":
        case "line":
          next.push({
            kind: command.kind,
            x: mapX(command.x, command.y),
            y: mapY(command.x, command.y),
          });
          break;
        case "quadratic":
          next.push({
            kind: "quadratic",
            controlX: mapX(command.controlX, command.controlY),
            controlY: mapY(command.controlX, command.controlY),
            x: mapX(command.x, command.y),
            y: mapY(command.x, command.y),
          });
          break;
        case "cubic":
          next.push({
            kind: "cubic",
            control1X: mapX(command.control1X, command.control1Y),
            control1Y: mapY(command.control1X, command.control1Y),
            control2X: mapX(command.control2X, command.control2Y),
            control2Y: mapY(command.control2X, command.control2Y),
            x: mapX(command.x, command.y),
            y: mapY(command.x, command.y),
          });
          break;
        case "arc": {
          const arc = transformArc(command, a, b, c, d, tx, ty);
          const endpoints = arcEndpoints.get(command);
          if (endpoints) {
            const map = (p: Point2D) => ({
              x: mapX(p.x, p.y),
              y: mapY(p.x, p.y),
            });
            arcEndpoints.set(arc, {
              start: map(endpoints.start),
              end: map(endpoints.end),
            });
          }
          next.push(arc);
          break;
        }
        case "close":
          next.push(command);
          break;
      }
    }
    return this.#derive(next);
  }

  /**
   * Total length of the path in world units (§51 "compute length"), measured on
   * the flattening at `tolerance` — closing segments of closed subpaths
   * included, the gaps between subpaths excluded.
   *
   * A flattened measurement, and therefore an **under**-estimate of a curve's
   * true length (a chord is shorter than its arc) bounded by the same tolerance
   * that bounds the flattening. Same-runtime tier (§33): one `Math.sqrt` per
   * edge.
   */
  length(tolerance = DEFAULT_FLATTEN_TOLERANCE): number {
    return this.#sample(tolerance).total;
  }

  /**
   * The point at normalized arc-length position `t` along the path (§51
   * "evaluate point").
   *
   * `t = 0` is the first point of the first subpath and `t = 1` the last point
   * of the last, with the parameter advancing in proportion to *length*, which
   * is what makes it the right parameter to lay text or ticks along. Where one
   * subpath ends and the next begins the position jumps: the gap between them
   * has no length and is not part of the path.
   *
   * Refuses (§85) a `t` outside `[0, 1]` and a path of zero length — neither
   * has a defensible answer, and clamping would hide a caller's bug.
   */
  pointAt(t: number, tolerance = DEFAULT_FLATTEN_TOLERANCE): Point2D {
    const { edge, local } = this.#locate(t, tolerance);
    return {
      x: edge.ax + (edge.bx - edge.ax) * local,
      y: edge.ay + (edge.by - edge.ay) * local,
    };
  }

  /**
   * The unit tangent at normalized arc-length position `t` (§51 "evaluate …
   * tangent"), pointing in the direction of travel.
   *
   * On the flattening, so it is the direction of the polyline edge containing
   * `t` and is piecewise constant: at a vertex shared by two edges the edge
   * *starting* there wins, which is a rule rather than a coin toss (§33).
   * Same-runtime tier: one `Math.sqrt`.
   */
  tangentAt(t: number, tolerance = DEFAULT_FLATTEN_TOLERANCE): Point2D {
    const { edge } = this.#locate(t, tolerance);
    return {
      x: (edge.bx - edge.ax) / edge.length,
      y: (edge.by - edge.ay) / edge.length,
    };
  }

  /**
   * The unit normal at normalized arc-length position `t` (§51 "evaluate …
   * normal") — the tangent turned a quarter turn **counter-clockwise**, so it
   * points to the left of the direction of travel in the Y-up plane (§7a).
   *
   * For a counter-clockwise ring that is the inward normal; reverse the path
   * (or negate the result) for the other side. Stating the convention is the
   * point: a stroke offsets along it, and a sign flip is a stroke drawn on the
   * wrong side.
   */
  normalAt(t: number, tolerance = DEFAULT_FLATTEN_TOLERANCE): Point2D {
    const tangent = this.tangentAt(t, tolerance);
    return { x: -tangent.y, y: tangent.x };
  }

  /**
   * The closest point on the path to `point` (§51 "closest-point query"),
   * with its distance and its normalized arc-length position.
   *
   * Measured on the flattening: every edge is tested, the point is projected
   * onto it and clamped to its ends, and the winner is chosen by **squared**
   * distance — exact arithmetic, ties broken by the earlier edge, so the answer
   * is cross-platform even though the reported distance takes a square root.
   *
   * Linear in the number of edges. A path sampled by many queries wants a
   * spatial index; that is a caching layer over this method, not a different
   * answer.
   */
  closestPoint(
    point: Point2D,
    tolerance = DEFAULT_FLATTEN_TOLERANCE,
  ): PathClosestPoint {
    requireFinite("point.x", point.x);
    requireFinite("point.y", point.y);
    const sample = this.#sample(tolerance);
    if (sample.total === 0) {
      throw new RangeError(
        "Path.closestPoint: the path has zero length, so it has no closest " +
          "point (§85).",
      );
    }
    let bestSquared = Number.POSITIVE_INFINITY;
    let bestX = 0;
    let bestY = 0;
    let bestDistanceAlong = 0;
    for (const edge of sample.edges) {
      const dx = edge.bx - edge.ax;
      const dy = edge.by - edge.ay;
      const raw =
        ((point.x - edge.ax) * dx + (point.y - edge.ay) * dy) /
        (dx * dx + dy * dy);
      const u = raw < 0 ? 0 : raw > 1 ? 1 : raw;
      const x = edge.ax + dx * u;
      const y = edge.ay + dy * u;
      const squared = squaredDistance(point.x, point.y, x, y);
      if (squared < bestSquared) {
        bestSquared = squared;
        bestX = x;
        bestY = y;
        bestDistanceAlong = edge.start + edge.length * u;
      }
    }
    return {
      point: { x: bestX, y: bestY },
      distance: Math.sqrt(bestSquared),
      t: bestDistanceAlong / sample.total,
    };
  }

  /** Appends one command, invalidating the measuring cache. */
  #append(command: PathCommand): this {
    this.#commands.push(command);
    this.#hasCurrent = true;
    this.#openSubpath = command.kind !== "close";
    this.#sampleCache = undefined;
    return this;
  }

  /** Refuses a segment appended before any `moveTo` (§85). */
  #requireCurrent(method: string): void {
    if (!this.#hasCurrent) {
      throw new RangeError(
        `Path.${method}: the path has no current point — call moveTo first (§85).`,
      );
    }
  }

  /**
   * Builds a new path from a finished command list, carrying the fill rule.
   *
   * The builder state is restored from the list's **last** command alone: a
   * current point exists once anything has been appended, and a subpath is open
   * unless the last command closed one. That is the whole invariant, which is
   * why no walk is needed.
   */
  #derive(commands: PathCommand[]): Path {
    const path = new Path({ fillRule: this.fillRule });
    path.#commands = commands;
    const last = commands[commands.length - 1];
    path.#hasCurrent = last !== undefined;
    path.#openSubpath = last !== undefined && last.kind !== "close";
    return path;
  }

  /** The flattening behind the measuring operations, cached per tolerance. */
  #sample(tolerance: number): SampledPath {
    requirePositive("tolerance", tolerance);
    const cache = this.#sampleCache;
    if (cache !== undefined && cache.tolerance === tolerance) {
      return cache.sample;
    }
    const sample = samplePath(this.#commands, tolerance);
    this.#sampleCache = { tolerance, sample };
    return sample;
  }

  /** Finds the edge containing normalized position `t`, and where on it. */
  #locate(
    t: number,
    tolerance: number,
  ): { readonly edge: PathEdge; readonly local: number } {
    requireFinite("t", t);
    if (t < 0 || t > 1) {
      throw new RangeError(
        `Path: t must lie in [0, 1]; got ${String(t)} (§85).`,
      );
    }
    const sample = this.#sample(tolerance);
    if (sample.total === 0) {
      throw new RangeError(
        "Path: the path has zero length, so it has no point at t (§85).",
      );
    }
    const target = t * sample.total;
    const edges = sample.edges;
    // Binary search for the last edge starting at or before `target`.
    let low = 0;
    let high = edges.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (edges[middle].start <= target) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const edge = edges[low];
    return { edge, local: (target - edge.start) / edge.length };
  }
}

/**
 * §51 Boolean combination of two paths: `union`, `intersect`, `subtract`,
 * `xor`.
 *
 * Each path is flattened to closed contours (open subpaths fill as if closed,
 * the SVG/Canvas rule) and the clip runs on those polygons. Intersection uses
 * Sutherland–Hodgman when `b` flattens to a single convex ring; every other
 * case classifies split edge fragments by the other operand's fill rule and
 * stitches the survivors. Vertex order is deterministic (each contour starts
 * at its lexicographically smallest vertex; contours are sorted by that
 * vertex).
 *
 * This is **not** a curve-arrangement Boolean. Concave operands and holes are
 * best-effort — see the header of `path-boolean.ts` for what is exact and
 * what can drop a sliver. The result is a new path of straight segments;
 * `a` and `b` are untouched. The result carries `a`'s {@link Path.fillRule}.
 *
 * @param a Subject path.
 * @param b Clip path.
 * @param op One of `"union" | "intersect" | "subtract" | "xor"`.
 * @param tolerance Flattening tolerance, as {@link Path.flatten}.
 */
export function booleanOp(
  a: Path,
  b: Path,
  op: BooleanOp,
  tolerance = DEFAULT_FLATTEN_TOLERANCE,
): Path {
  requirePositive("tolerance", tolerance);
  const rings = booleanPolygons(
    closedFillRings(a, tolerance),
    closedFillRings(b, tolerance),
    op,
    a.fillRule,
    b.fillRule,
  );
  const path = new Path({ fillRule: a.fillRule });
  for (const ring of rings) {
    if (ring.length < 3) {
      continue;
    }
    path.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i += 1) {
      path.lineTo(ring[i].x, ring[i].y);
    }
    path.close();
  }
  return path;
}

/**
 * Flattened closed rings of a path, open subpaths treated as closed.
 * Degenerate rings are left in; {@link booleanPolygons} drops them.
 */
function closedFillRings(path: Path, tolerance: number): Point2D[][] {
  const rings: Point2D[][] = [];
  for (const points of path.flatten(tolerance)) {
    const ring = points.slice();
    if (
      ring.length > 1 &&
      ring[0].x === ring[ring.length - 1].x &&
      ring[0].y === ring[ring.length - 1].y
    ) {
      ring.pop();
    }
    if (ring.length >= 3) {
      rings.push(ring);
    }
  }
  return rings;
}

// ---------------------------------------------------------------------------
// Offsetting (§51 "offset path"; §58's joins and caps)
// ---------------------------------------------------------------------------

/**
 * Hard ceiling on the chords of one round join or cap — a **termination
 * guarantee, not a quality target**, in {@link MAX_SUBDIVISION_DEPTH}'s sense.
 *
 * `offsetArcStep` can only return zero when `tolerance / radius` underflows,
 * which asks for a chord finer than the coordinates can express; without a cap
 * the step count would be `Infinity` and the fan would never end.
 */
const MAX_OFFSET_FAN_STEPS = 4096;

/**
 * The most work one {@link Path.offset} call may do before it is refused
 * (§85). A miter join measures its tip against every segment of its subpath,
 * so a subpath of about 11,000 points with a join at each stays below it.
 */
const MAXIMUM_OFFSET_WORK = 2 ** 29;

/** What one segment distance costs. */
const OFFSET_DISTANCE_WORK = 4;

/**
 * What one point of a round join or cap costs: the limit then also holds an
 * offset to {@link MAXIMUM_FLATTENED_POINTS} such points.
 */
const OFFSET_FAN_POINT_WORK = MAXIMUM_OFFSET_WORK / MAXIMUM_FLATTENED_POINTS;

let offsetWork = 0;

function spendOffsetWork(amount: number): void {
  offsetWork += amount;
  if (offsetWork > MAXIMUM_OFFSET_WORK) {
    throw new GeometryWorkLimitError(
      "The path has too many points or round joins to offset within the work limit; " +
        "pass a larger tolerance (§85).",
    );
  }
}

/**
 * Largest angular step whose chord's sagitta stays within `tolerance` on a
 * circle of `radius` — the bound §52's round joins and caps use, restated here
 * because the offset builds its fans beside the flattening rather than inside
 * the tessellation module.
 */
function offsetArcStep(radius: number, tolerance: number): number {
  const ratio = 1 - tolerance / radius;
  return ratio <= -1 ? TAU / 3 : Math.min(TAU / 3, 2 * Math.acos(ratio));
}

/**
 * The intermediate points of the arc about `center` that starts at `start` and
 * sweeps `sweep` radians — `start` and the sweep's landing point are the
 * caller's, pushed exactly where the contour needs them; only the chords
 * between are sampled here.
 *
 * One `Math.cos`/`Math.sin` pair per fan and an incremental rotation, the
 * same shape §52's round joins use (same-runtime tier, §33).
 */
function offsetArcFan(
  center: Point2D,
  start: Point2D,
  sweep: number,
  tolerance: number,
): Point2D[] {
  const dx = start.x - center.x;
  const dy = start.y - center.y;
  const radius = Math.sqrt(dx * dx + dy * dy);
  if (radius === 0 || sweep === 0) {
    return [];
  }
  const steps = Math.min(
    MAX_OFFSET_FAN_STEPS,
    Math.max(1, Math.ceil(Math.abs(sweep) / offsetArcStep(radius, tolerance))),
  );
  spendOffsetWork(steps * OFFSET_FAN_POINT_WORK);
  const cosStep = Math.cos(sweep / steps);
  const sinStep = Math.sin(sweep / steps);
  const points: Point2D[] = [];
  let x = dx;
  let y = dy;
  for (let i = 1; i < steps; i += 1) {
    const nextX = x * cosStep - y * sinStep;
    const nextY = x * sinStep + y * cosStep;
    x = nextX;
    y = nextY;
    points.push({ x: center.x + x, y: center.y + y });
  }
  return points;
}

/** The unit direction from `a` to `b` — distinct points, per the callers. */
function unitDirection(a: Point2D, b: Point2D): Point2D {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  return { x: dx / length, y: dy / length };
}

/** Shortest distance from `p` to the segment `a`–`b`. */
function distanceToSegment(a: Point2D, b: Point2D, p: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared),
        );
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Shortest distance from `p` to a polyline's edges. */
function distanceToPolyline(
  points: readonly Point2D[],
  closed: boolean,
  p: Point2D,
): number {
  const count = points.length;
  const segments = closed ? count : count - 1;
  spendOffsetWork(segments * OFFSET_DISTANCE_WORK);
  let best = Number.POSITIVE_INFINITY;
  for (let s = 0; s < segments; s += 1) {
    best = Math.min(
      best,
      distanceToSegment(points[s], points[(s + 1) % count], p),
    );
  }
  return best;
}

/** Whether offset segments cross at `v` without a join point on both extents. */
function offsetVertexNeedsCrossingFallback(
  points: readonly Point2D[],
  closed: boolean,
  v: number,
  distance: number,
  dirX: readonly number[],
  dirY: readonly number[],
  normX: readonly number[],
  normY: readonly number[],
  segLen: readonly number[],
  segments: number,
): boolean {
  if (!closed) {
    return false;
  }
  const incoming = (v - 1 + segments) % segments;
  const outgoing = v % segments;
  const vertex = points[v];
  const a = {
    x: vertex.x + normX[incoming] * distance,
    y: vertex.y + normY[incoming] * distance,
  };
  const b = {
    x: vertex.x + normX[outgoing] * distance,
    y: vertex.y + normY[outgoing] * distance,
  };
  if (a.x === b.x && a.y === b.y) {
    return false;
  }
  const turn =
    dirX[incoming] * dirY[outgoing] - dirY[incoming] * dirX[outgoing];
  const cosine =
    dirX[incoming] * dirX[outgoing] + dirY[incoming] * dirY[outgoing];
  const separated =
    turn === 0 ? cosine < 0 : Math.sign(turn) === Math.sign(distance);
  if (separated) {
    return false;
  }
  const dirA = { x: dirX[incoming], y: dirY[incoming] };
  const dirB = { x: dirX[outgoing], y: dirY[outgoing] };
  const cross = dirA.x * dirB.y - dirA.y * dirB.x;
  if (cross === 0) {
    return true;
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const alongA = (dx * dirB.y - dy * dirB.x) / cross;
  const alongB = (dx * dirA.y - dy * dirA.x) / cross;
  const lenIn = segLen[incoming];
  const lenOut = segLen[outgoing];
  const eps = 1e-6 * Math.max(1, lenIn, lenOut);
  return !(
    alongA >= -lenIn - eps &&
    alongA <= eps &&
    alongB >= -eps &&
    alongB <= lenOut + eps
  );
}

function clampOffsetJoinPoint(
  vertex: Point2D,
  candidate: Point2D,
  source: readonly Point2D[],
  closed: boolean,
  reach: number,
): Point2D {
  const limit = Math.abs(reach);
  const tolerance = Math.max(1e-12, limit * 1e-12);
  if (distanceToPolyline(source, closed, candidate) <= limit + tolerance) {
    return candidate;
  }
  let low = 0;
  let high = 1;
  for (let step = 0; step < 56; step += 1) {
    const mid = (low + high) * 0.5;
    const point = {
      x: vertex.x + (candidate.x - vertex.x) * mid,
      y: vertex.y + (candidate.y - vertex.y) * mid,
    };
    if (distanceToPolyline(source, closed, point) <= limit + tolerance) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return {
    x: vertex.x + (candidate.x - vertex.x) * low,
    y: vertex.y + (candidate.y - vertex.y) * low,
  };
}

/**
 * The two intersections of equal-radius circles at `a` and `b`, or nothing
 * when the disks are disjoint or coincident. Axis-free: the perpendicular
 * offset from the midpoint is built from `(b − a)`, never from a coordinate
 * axis.
 */
function equalCircleIntersections(
  a: Point2D,
  b: Point2D,
  radius: number,
): Point2D[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || radius <= 0) {
    return [];
  }
  const reach = 2 * radius;
  if (dist > reach + 1e-9) {
    return [];
  }
  const midX = (a.x + b.x) * 0.5;
  const midY = (a.y + b.y) * 0.5;
  const half = dist * 0.5;
  const heightSq = radius * radius - half * half;
  if (heightSq <= 1e-18) {
    return [{ x: midX, y: midY }];
  }
  const height = Math.sqrt(Math.max(0, heightSq));
  const ux = dx / dist;
  const uy = dy / dist;
  return [
    { x: midX + uy * height, y: midY - ux * height },
    { x: midX - uy * height, y: midY + ux * height },
  ];
}

/**
 * The intersection of the radius-`|distance|` disks at `left` and `right`
 * that lies to the offset side of the chord `left → right` — right of travel
 * for a positive distance, left for a negative one. That point is the
 * Minkowski vertex of a swallowed run: it does not depend on which way the
 * notch points.
 */
function swallowGapPoint(
  left: Point2D,
  right: Point2D,
  distance: number,
): Point2D | undefined {
  const radius = Math.abs(distance);
  const hits = equalCircleIntersections(left, right, radius);
  if (hits.length === 0) {
    return undefined;
  }
  const dirX = right.x - left.x;
  const dirY = right.y - left.y;
  const rightX = dirY;
  const rightY = -dirX;
  const sign = distance >= 0 ? 1 : -1;
  let best = hits[0];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const hit of hits) {
    const score =
      sign * ((hit.x - left.x) * rightX + (hit.y - left.y) * rightY);
    if (score > bestScore) {
      bestScore = score;
      best = hit;
    }
  }
  return best;
}

/**
 * The offset contour of one cleaned polyline: a ring for a closed subpath,
 * an open chain from the first segment's offset start to the last segment's
 * offset end otherwise — the ribbon's two chains and a closed subpath's whole
 * boundary are both this walk.
 *
 * Per vertex, the two offset points are `a` (where the incoming segment's
 * offset line reaches the vertex) and `b` (where the outgoing one leaves it).
 * When they coincide the contour passes through the one point; when the
 * offset **separates** them the gap is filled by the join; when they
 * **cross** the contour takes the two offset lines' intersection only when
 * that intersection lies on both segments' finite extents (backward along the
 * incoming offset from `a` and forward along the outgoing from `b`); otherwise
 * the swallowed edge is joined like a separated corner (§58's `miter` /
 * `bevel` / `round`). Separation is the sign of the turn agreeing with the
 * sign of the distance — a hairpin (`turn === 0`, directions doubled back)
 * separates on whichever side the offset is on — and a straight-through vertex
 * never separates because its two offset points are the same point.
 */
function offsetChain(
  points: readonly Point2D[],
  closed: boolean,
  distance: number,
  lineJoin: PathOffsetLineJoin,
  miterLimit: number,
  tolerance: number,
): Point2D[] {
  const count = points.length;
  const segments = closed ? count : count - 1;
  const dirX: number[] = [];
  const dirY: number[] = [];
  const normX: number[] = [];
  const normY: number[] = [];
  const segLen: number[] = [];
  for (let s = 0; s < segments; s += 1) {
    const from = points[s];
    const to = points[(s + 1) % count];
    const direction = unitDirection(from, to);
    dirX.push(direction.x);
    dirY.push(direction.y);
    segLen.push(Math.hypot(to.x - from.x, to.y - from.y));
    // The right normal — the side a positive offset occupies (§7a).
    normX.push(direction.y);
    normY.push(-direction.x);
  }

  const crossingFallbackVertex: boolean[] = [];
  for (let v = 0; v < count; v += 1) {
    crossingFallbackVertex.push(
      offsetVertexNeedsCrossingFallback(
        points,
        closed,
        v,
        distance,
        dirX,
        dirY,
        normX,
        normY,
        segLen,
        segments,
      ),
    );
  }
  /**
   * Vertices whose offset walls do not meet on both finite extents *and*
   * whose neighbouring disks of radius `|distance|` do meet: the notch (or
   * spike) is swallowed, and the contour jumps from the vertex before the
   * run to the vertex after it through those disks' offset-side intersection.
   * Runs whose disks do not meet keep the vertex and honour `lineJoin`
   * about it. Nothing here reads a coordinate axis.
   */
  const swallowSkip: boolean[] = new Array<boolean>(count).fill(false);
  if (closed) {
    const radius = Math.abs(distance);
    for (let start = 0; start < count; start += 1) {
      if (!crossingFallbackVertex[start]) {
        continue;
      }
      const pred = (start - 1 + count) % count;
      if (crossingFallbackVertex[pred]) {
        continue;
      }
      let end = start;
      for (let step = 0; step < count - 1; step += 1) {
        const next = (end + 1) % count;
        if (!crossingFallbackVertex[next]) {
          break;
        }
        end = next;
      }
      const left = pred;
      const right = (end + 1) % count;
      const incoming = (start - 1 + segments) % segments;
      const outgoing = start % segments;
      const sumX = normX[incoming] + normX[outgoing];
      const sumY = normY[incoming] + normY[outgoing];
      const denominator =
        1 +
        (normX[incoming] * normX[outgoing] + normY[incoming] * normY[outgoing]);
      const far =
        Math.abs(denominator) > 1e-18 &&
        distanceToPolyline(points, closed, {
          x: points[start].x + (sumX * distance) / denominator,
          y: points[start].y + (sumY * distance) / denominator,
        }) >
          radius + 1e-6;
      const span = Math.hypot(
        points[right].x - points[left].x,
        points[right].y - points[left].y,
      );
      if (far && span <= 2 * radius + 1e-9 && left !== right) {
        let v = start;
        for (;;) {
          swallowSkip[v] = true;
          if (v === end) {
            break;
          }
          v = (v + 1) % count;
        }
      }
    }
  }

  const out: Point2D[] = [];
  const push = (point: Point2D): void => {
    const last = out[out.length - 1];
    if (last === undefined || last.x !== point.x || last.y !== point.y) {
      out.push(point);
    }
  };
  /** Where `segment`'s offset line puts the point that was at `vertex`. */
  const offsetPoint = (vertex: Point2D, segment: number): Point2D => ({
    x: vertex.x + normX[segment] * distance,
    y: vertex.y + normY[segment] * distance,
  });
  /**
   * Where the two offset lines meet: the miter tip of a corner the offset
   * separates, the trim point of a corner it crosses. `vertex + (n₀ + n₁) ·
   * distance / (1 + n₀·n₁)` — the bisector form, exact for axis-aligned and
   * Pythagorean input; the hairpin's `1 + n₀·n₁` is zero and its caller
   * never reaches here.
   */
  const intersection = (
    vertex: Point2D,
    incoming: number,
    outgoing: number,
  ): Point2D => {
    const sumX = normX[incoming] + normX[outgoing];
    const sumY = normY[incoming] + normY[outgoing];
    const denominator =
      1 +
      (normX[incoming] * normX[outgoing] + normY[incoming] * normY[outgoing]);
    const scale = distance / denominator;
    return {
      x: vertex.x + sumX * scale,
      y: vertex.y + sumY * scale,
    };
  };

  const joinSweep = (
    vertex: Point2D,
    from: Point2D,
    to: Point2D,
    turn: number,
  ): number =>
    turn === 0
      ? distance > 0
        ? Math.PI
        : -Math.PI
      : Math.atan2(
          (from.x - vertex.x) * (to.y - vertex.y) -
            (from.y - vertex.y) * (to.x - vertex.x),
          (from.x - vertex.x) * (to.x - vertex.x) +
            (from.y - vertex.y) * (to.y - vertex.y),
        );

  const emitLineJoin = (
    vertex: Point2D,
    incoming: number,
    outgoing: number,
    a: Point2D,
    b: Point2D,
    turn: number,
  ): void => {
    if (lineJoin === "round") {
      push(a);
      for (const point of offsetArcFan(
        vertex,
        a,
        joinSweep(vertex, a, b, turn),
        tolerance,
      )) {
        push(point);
      }
      push(b);
      return;
    }
    if (lineJoin === "miter") {
      const sumX = normX[incoming] + normX[outgoing];
      const sumY = normY[incoming] + normY[outgoing];
      const length = Math.sqrt(sumX * sumX + sumY * sumY);
      if (
        length > 0 &&
        1 / ((sumX * normX[incoming] + sumY * normY[incoming]) / length) <=
          miterLimit
      ) {
        const tip = clampOffsetJoinPoint(
          vertex,
          intersection(vertex, incoming, outgoing),
          points,
          closed,
          miterLimit * Math.abs(distance),
        );
        push(tip);
        return;
      }
    }
    push(a);
    push(b);
  };

  const emitGap = (left: number, right: number): void => {
    const incoming = (left - 1 + segments) % segments;
    const outgoing = right % segments;
    const start = offsetPoint(points[left], incoming);
    const end = offsetPoint(points[right], outgoing);
    const gap = swallowGapPoint(points[left], points[right], distance);
    if (gap === undefined) {
      push(start);
      push(end);
      return;
    }
    if (lineJoin === "round") {
      push(start);
      for (const point of offsetArcFan(
        points[left],
        start,
        joinSweep(points[left], start, gap, 1),
        tolerance,
      )) {
        push(point);
      }
      push(gap);
      for (const point of offsetArcFan(
        points[right],
        gap,
        joinSweep(points[right], gap, end, 1),
        tolerance,
      )) {
        push(point);
      }
      push(end);
      return;
    }
    push(start);
    push(gap);
    push(end);
  };

  if (!closed) {
    push(offsetPoint(points[0], 0));
  }
  const first = closed ? 0 : 1;
  const last = closed ? count - 1 : count - 2;
  for (let v = first; v <= last; v += 1) {
    if (closed && swallowSkip[v]) {
      continue;
    }
    const pred = (v - 1 + count) % count;
    const succ = (v + 1) % count;
    if (closed && swallowSkip[pred]) {
      continue;
    }
    if (closed && swallowSkip[succ]) {
      let right = succ;
      while (swallowSkip[right]) {
        right = (right + 1) % count;
      }
      emitGap(v, right);
      continue;
    }
    const incoming = (v - 1 + segments) % segments;
    const outgoing = v % segments;
    const vertex = points[v];
    const a = offsetPoint(vertex, incoming);
    const b = offsetPoint(vertex, outgoing);
    if (a.x === b.x && a.y === b.y) {
      push(a);
      continue;
    }
    const turn =
      dirX[incoming] * dirY[outgoing] - dirY[incoming] * dirX[outgoing];
    const cosine =
      dirX[incoming] * dirX[outgoing] + dirY[incoming] * dirY[outgoing];
    const separated =
      turn === 0 ? cosine < 0 : Math.sign(turn) === Math.sign(distance);
    if (!separated) {
      const dirA = { x: dirX[incoming], y: dirY[incoming] };
      const dirB = { x: dirX[outgoing], y: dirY[outgoing] };
      const cross = dirA.x * dirB.y - dirA.y * dirB.x;
      if (Math.abs(cross) > 0) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const alongA = (dx * dirB.y - dy * dirB.x) / cross;
        const alongB = (dx * dirA.y - dy * dirA.x) / cross;
        const lenIn = segLen[incoming];
        const lenOut = segLen[outgoing];
        const eps = 1e-6 * Math.max(1, lenIn, lenOut);
        if (
          alongA >= -lenIn - eps &&
          alongA <= eps &&
          alongB >= -eps &&
          alongB <= lenOut + eps
        ) {
          push({
            x: a.x + alongA * dirA.x,
            y: a.y + alongA * dirA.y,
          });
          continue;
        }
      }
      emitLineJoin(vertex, incoming, outgoing, a, b, turn);
      continue;
    }
    emitLineJoin(vertex, incoming, outgoing, a, b, turn);
  }
  if (!closed) {
    push(offsetPoint(points[count - 1], segments - 1));
  }
  return out;
}

/**
 * The closed boundary of the region between an open polyline and its offset
 * curve — the ribbon: the offset chain forward, the far cap, the offset chain
 * of the reversed polyline (the mirror curve) and the starting cap. See
 * {@link Path.offset} for why an open subpath closes.
 */
function offsetRibbon(
  points: readonly Point2D[],
  distance: number,
  lineJoin: PathOffsetLineJoin,
  lineCap: PathOffsetLineCap,
  miterLimit: number,
  tolerance: number,
): Point2D[] {
  const forward = offsetChain(
    points,
    false,
    distance,
    lineJoin,
    miterLimit,
    tolerance,
  );
  const backward = offsetChain(
    points.slice().reverse(),
    false,
    distance,
    lineJoin,
    miterLimit,
    tolerance,
  );
  const count = points.length;
  const endOutward = unitDirection(points[count - 2], points[count - 1]);
  const startOutward = unitDirection(points[1], points[0]);
  /**
   * One cap's interior points: the semicircle about `center` for `round`,
   * the cut extended `|distance|` along `outward` for `square` — the stroke
   * square cap's extension, half the width of the band these two chains
   * bound — and nothing at all for `butt`, whose cap is the straight edge
   * the contour draws anyway.
   */
  const capPoints = (
    center: Point2D,
    from: Point2D,
    to: Point2D,
    outward: Point2D,
  ): Point2D[] => {
    if (lineCap === "round") {
      return offsetArcFan(
        center,
        from,
        distance > 0 ? Math.PI : -Math.PI,
        tolerance,
      );
    }
    if (lineCap === "square") {
      const extension = Math.abs(distance);
      return [
        {
          x: from.x + outward.x * extension,
          y: from.y + outward.y * extension,
        },
        { x: to.x + outward.x * extension, y: to.y + outward.y * extension },
      ];
    }
    return [];
  };
  return [
    ...forward,
    ...capPoints(
      points[count - 1],
      forward[forward.length - 1],
      backward[0],
      endOutward,
    ),
    ...backward,
    ...capPoints(
      points[0],
      backward[backward.length - 1],
      forward[0],
      startOutward,
    ),
  ];
}

/**
 * Offsets one flattened subpath, or `undefined` when nothing survives: the
 * subpath is cleaned the way §52's expansion cleans a stroke's (consecutive
 * duplicates and a closed ring's repeated first point dropped), a zero
 * distance closes the flattening in place, and the ring is normalized and
 * range-checked before it becomes commands.
 */
function offsetPolyline(
  polyline: Polyline2D,
  distance: number,
  lineJoin: PathOffsetLineJoin,
  lineCap: PathOffsetLineCap,
  miterLimit: number,
  tolerance: number,
): Point2D[] | undefined {
  const clean: Point2D[] = [];
  for (const point of polyline.points) {
    const previous = clean[clean.length - 1];
    if (
      previous === undefined ||
      previous.x !== point.x ||
      previous.y !== point.y
    ) {
      clean.push(point);
    }
  }
  if (
    polyline.closed &&
    clean.length > 1 &&
    clean[0].x === clean[clean.length - 1].x &&
    clean[0].y === clean[clean.length - 1].y
  ) {
    clean.pop();
  }
  if (clean.length < 2) {
    return undefined;
  }
  if (distance === 0) {
    // A zero offset is the flattening itself: the ring for a closed subpath,
    // the polyline closed for an open one — the zero-width ribbon.
    return clean.length >= 3 ? clean : undefined;
  }
  const ring = polyline.closed
    ? offsetChain(clean, true, distance, lineJoin, miterLimit, tolerance)
    : offsetRibbon(clean, distance, lineJoin, lineCap, miterLimit, tolerance);
  return finishRing(ring);
}

/**
 * Drops a ring's consecutive duplicates and a trailing point equal to its
 * first — the same normalization the flattening applies — refuses
 * coordinates the arithmetic overflowed (§85), and reports `undefined` for
 * whatever is left with fewer than three distinct points.
 */
function finishRing(ring: readonly Point2D[]): Point2D[] | undefined {
  const out: Point2D[] = [];
  for (const point of ring) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      throw new RangeError(
        `Path.offset: the offset distance overflows the finite coordinate ` +
          `range — (${String(point.x)}, ${String(point.y)}) (§85).`,
      );
    }
    const previous = out[out.length - 1];
    if (
      previous === undefined ||
      previous.x !== point.x ||
      previous.y !== point.y
    ) {
      out.push(point);
    }
  }
  if (
    out.length > 1 &&
    out[0].x === out[out.length - 1].x &&
    out[0].y === out[out.length - 1].y
  ) {
    out.pop();
  }
  return out.length >= 3 ? out : undefined;
}

// ---------------------------------------------------------------------------
// Validation (§85)
// ---------------------------------------------------------------------------

/** Refuses a non-finite coordinate, angle or parameter. */
function requireFinite(name: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `${name} must be a finite number; got ${String(value)} (§85).`,
    );
  }
  return value;
}

// ---------------------------------------------------------------------------
// Exact helpers
//
// Every predicate below is a comparison on a value built from +, -, * and / —
// the exactly-rounded IEEE-754 operations — so its answer is identical on every
// conforming engine. See the module header on determinism.
// ---------------------------------------------------------------------------

/** Squared distance between two points. */
function squaredDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

/**
 * Whether `(mx, my)` lies within `√toleranceSquared` of the segment
 * `(ax, ay) → (bx, by)`.
 *
 * The perpendicular distance is `|cross| / |chord|`, so the test is
 * `cross² ≤ tolerance² · |chord|²` — no division, no square root. When the
 * chord itself is shorter than the tolerance the ratio means nothing, and the
 * question becomes whether the point is within tolerance of the chord's
 * *start*, which is the same test a degenerate chord deserves.
 */
function withinChord(
  ax: number,
  ay: number,
  mx: number,
  my: number,
  bx: number,
  by: number,
  toleranceSquared: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const chordSquared = dx * dx + dy * dy;
  if (chordSquared <= toleranceSquared) {
    return squaredDistance(ax, ay, mx, my) <= toleranceSquared;
  }
  const cross = (mx - ax) * dy - (my - ay) * dx;
  return cross * cross <= toleranceSquared * chordSquared;
}

/**
 * Winding number of a closed ring about a point: how many net counter-clockwise
 * turns the ring makes around it, `0` when the point is outside.
 *
 * The standard crossing count with the half-open edge rule (an edge counts when
 * its lower endpoint is at or below the probe and its upper endpoint strictly
 * above), so a vertex exactly at the probe's height is counted once, not twice.
 * Only comparisons and one cross product — exact.
 *
 * A probe lying *on* the ring has no well-defined answer; the callers avoid it
 * by probing with a vertex of a different ring, and rings that touch are
 * refused downstream by §52's tessellator.
 */
function windingNumber(
  px: number,
  py: number,
  ring: readonly Point2D[],
): number {
  let winding = 0;
  for (let i = 0; i < ring.length; i += 1) {
    countFillPredicate();
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    // Positive when the probe lies to the left of the directed edge `a → b`.
    const side = (b.x - a.x) * (py - a.y) - (px - a.x) * (b.y - a.y);
    if (a.y <= py) {
      if (b.y > py && side > 0) {
        winding += 1;
      }
    } else if (b.y <= py && side < 0) {
      winding -= 1;
    }
  }
  return winding;
}

// ---------------------------------------------------------------------------
// Arcs (§33: same-runtime — a point on an arc needs cos/sin)
// ---------------------------------------------------------------------------

/**
 * Normalizes a builder's `(startAngle, endAngle, counterclockwise)` into the
 * signed sweep {@link PathArcCommand} stores: `[0, 2π]` clockwise-positive
 * turns for a counter-clockwise arc, `[-2π, 0]` for the other direction.
 *
 * A sweep of a full turn or more draws the whole ellipse, as in Canvas —
 * `arc(cx, cy, r, 0, 4π)` is a circle, not two.
 *
 * Exact: subtraction and `%`, both exactly rounded.
 */
function arcSweep(
  startAngle: number,
  endAngle: number,
  counterclockwise: boolean,
): number {
  const raw = endAngle - startAngle;
  if (counterclockwise) {
    if (raw <= -TAU) {
      return -TAU;
    }
    const wrapped = raw % TAU;
    return wrapped > 0 ? wrapped - TAU : wrapped;
  }
  if (raw >= TAU) {
    return TAU;
  }
  const wrapped = raw % TAU;
  return wrapped < 0 ? wrapped + TAU : wrapped;
}

// SVG A commands that share an endpoint must stay joined even when the
// two independent centre conversions round differently. Only imported
// chains need endpoint overrides. Command identity survives Path.clone().
interface ArcEndpoints {
  start: Point2D;
  end: Point2D;
}
const arcEndpoints = new WeakMap<PathArcCommand, ArcEndpoints>();

/** Package-internal SVG reader hook. Keep the first arc's evaluated end. */
export function joinSvgArcs(
  previous: PathArcCommand,
  next: PathArcCommand,
): void {
  const start = arcPoint(previous, previous.startAngle);
  const seam = arcPoint(previous, previous.startAngle + previous.deltaAngle);
  const end = arcPoint(next, next.startAngle + next.deltaAngle);
  arcEndpoints.set(previous, { start, end: seam });
  arcEndpoints.set(next, { start: seam, end });
}

/**
 * The point on an arc's ellipse at local angle `theta` (same-runtime).
 *
 * Package-internal, not part of the barrel: `svg-path.ts` needs an arc's start
 * and end points to write §50's endpoint-parameterized `A` command, and a
 * second copy of `centre + R(rotation)·(rx cos θ, ry sin θ)` living there would
 * be a second place for the rotation's sign to be wrong.
 */
export function arcPoint(command: PathArcCommand, theta: number): Point2D {
  if (
    theta === command.startAngle ||
    theta === command.startAngle + command.deltaAngle
  ) {
    const endpoints = arcEndpoints.get(command);
    if (endpoints)
      return {
        ...(theta === command.startAngle ? endpoints.start : endpoints.end),
      };
  }
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const localX = command.radiusX * cos;
  const localY = command.radiusY * sin;
  const cosRotation = Math.cos(command.rotation);
  const sinRotation = Math.sin(command.rotation);
  return {
    x: command.centerX + localX * cosRotation - localY * sinRotation,
    y: command.centerY + localX * sinRotation + localY * cosRotation,
  };
}

/**
 * Maps an arc through a 2D affine transform, or refuses (§85).
 *
 * See {@link Path.transform} for why only a similarity is expressible. The
 * algebra: for `L = s·Q` with `Q` orthogonal, `L·R(φ)·(rx cos θ, ry sin θ)` is
 * `s·R(α + φ)·(rx cos θ, ry sin θ)` when `Q = R(α)` is a rotation, and
 * `s·R(α − φ)·(rx cos(−θ), ry sin(−θ))` when `Q = R(α)·diag(1, −1)` is a
 * reflection — which is why a reflection negates both the start angle and the
 * sweep and subtracts the ellipse's rotation instead of adding it.
 */
function transformArc(
  command: PathArcCommand,
  a: number,
  b: number,
  c: number,
  d: number,
  tx: number,
  ty: number,
): PathArcCommand {
  const columnX = a * a + b * b;
  const columnY = c * c + d * d;
  const dot = a * c + b * d;
  const magnitude = columnX + columnY;
  const similar =
    magnitude > 0 &&
    Math.abs(columnX - columnY) <= SIMILARITY_EPSILON * magnitude &&
    Math.abs(dot) <= SIMILARITY_EPSILON * magnitude;
  if (!similar) {
    throw new RangeError(
      "Path.transform: this path contains an arc and the matrix is not a " +
        "similarity (uniform scale, rotation, translation, optionally " +
        "reflected). A general affine map takes the arc's ellipse to an " +
        "ellipse whose axes need an eigen decomposition this release does not " +
        "ship — flatten the path and rebuild it from line segments, or keep " +
        "the transform a similarity (§85).",
    );
  }
  const scale = Math.sqrt(columnX);
  const angle = Math.atan2(b, a);
  const reflected = a * d - b * c < 0;
  return {
    kind: "arc",
    centerX: a * command.centerX + c * command.centerY + tx,
    centerY: b * command.centerX + d * command.centerY + ty,
    radiusX: command.radiusX * scale,
    radiusY: command.radiusY * scale,
    rotation: reflected ? angle - command.rotation : angle + command.rotation,
    startAngle: reflected ? -command.startAngle : command.startAngle,
    deltaAngle: reflected ? -command.deltaAngle : command.deltaAngle,
  };
}

// ---------------------------------------------------------------------------
// Command algebra — exact operations on the command list
// ---------------------------------------------------------------------------

/**
 * Where a command list currently is: the current point and the first point of
 * the open subpath, which a `close` returns to.
 *
 * Both are needed, and keeping them together is what stops the second from
 * being forgotten — a curve appended after a `close` starts at the subpath's
 * first point, not at the last point drawn, and a reader that tracked only the
 * current point would silently start it in the wrong place.
 */
export interface PathCursor {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

/** A cursor at the origin — where every command list starts. */
export function newCursor(): PathCursor {
  return { x: 0, y: 0, startX: 0, startY: 0 };
}

/**
 * Moves `cursor` over one command.
 *
 * Exact for every kind except the arc, whose end point is
 * `centre + r·(cos θ, sin θ)` and therefore same-runtime (§33) — which is why
 * an operation on a *Bézier that follows an arc* inherits that tier while the
 * same operation on a path of lines and Béziers does not.
 *
 * Package-internal like `arcPoint`, and exported for the same reason: §50's
 * SVG writer has to know where each command starts, and "a `close` leaves you
 * at the subpath's first point" is a rule that must have exactly one
 * implementation.
 */
export function advance(command: PathCommand, cursor: PathCursor): void {
  switch (command.kind) {
    case "move":
      cursor.x = command.x;
      cursor.y = command.y;
      cursor.startX = command.x;
      cursor.startY = command.y;
      return;
    case "line":
    case "quadratic":
    case "cubic":
      cursor.x = command.x;
      cursor.y = command.y;
      return;
    case "arc": {
      const end = arcPoint(command, command.startAngle + command.deltaAngle);
      cursor.x = end.x;
      cursor.y = end.y;
      return;
    }
    case "close":
      cursor.x = cursor.startX;
      cursor.y = cursor.startY;
      return;
  }
}

/**
 * Appends `command` to `out`, split at its midpoint when it is a curve.
 *
 * De Casteljau at `t = ½`: every new control point is `(a + b) × 0.5`, one
 * rounding followed by an exact halving, so the split is cross-platform (§33)
 * and — unlike flattening — loses nothing.
 */
function splitCommand(
  command: PathCommand,
  currentX: number,
  currentY: number,
  out: PathCommand[],
): void {
  switch (command.kind) {
    case "move":
    case "line":
    case "close":
      out.push(command);
      return;
    case "quadratic": {
      const ax = (currentX + command.controlX) * 0.5;
      const ay = (currentY + command.controlY) * 0.5;
      const bx = (command.controlX + command.x) * 0.5;
      const by = (command.controlY + command.y) * 0.5;
      const mx = (ax + bx) * 0.5;
      const my = (ay + by) * 0.5;
      out.push({ kind: "quadratic", controlX: ax, controlY: ay, x: mx, y: my });
      out.push({
        kind: "quadratic",
        controlX: bx,
        controlY: by,
        x: command.x,
        y: command.y,
      });
      return;
    }
    case "cubic": {
      const ax = (currentX + command.control1X) * 0.5;
      const ay = (currentY + command.control1Y) * 0.5;
      const bx = (command.control1X + command.control2X) * 0.5;
      const by = (command.control1Y + command.control2Y) * 0.5;
      const cx = (command.control2X + command.x) * 0.5;
      const cy = (command.control2Y + command.y) * 0.5;
      const dx = (ax + bx) * 0.5;
      const dy = (ay + by) * 0.5;
      const ex = (bx + cx) * 0.5;
      const ey = (by + cy) * 0.5;
      const mx = (dx + ex) * 0.5;
      const my = (dy + ey) * 0.5;
      out.push({
        kind: "cubic",
        control1X: ax,
        control1Y: ay,
        control2X: dx,
        control2Y: dy,
        x: mx,
        y: my,
      });
      out.push({
        kind: "cubic",
        control1X: ex,
        control1Y: ey,
        control2X: cx,
        control2Y: cy,
        x: command.x,
        y: command.y,
      });
      return;
    }
    case "arc": {
      const half = command.deltaAngle * 0.5;
      const first = { ...command, deltaAngle: half };
      const second = { ...first, startAngle: command.startAngle + half };
      const endpoints = arcEndpoints.get(command);
      if (endpoints) {
        const mid = arcPoint(command, second.startAngle);
        arcEndpoints.set(first, { start: endpoints.start, end: mid });
        arcEndpoints.set(second, { start: mid, end: endpoints.end });
      }
      out.push(first, second);
      return;
    }
  }
}

/** Appends the reversal of `segment`, which ran from `from`, to `out`. */
function pushReversed(
  segment: PathSegmentCommand,
  from: Point2D,
  out: PathCommand[],
): void {
  switch (segment.kind) {
    case "line":
      out.push({ kind: "line", x: from.x, y: from.y });
      return;
    case "quadratic":
      out.push({
        kind: "quadratic",
        controlX: segment.controlX,
        controlY: segment.controlY,
        x: from.x,
        y: from.y,
      });
      return;
    case "cubic":
      out.push({
        kind: "cubic",
        control1X: segment.control2X,
        control1Y: segment.control2Y,
        control2X: segment.control1X,
        control2Y: segment.control1Y,
        x: from.x,
        y: from.y,
      });
      return;
    case "arc": {
      const reversed = {
        ...segment,
        startAngle: segment.startAngle + segment.deltaAngle,
        deltaAngle: -segment.deltaAngle,
      };
      const endpoints = arcEndpoints.get(segment);
      if (endpoints)
        arcEndpoints.set(reversed, {
          start: endpoints.end,
          end: endpoints.start,
        });
      out.push(reversed);
      // The forward arc reached its first point by an implicit straight
      // segment from wherever the path was; reversed, that segment has to be
      // travelled back explicitly, because the arc no longer leads to it.
      const start = arcPoint(segment, segment.startAngle);
      if (start.x !== from.x || start.y !== from.y) {
        out.push({ kind: "line", x: from.x, y: from.y });
      }
      return;
    }
  }
}

/** One subpath of a command list: where it starts, its segments, its closure. */
interface CommandSubpath {
  readonly startX: number;
  readonly startY: number;
  readonly segments: PathSegmentCommand[];
  closed: boolean;
}

/**
 * Splits a command list into subpaths.
 *
 * A `close` ends a subpath and leaves the current point at its start, so a
 * segment appended afterwards begins a new subpath there — the Canvas rule the
 * builder allows and every reader here has to honour.
 */
function splitSubpaths(commands: readonly PathCommand[]): CommandSubpath[] {
  const subpaths: CommandSubpath[] = [];
  const cursor = newCursor();
  let current: CommandSubpath | undefined;
  for (const command of commands) {
    if (command.kind === "move") {
      current = {
        startX: command.x,
        startY: command.y,
        segments: [],
        closed: false,
      };
      subpaths.push(current);
      advance(command, cursor);
      continue;
    }
    if (command.kind === "close") {
      // A `close` with no open subpath cannot reach here: the builder refuses
      // it, and every command list in this module comes from the builder.
      (current as CommandSubpath).closed = true;
      current = undefined;
      advance(command, cursor);
      continue;
    }
    if (current === undefined) {
      current = {
        startX: cursor.x,
        startY: cursor.y,
        segments: [],
        closed: false,
      };
      subpaths.push(current);
      cursor.startX = cursor.x;
      cursor.startY = cursor.y;
    }
    current.segments.push(command);
    advance(command, cursor);
  }
  return subpaths;
}

// ---------------------------------------------------------------------------
// Flattening (§52's "adaptive curve subdivision", delegated to §51)
// ---------------------------------------------------------------------------

/**
 * Classifies sampled subpaths using the same winding and crossing tests as Path.fillRings.
 * Pass owned point arrays. A repeated closing vertex is removed in place. Uncut rings
 * retain their array identity so a caller can recover the original curve controls.
 */
export function groupPathRings(
  subpaths: readonly { points: Point2D[] }[],
  fillRule: FillRule,
): PathFillRings[] {
  if (fillRule !== "nonzero" && fillRule !== "even-odd")
    throw new RangeError("Unknown fill rule.");
  for (const { points } of subpaths)
    for (const { x, y } of points) {
      requireFinite("x", x);
      requireFinite("y", y);
    }
  resetFillWork();
  const prepared = prepareFillRings(subpaths);
  if (prepared.rings.length === 0) {
    return [];
  }
  if (contoursCross(prepared.rings, prepared.bounds, prepared.ringWeights)) {
    return arrangementFill(prepared.rings, fillRule, prepared.ringWeights);
  }
  return classifyNestedRings(prepared, fillRule);
}

/** The rings a path fills, with the numbers the grouping needs. */
interface PreparedFillRings {
  /** Each ring, its repeated closer removed. */
  readonly rings: Point2D[][];
  /** How many times each ring's contour is traced in the input (winding weight). */
  readonly ringWeights: number[];
  /** `doubleSignedArea` of each ring: the sign is its authored winding. */
  readonly areas: number[];
  readonly bounds: readonly RingBounds[];
}

/** Axis-aligned bounds of one ring, widened to `Infinity` on no ring at all. */
interface RingBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * Drops the rings that cannot bound a filled region and measures the rest.
 *
 * A ring whose shoelace cancels to exactly zero is **not** dropped here. A
 * bowtie's two lobes have equal and opposite signed areas, so its own shoelace
 * is zero while the region it fills is not: the ring is only degenerate if it
 * has no area *at all*, which is a question about the arrangement its edges cut
 * the plane into, not about its signed sum. Zero-area rings are therefore
 * dropped in `classifyNestedRings` (where "no crossings" has already been
 * established, so a zero shoelace means genuinely degenerate) and kept for the
 * arrangement pass, which measures the area it actually encloses.
 */
function prepareFillRings(
  subpaths: readonly { points: Point2D[] }[],
): PreparedFillRings {
  const raw: Point2D[][] = [];
  for (const subpath of subpaths) {
    const points = subpath.points;
    // An *open* subpath keeps a final point that returns to its first — for
    // a stroke that is a real segment. Filled as if closed, it is the
    // implicit closing edge drawn twice, so it goes.
    if (
      points.length > 1 &&
      points[0].x === points[points.length - 1].x &&
      points[0].y === points[points.length - 1].y
    ) {
      points.pop();
    }
    if (points.length < 3) {
      continue;
    }
    raw.push(points);
  }
  const weighted: { readonly points: Point2D[]; readonly weight: number }[] =
    [];
  for (const points of raw) {
    const retraced = decomposeRetracedLaps(points);
    if (retraced !== undefined) {
      weighted.push({ points: retraced.lap, weight: retraced.count });
    } else {
      weighted.push({ points, weight: 1 });
    }
  }
  const rings = expandRingsAtRepeatedVertices(
    weighted.map((entry) => entry.points),
  );
  const ringWeights: number[] = [];
  const areas: number[] = [];
  const bounds: RingBounds[] = [];
  if (weighted.length === 1 && rings.length === 1) {
    ringWeights.push(weighted[0].weight);
    const points = rings[0];
    areas.push(doubleSignedArea(points));
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
      countFillPoint();
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
    bounds.push({ minX, minY, maxX, maxY });
  } else {
    const weightByKey = new Map<string, number>();
    for (const entry of weighted) {
      const key = ringPointKey(entry.points);
      weightByKey.set(key, (weightByKey.get(key) ?? 0) + entry.weight);
    }
    for (const points of rings) {
      ringWeights.push(weightByKey.get(ringPointKey(points)) ?? 1);
      areas.push(doubleSignedArea(points));
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (let i = 0; i < points.length; i += 1) {
        const point = points[i];
        countFillPoint();
        if (point.x < minX) minX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.x > maxX) maxX = point.x;
        if (point.y > maxY) maxY = point.y;
      }
      bounds.push({ minX, minY, maxX, maxY });
    }
  }
  return { rings, ringWeights, areas, bounds };
}

/** Stable key for matching a ring to its retraced-lap weight. */
function ringPointKey(ring: readonly Point2D[]): string {
  return ring.map((p) => `${String(p.x)},${String(p.y)}`).join(";");
}

/**
 * When a contour is the same closed polygon traced `count` times in sequence,
 * returns one lap and how many times it was traced.
 */
function decomposeRetracedLaps(
  ring: readonly Point2D[],
): { lap: Point2D[]; count: number } | undefined {
  for (let lapSize = 1; lapSize <= ring.length / 2; lapSize += 1) {
    countFillRetraceCheck();
    if (ring.length % lapSize !== 0) {
      continue;
    }
    const count = ring.length / lapSize;
    if (count < 2) {
      continue;
    }
    const lap = ring.slice(0, lapSize);
    let matches = true;
    for (let i = lapSize; i < ring.length; i += 1) {
      countFillRetraceCheck();
      const p = ring[i];
      const q = lap[i % lapSize];
      if (p.x !== q.x || p.y !== q.y) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return { lap: lap.slice(), count };
    }
  }
  return undefined;
}

/**
 * Splits a contour wherever it revisits a vertex, so two regions that meet only
 * at a corner (or a retraced lap) become separate rings the arrangement can fill.
 */
function expandRingsAtRepeatedVertices(
  rings: readonly Point2D[][],
): Point2D[][] {
  const out: Point2D[][] = [];
  for (const ring of rings) {
    out.push(...splitInputRingAtRepeatedVertices(ring));
  }
  return out;
}

/**
 * Return the first pair in (i,j) order, even if a later vertex repeats sooner.
 * A pair starting after 32,769 distinct vertices would already exceed the work
 * limit. Still check the entire tail for repeats of an indexed vertex.
 */
function firstRepeatedPair(
  ring: readonly Point2D[],
): [number, number] | undefined {
  if (ring.length < 256) {
    for (let i = 0; i < ring.length; i += 1) {
      for (let j = i + 1; j < ring.length; j += 1) {
        if (ring[i].x === ring[j].x && ring[i].y === ring[j].y) return [i, j];
      }
    }
    return undefined;
  }
  const index = new Map<string, number>();
  let first = Math.floor((1 + Math.sqrt(1 + 8 * MAXIMUM_FILL_WORK)) / 2) + 1;
  let split = -1;
  for (let j = 0; j < ring.length && first > 0; j += 1) {
    const p = ring[j];
    const key = `${String(p.x)},${String(p.y)}`;
    const i = index.get(key);
    if (i === undefined) {
      if (j < first) index.set(key, j);
    } else if (i < first) {
      first = i;
      split = j;
    }
  }
  return split < 0 ? undefined : [first, split];
}

/** Split the rest before the loop, preserving the original depth-first walk. */
function splitInputRingAtRepeatedVertices(ring: Point2D[]): Point2D[][] {
  const simple: Point2D[][] = [];
  const pending = [ring];
  while (pending.length > 0) {
    const current = pending.pop() as Point2D[];
    const n = current.length;
    const pair = firstRepeatedPair(current);
    if (pair === undefined) {
      if (current === ring && n >= 256) countIndexedRing(n);
      else countFillVertexPair((n * (n - 1)) / 2);
      if (n >= 3) simple.push(current);
      continue;
    }
    // Rows 0 through i-1 are complete, then row i reaches j. The original
    // preflight and first split both charged this prefix of the input.
    const [i, j] = pair;
    const probes = (i * (2 * n - i - 1)) / 2 + (j - i);
    countFillVertexPair(current === ring ? 2 * probes : probes);
    const loop = current.slice(i, j);
    const rest = current.slice(0, i + 1).concat(current.slice(j + 1));
    if (loop.length >= 3) pending.push(loop);
    if (rest.length >= 3) pending.push(rest);
  }
  return simple;
}

/**
 * One ring's role in a nesting: whether the fill rule paints the space just
 * inside it and the space just outside it.
 */
interface RingVerdict {
  readonly insideFilled: boolean;
  readonly outsideFilled: boolean;
}

/**
 * Answers "what does filling these rings paint" for rings that **nest**: no two
 * of them cross or touch, so every ring's boundary has one other ring's fill
 * state on each side and the region is a nesting tree.
 *
 * A ring contributes a boundary exactly when the two sides disagree — it starts
 * an outline where the inside is filled and cuts a hole where it is not. A ring
 * with filled space on both sides (a nested ring of the same winding under
 * nonzero, an island under nonzero) contributes nothing, which is what keeps
 * the overlapping fill from being counted twice.
 */
function classifyNestedRings(
  prepared: PreparedFillRings,
  fillRule: FillRule,
): PathFillRings[] {
  const { rings, areas, bounds, ringWeights } = prepared;
  // Containment, once: bounds prune impossible candidates; exact winding
  // answers both fill rules for the rest.
  const count = rings.length;
  const containers: number[][] = [];
  const surrounding: number[] = [];
  for (let j = 0; j < count; j += 1) {
    const probe = rings[j][0];
    const mine: number[] = [];
    let winding = 0;
    for (let i = 0; i < count; i += 1) {
      if (i === j) {
        continue;
      }
      // Containment requires the whole ring to fit. The first point alone
      // may be a shared corner with nonzero winding in the adjacent ring.
      const box = bounds[i];
      const inner = bounds[j];
      if (
        inner.minX < box.minX ||
        inner.maxX > box.maxX ||
        inner.minY < box.minY ||
        inner.maxY > box.maxY
      )
        continue;
      const turns = windingNumber(probe.x, probe.y, rings[i]);
      const weight = prepared.ringWeights[i] ?? 1;
      winding += turns * weight;
      if (turns !== 0) {
        mine.push(i);
      }
    }
    containers.push(mine);
    surrounding.push(winding);
  }

  const outlines = new Map<
    number,
    { outline: Point2D[]; holes: Point2D[][] }
  >();
  const holes: number[] = [];
  for (let j = 0; j < count; j++) {
    // Nothing crosses here, so a ring whose shoelace is zero encloses no area
    // at all — the honest answer for it is "paints nothing", the same verdict a
    // ring of fewer than three points gets. (The arrangement pass is where a
    // zero shoelace can still mean a real region: a bowtie's lobes cancel.)
    if (areas[j] === 0) continue;
    const verdict = nestedVerdict(
      surrounding[j],
      Math.sign(areas[j]),
      fillRule,
      ringWeights[j] ?? 1,
    );
    if (verdict.outsideFilled === verdict.insideFilled) continue;
    if (verdict.insideFilled) {
      outlines.set(j, { outline: rings[j], holes: [] });
    } else {
      holes.push(j);
    }
  }
  for (const j of holes) {
    let owner = -1;
    for (const i of containers[j]) {
      if (
        outlines.has(i) &&
        (owner < 0 || containers[i].length > containers[owner].length)
      )
        owner = i;
    }
    outlines.get(owner)?.holes.push(rings[j]);
  }
  const groups = Array.from(outlines.values());
  return groups;
}

/**
 * The fill rule's answer for a ring that no other ring crosses: the winding on
 * either side of its boundary is what the surrounding rings sum to.
 *
 * `outerWinding` is the winding every container contributes at the probe (so
 * the space just *outside* the ring), `depth` is how many containers there are
 * — the parity even-odd reads — and `ownSign` is the ring's authored winding
 * direction, which is what the inside adds to the outside.
 */
function nestedVerdict(
  outerWinding: number,
  ownSign: number,
  fillRule: FillRule,
  ownWeight: number,
): RingVerdict {
  const interiorWinding = outerWinding + ownSign * ownWeight;
  return {
    outsideFilled: paints(outerWinding, fillRule),
    insideFilled: paints(interiorWinding, fillRule),
  };
}

// ---------------------------------------------------------------------------
// Crossing and touching contours (§51 fill rules; §52 "self-intersections
// where well-defined")
// ---------------------------------------------------------------------------
//
// The nesting pass above is exact while the rings only nest, because then a
// ring has one whole fill state on each side of its boundary. That stops being
// true the moment two edges meet. A bowtie is one ring whose winding number is
// +1 in one lobe and −1 in the other, and **both rules paint both lobes**,
// because neither rule reads the sign: nonzero asks for "not zero" and even-odd
// for "odd", and ±1 is both. A pentagram is the same ring winding **twice**
// about its centre pentagon, which is painted under nonzero and empty under
// even-odd — the one case where the two rules genuinely disagree on a single
// crossing contour. Grouping rings cannot express either answer: it is a
// property of the *arrangement* the edges cut the plane into, not of the rings
// taken one at a time.
// Crossing contours are filled by measuring the painted set in y-bands — exact
// while no two edges cross inside a band — and dissolving tiles that share an
// edge into the maximal simple outlines and holes of that set. One connected
// component is one region. A y-band quad is not a region: extruders and glyph
// builders would otherwise grow a side wall (and a bevel) along every internal
// edge.
//
// r187 `ShapePath.toShapes` does not resolve a self-crossing contour. It
// classifies each subpath from a single interior sample, drops a subpath whose
// shoelace is zero, and `ExtrudeGeometry` ear-clips the raw curves
// (`ShapeUtils.triangulateShape`). A pentagram or a bowtie therefore stays
// self-crossing on the r187 side, and a bowtie (shoelace zero) is dropped.
// fourJS reports the fill-rule region instead, because §52's tessellator and
// every consumer of `fillRings` require simple rings.

/**
 * Consecutive candidates share one conservative box. Include the endpoint
 * after the block, wrapping to vertex zero for the closing edge. Thus a
 * disjoint box rules out both its vertices and all edges starting there.
 * Keeping input order preserves the first hit and its exact pair charge.
 */
/**
 * Binary BVH over contiguous leaf blocks of a ring. Each leaf covers
 * `CROSSING_LEAF` consecutive vertices plus the following endpoint (wrapping
 * for the closing edge) so a disjoint box rules out both its vertices and all
 * edges starting there. Walking left-to-right preserves the exact first hit
 * and exact pair/predicate charges of the linear scan.
 */
const CROSSING_LEAF = 8;

interface RingCrossingBvh {
  readonly minX: Float64Array;
  readonly minY: Float64Array;
  readonly maxX: Float64Array;
  readonly maxY: Float64Array;
  readonly start: Int32Array;
  readonly end: Int32Array;
  readonly left: Int32Array;
  readonly right: Int32Array;
  readonly root: number;
}

function buildRingCrossingBvh(points: readonly Point2D[]): RingCrossingBvh {
  const n = points.length;
  const leafCount = Math.max(1, Math.ceil(n / CROSSING_LEAF));
  const nodeCap = Math.max(1, leafCount * 2 - 1);
  const minX = new Float64Array(nodeCap);
  const minY = new Float64Array(nodeCap);
  const maxX = new Float64Array(nodeCap);
  const maxY = new Float64Array(nodeCap);
  const start = new Int32Array(nodeCap);
  const end = new Int32Array(nodeCap);
  const left = new Int32Array(nodeCap);
  const right = new Int32Array(nodeCap);
  let nextNode = 0;

  const build = (leafLo: number, leafHi: number): number => {
    const id = nextNode++;
    if (leafHi - leafLo === 1) {
      const s = leafLo * CROSSING_LEAF;
      const e = s + CROSSING_LEAF < n ? s + CROSSING_LEAF : n;
      const endpoint = points[e === n ? 0 : e];
      let bMinX = endpoint.x;
      let bMinY = endpoint.y;
      let bMaxX = endpoint.x;
      let bMaxY = endpoint.y;
      for (let i = s; i < e; i += 1) {
        const p = points[i];
        if (p.x < bMinX) bMinX = p.x;
        if (p.x > bMaxX) bMaxX = p.x;
        if (p.y < bMinY) bMinY = p.y;
        if (p.y > bMaxY) bMaxY = p.y;
      }
      minX[id] = bMinX;
      minY[id] = bMinY;
      maxX[id] = bMaxX;
      maxY[id] = bMaxY;
      start[id] = s;
      end[id] = e;
      left[id] = -1;
      right[id] = -1;
      return id;
    }
    const mid = (leafLo + leafHi) >> 1;
    const l = build(leafLo, mid);
    const r = build(mid, leafHi);
    minX[id] = minX[l] < minX[r] ? minX[l] : minX[r];
    minY[id] = minY[l] < minY[r] ? minY[l] : minY[r];
    maxX[id] = maxX[l] > maxX[r] ? maxX[l] : maxX[r];
    maxY[id] = maxY[l] > maxY[r] ? maxY[l] : maxY[r];
    start[id] = start[l];
    end[id] = end[r];
    left[id] = l;
    right[id] = r;
    return id;
  };

  const root = build(0, leafCount);
  return { minX, minY, maxX, maxY, start, end, left, right, root };
}

/**
 * Whether any two edges meet off a vertex they already share: a proper
 * crossing, a collinear overlap, or a vertex lying in another's interior.
 *
 * Returns on the first hit. The negative case — a simple concave ring — still
 * compares its own edges, which is the cost the convex fast path exists to
 * skip. A self-crossing star returns as soon as the first pair meets, and does
 * not build a split graph the fill never reads.
 */
function contoursCross(
  rings: readonly (readonly Point2D[])[],
  bounds: readonly RingBounds[],
  ringWeights: readonly number[],
): boolean {
  let boundsMinX = Infinity,
    boundsMinY = Infinity,
    boundsMaxX = -Infinity,
    boundsMaxY = -Infinity;
  for (const box of bounds) {
    boundsMinX = Math.min(boundsMinX, box.minX);
    boundsMinY = Math.min(boundsMinY, box.minY);
    boundsMaxX = Math.max(boundsMaxX, box.maxX);
    boundsMaxY = Math.max(boundsMaxY, box.maxY);
  }
  const arrangementScale = Math.max(
    boundsMaxX - boundsMinX,
    boundsMaxY - boundsMinY,
    1,
  );
  const vertexSnap = Math.max(arrangementScale * 1e-10, 1e-12);
  const minCollinearOverlap = Math.max(arrangementScale * 1e-8, 1e-10);
  const neighbours = overlappingRingPairs(bounds);
  let anyNeighbour = false;
  for (let ring = 0; ring < neighbours.length; ring += 1) {
    if (neighbours[ring].length > 1) {
      anyNeighbour = true;
      break;
    }
  }
  const weightedContour = ringWeights.some((weight) => weight > 1);
  if (
    !anyNeighbour &&
    !weightedContour &&
    rings.every((ring) => isRingConvex(ring))
  ) {
    return false;
  }
  const convex = rings.map((ring) => isRingConvex(ring));
  let totalPoints = 0;
  for (let r = 0; r < rings.length; r += 1) totalPoints += rings[r].length;

  // For larger inputs, run a flat typed-array minX sweep (edge-edge first so
  // dense self-crossings like stars exit in microseconds, then vertex-edge).
  // When no crossing exists, charge the exact logical pair total in bulk;
  // small inputs stay on the BVH input-order scan to preserve exact first-hit
  // prefix counts.
  if (totalPoints >= 256) {
    return contoursCrossSweep(
      rings,
      neighbours,
      convex,
      totalPoints,
      vertexSnap,
      minCollinearOverlap,
    );
  }

  const bvhs = rings.map(buildRingCrossingBvh);
  const stack = new Int32Array(64);

  for (let ring = 0; ring < rings.length; ring += 1) {
    const points = rings[ring];
    const pLen = points.length;
    for (let edge = 0; edge < pLen; edge += 1) {
      const a = points[edge];
      const b = points[edge + 1 === pLen ? 0 : edge + 1];
      const ownMinX = a.x < b.x ? a.x : b.x;
      const ownMaxX = a.x > b.x ? a.x : b.x;
      const ownMinY = a.y < b.y ? a.y : b.y;
      const ownMaxY = a.y > b.y ? a.y : b.y;
      for (const other of neighbours[ring]) {
        if (other === ring && convex[ring]) continue;
        const candidates = rings[other];
        const bvh = bvhs[other];
        const bMinX = bvh.minX;
        const bMinY = bvh.minY;
        const bMaxX = bvh.maxX;
        const bMaxY = bvh.maxY;
        const bStart = bvh.start;
        const bEnd = bvh.end;
        const bLeft = bvh.left;
        const bRight = bvh.right;
        let sp = 0;
        stack[sp++] = bvh.root;
        while (sp > 0) {
          const node = stack[--sp];
          if (
            ownMaxX < bMinX[node] ||
            ownMinX > bMaxX[node] ||
            ownMaxY < bMinY[node] ||
            ownMinY > bMaxY[node]
          ) {
            countFillPairCheck(bEnd[node] - bStart[node]);
            continue;
          }
          const l = bLeft[node];
          if (l >= 0) {
            stack[sp++] = bRight[node];
            stack[sp++] = l;
            continue;
          }
          const s = bStart[node];
          const e = bEnd[node];
          for (let k = s; k < e; k += 1) {
            const candidate = candidates[k];
            countFillPairCheck();
            if (candidate.x < ownMinX || candidate.x > ownMaxX) continue;
            if (candidate.y < ownMinY || candidate.y > ownMaxY) continue;
            if (
              (candidate.x === a.x && candidate.y === a.y) ||
              (candidate.x === b.x && candidate.y === b.y)
            ) {
              continue;
            }
            if (strictlyInside(candidate, a, b) !== undefined) return true;
          }
        }
      }
    }
  }
  for (let i = 0; i < rings.length; i += 1) {
    const first = rings[i];
    const fLen = first.length;
    for (let edge = 0; edge < fLen; edge += 1) {
      const a = first[edge];
      const b = first[edge + 1 === fLen ? 0 : edge + 1];
      const ownMinX = a.x < b.x ? a.x : b.x;
      const ownMaxX = a.x > b.x ? a.x : b.x;
      const ownMinY = a.y < b.y ? a.y : b.y;
      const ownMaxY = a.y > b.y ? a.y : b.y;
      for (const j of neighbours[i]) {
        if (i === j && convex[i]) continue;
        const second = rings[j];
        const sLen = second.length;
        const from = i === j ? edge + 1 : 0;
        if (from >= sLen) continue;
        const bvh = bvhs[j];
        const bMinX = bvh.minX;
        const bMinY = bvh.minY;
        const bMaxX = bvh.maxX;
        const bMaxY = bvh.maxY;
        const bStart = bvh.start;
        const bEnd = bvh.end;
        const bLeft = bvh.left;
        const bRight = bvh.right;
        let sp = 0;
        stack[sp++] = bvh.root;
        while (sp > 0) {
          const node = stack[--sp];
          const nEnd = bEnd[node];
          if (nEnd <= from) continue;
          const nStart = bStart[node];
          if (
            ownMaxX < bMinX[node] ||
            ownMinX > bMaxX[node] ||
            ownMaxY < bMinY[node] ||
            ownMinY > bMaxY[node]
          ) {
            countFillPairCheck(nEnd - (nStart > from ? nStart : from));
            continue;
          }
          const l = bLeft[node];
          if (l >= 0) {
            stack[sp++] = bRight[node];
            stack[sp++] = l;
            continue;
          }
          const s = nStart > from ? nStart : from;
          for (let other = s; other < nEnd; other += 1) {
            const c = second[other];
            const d = second[other + 1 === sLen ? 0 : other + 1];
            countFillPairCheck();
            const cMaxX = c.x > d.x ? c.x : d.x;
            const cMinX = c.x < d.x ? c.x : d.x;
            if (cMaxX < ownMinX || cMinX > ownMaxX) continue;
            const cMaxY = c.y > d.y ? c.y : d.y;
            const cMinY = c.y < d.y ? c.y : d.y;
            if (cMaxY < ownMinY || cMinY > ownMaxY) continue;
            if (properCrossing(a, b, c, d, vertexSnap) !== undefined)
              return true;
            if (collinearSegmentsOverlap(a, b, c, d, minCollinearOverlap)) {
              return true;
            }
          }
        }
      }
    }
  }
  return false;
}

/**
 * Sorted-minX sweep for {@link contoursCross} on larger inputs (`totalPoints >= 256`).
 * Checks edge-edge crossings first (so self-crossing contours exit immediately),
 * then vertex-on-edge contacts, and charges the exact logical pair budget on the
 * non-crossing path.
 */
function contoursCrossSweep(
  rings: readonly (readonly Point2D[])[],
  neighbours: readonly (readonly number[])[],
  convex: readonly boolean[],
  totalPoints: number,
  vertexSnap: number,
  minCollinearOverlap: number,
): boolean {
  const ringCount = rings.length;
  if (ringCount === 1 && convex[0]) return false;
  let neighbourMatrix: Uint8Array | undefined;
  if (ringCount > 1) {
    neighbourMatrix = new Uint8Array(ringCount * ringCount);
    for (let r = 0; r < ringCount; r += 1) {
      const base = r * ringCount;
      for (const other of neighbours[r]) {
        if (other === r && convex[r]) continue;
        neighbourMatrix[base + other] = 1;
      }
    }
  }

  const eAx = new Float64Array(totalPoints);
  const eAy = new Float64Array(totalPoints);
  const eBx = new Float64Array(totalPoints);
  const eBy = new Float64Array(totalPoints);
  const eMinX = new Float64Array(totalPoints);
  const eMaxX = new Float64Array(totalPoints);
  const eMinY = new Float64Array(totalPoints);
  const eMaxY = new Float64Array(totalPoints);
  const eRing = new Int32Array(totalPoints);
  const eOrder = new Int32Array(totalPoints);
  const vOrder = new Int32Array(totalPoints);
  let cursor = 0;
  for (let r = 0; r < ringCount; r += 1) {
    const pts = rings[r];
    const len = pts.length;
    for (let i = 0; i < len; i += 1) {
      const a = pts[i];
      const b = pts[i + 1 === len ? 0 : i + 1];
      eAx[cursor] = a.x;
      eAy[cursor] = a.y;
      eBx[cursor] = b.x;
      eBy[cursor] = b.y;
      eMinX[cursor] = a.x < b.x ? a.x : b.x;
      eMaxX[cursor] = a.x > b.x ? a.x : b.x;
      eMinY[cursor] = a.y < b.y ? a.y : b.y;
      eMaxY[cursor] = a.y > b.y ? a.y : b.y;
      eRing[cursor] = r;
      eOrder[cursor] = cursor;
      vOrder[cursor] = cursor;
      cursor += 1;
    }
  }

  eOrder.sort((a, b) => eMinX[a] - eMinX[b] || a - b);
  vOrder.sort((a, b) => eAx[a] - eAx[b] || a - b);

  const denTol = Math.max(vertexSnap * 1e-9, 1e-20);
  const margin = Math.max(vertexSnap * 1e-12, 1e-15);

  // 1. Edge-edge sweep (sorted by eMinX). Self-crossing stars exit on the very
  // first hit instead of scanning all n² vertex-edge pairs first.
  for (let p = 0; p < totalPoints; p += 1) {
    const i = eOrder[p];
    const rI = eRing[i];
    const ax = eAx[i];
    const ay = eAy[i];
    const bx = eBx[i];
    const by = eBy[i];
    const maxXi = eMaxX[i];
    const minYi = eMinY[i];
    const maxYi = eMaxY[i];
    const rX = bx - ax;
    const rY = by - ay;
    const rLenSq = rX * rX + rY * rY;
    const baseI = rI * ringCount;
    for (let q = p + 1; q < totalPoints; q += 1) {
      const j = eOrder[q];
      if (eMinX[j] > maxXi) break;
      if (eMaxY[j] < minYi || eMinY[j] > maxYi) continue;
      if (neighbourMatrix !== undefined) {
        if (neighbourMatrix[baseI + eRing[j]] === 0) continue;
      }
      const cx = eAx[j];
      const cy = eAy[j];
      const dx = eBx[j];
      const dy = eBy[j];
      const sX = dx - cx;
      const sY = dy - cy;
      const den = rX * sY - rY * sX;
      countFillPredicate();
      if (Math.abs(den) > denTol) {
        const dAx = cx - ax;
        const dAy = cy - ay;
        const t = (dAx * sY - dAy * sX) / den;
        if (t > margin && t < 1 - margin) {
          const u = (dAx * rY - dAy * rX) / den;
          if (u > margin && u < 1 - margin) {
            countFillPairCheck(1);
            return true;
          }
        }
      }
      if (rLenSq !== 0) {
        countFillPredicate();
        if (
          (cx - ax) * rY - (cy - ay) * rX === 0 &&
          (dx - ax) * rY - (dy - ay) * rX === 0
        ) {
          const tC = ((cx - ax) * rX + (cy - ay) * rY) / rLenSq;
          const tD = ((dx - ax) * rX + (dy - ay) * rY) / rLenSq;
          const low = Math.max(0, Math.min(tC, tD));
          const high = Math.min(1, Math.max(tC, tD));
          if (
            low < high &&
            (high - low) * Math.hypot(rX, rY) >= minCollinearOverlap
          ) {
            countFillPairCheck(1);
            return true;
          }
        }
      }
    }
  }

  // 2. Vertex-on-edge sweep (edges sorted by eMinX, vertices sorted by x).
  let vStart = 0;
  for (let p = 0; p < totalPoints; p += 1) {
    const i = eOrder[p];
    const minXi = eMinX[i];
    const maxXi = eMaxX[i];
    const minYi = eMinY[i];
    const maxYi = eMaxY[i];
    const ax = eAx[i];
    const ay = eAy[i];
    const bx = eBx[i];
    const by = eBy[i];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const baseI = eRing[i] * ringCount;
    while (vStart < totalPoints && eAx[vOrder[vStart]] < minXi) vStart += 1;
    for (let v = vStart; v < totalPoints; v += 1) {
      const k = vOrder[v];
      const px = eAx[k];
      if (px > maxXi) break;
      const py = eAy[k];
      if (py < minYi || py > maxYi) continue;
      if (neighbourMatrix !== undefined) {
        if (neighbourMatrix[baseI + eRing[k]] === 0) continue;
      }
      if ((px === ax && py === ay) || (px === bx && py === by)) continue;
      countFillPredicate();
      if (lenSq === 0) continue;
      if ((px - ax) * dy - (py - ay) * dx !== 0) continue;
      const t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
      if (t > 0 && t < 1) {
        countFillPairCheck(1);
        return true;
      }
    }
  }

  // No crossing found: charge the exact logical pair total of both passes.
  let logicalPairs = 0;
  for (let r = 0; r < ringCount; r += 1) {
    const pLen = rings[r].length;
    for (const other of neighbours[r]) {
      if (other === r && convex[r]) continue;
      const oLen = rings[other].length;
      logicalPairs += pLen * oLen;
      logicalPairs += other === r ? (pLen * (pLen - 1)) / 2 : pLen * oLen;
    }
  }
  if (logicalPairs > 0) countFillPairCheck(logicalPairs);
  return false;
}

/**
 * Every ring index whose bounds can overlap the given ring's, that ring
 * **included**.
 *
 * The list is built by a sweep rather than a double loop so the cost tracks what
 * overlaps instead of how many rings there are: a hundred glyph outlines that
 * never touch produce a hundred one-element lists. The sweep sorts by `minX` and
 * stops advancing the inner cursor as soon as one candidate starts past the
 * ring's own right edge.
 */
function overlappingRingPairs(bounds: readonly RingBounds[]): number[][] {
  const order = bounds.map((_, index) => index);
  order.sort((a, b) => bounds[a].minX - bounds[b].minX || a - b);
  const lists: number[][] = bounds.map((_, index) => [index]);
  for (const ring of order) {
    const mine = bounds[ring];
    for (const other of order) {
      countFillRingPairCheck();
      if (other === ring) continue;
      const box = bounds[other];
      if (box.minX > mine.maxX) break;
      if (
        box.maxX < mine.minX ||
        box.maxY < mine.minY ||
        box.minY > mine.maxY
      ) {
        continue;
      }
      lists[ring].push(other);
    }
  }
  return lists;
}

/**
 * Whether a ring is **convex**, and therefore necessarily simple.
 *
 * Two conditions, both exact: every non-collinear corner turns the same way, and
 * the ring's **turning number** is one. The second is what the first alone
 * cannot see. A regular pentagram turns the same way at every corner — that is
 * exactly what a star polygon is — but it winds the direction circle *twice*,
 * because its edges reach all the way round before closing. Reporting it convex
 * would let a self-crossing contour skip the arrangement pass that is the whole
 * point of this code, which is why both conditions are checked.
 *
 * The turning number is read as the winding number of the origin about the
 * polygon the edge directions form, which uses only comparisons and cross
 * products — no `Math.atan2`, so the answer is identical on every conforming
 * engine and the determinism tier is not quietly demoted.
 */
function isRingConvex(ring: readonly Point2D[]): boolean {
  const count = ring.length;
  if (count < 3) {
    return false;
  }
  let sign = 0;
  let winding = 0;
  for (let i = 0; i < count; i += 1) {
    countFillCorner();
    const a = ring[i];
    const b = ring[i + 1 === count ? 0 : i + 1];
    const c = ring[i + 2 >= count ? i + 2 - count : i + 2];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const nx = c.x - b.x;
    const ny = c.y - b.y;
    const cross = dx * ny - dy * nx;
    if (cross !== 0) {
      const turn = cross > 0 ? 1 : -1;
      if (sign === 0) {
        sign = turn;
      } else if (turn !== sign) {
        return false;
      }
    }
    const side = (nx - dx) * -dy - -dx * (ny - dy);
    if (dy <= 0) {
      if (ny > 0 && side > 0) winding += 1;
    } else if (ny <= 0 && side < 0) {
      winding -= 1;
    }
  }
  for (let i = 0; i < count; i += 1) countFillPredicate();
  return Math.abs(winding) === 1;
}

/**
 * Where `point` sits along the **open** segment `a → b`, or `undefined` when it
 * is not on it strictly between the ends.
 *
 * The cross product is compared to exactly zero rather than to a tolerance.
 * Both coordinates come from caller-supplied points or from an intersection the
 * same arithmetic computed, so an exact test asks "is this the same point",
 * while a tolerance would put a vertex on an edge it misses by a hair — the one
 * thing the face walk below cannot survive.
 */
function strictlyInside(
  point: Point2D,
  a: Point2D,
  b: Point2D,
): number | undefined {
  countFillPredicate();
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return undefined;
  }
  if ((point.x - a.x) * dy - (point.y - a.y) * dx !== 0) {
    return undefined;
  }
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  return t > 0 && t < 1 ? t : undefined;
}

/**
 * The proper crossing of two segments — one interior point on both — or
 * `undefined` when they miss, are parallel, or meet only at an end.
 *
 * An end is excluded because two edges sharing it already share that
 * arrangement vertex, so it needs no split; counting it would make every pair of
 * consecutive edges of one ring look like a crossing.
 */
/** Whether open parameter intervals of collinear segments `a→b` and `c→d` overlap. */
function collinearSegmentsOverlap(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
  minOverlapLength: number,
): boolean {
  const interval = collinearOverlapInterval(a, b, c, d);
  if (interval === undefined) {
    return false;
  }
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const length = Math.hypot(rX, rY);
  return (interval.high - interval.low) * length >= minOverlapLength;
}

/**
 * Interior split points where collinear segments `a→b` and `c→d` share a run.
 * Endpoints are not returned; they are already ring vertices.
 */
function collinearOverlapInterval(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
): { low: number; high: number; rX: number; rY: number } | undefined {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const lengthSquared = rX * rX + rY * rY;
  if (lengthSquared === 0) {
    return undefined;
  }
  countFillPredicate();
  if ((c.x - a.x) * rY - (c.y - a.y) * rX !== 0) {
    return undefined;
  }
  if ((d.x - a.x) * rY - (d.y - a.y) * rX !== 0) {
    return undefined;
  }
  const tC = ((c.x - a.x) * rX + (c.y - a.y) * rY) / lengthSquared;
  const tD = ((d.x - a.x) * rX + (d.y - a.y) * rY) / lengthSquared;
  const low = Math.max(0, Math.min(tC, tD));
  const high = Math.min(1, Math.max(tC, tD));
  if (!(low < high)) {
    return undefined;
  }
  return { low, high, rX, rY };
}

function properCrossing(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
  snap: number,
): Point2D | undefined {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const den = rX * sY - rY * sX;
  countFillPredicate();
  const denTol = Math.max(snap * 1e-9, 1e-20);
  if (Math.abs(den) <= denTol) {
    return undefined;
  }
  const t = ((c.x - a.x) * sY - (c.y - a.y) * sX) / den;
  const u = ((c.x - a.x) * rY - (c.y - a.y) * rX) / den;
  const margin = Math.max(snap * 1e-12, 1e-15);
  if (!(t > margin && t < 1 - margin && u > margin && u < 1 - margin)) {
    return undefined;
  }
  const x1 = a.x + t * rX;
  const y1 = a.y + t * rY;
  const x2 = c.x + u * sX;
  const y2 = c.y + u * sY;
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

/**
 * Fills rings whose edges cross or touch, as maximal simple regions.
 *
 * Y-bands measure the painted set: between consecutive event ordinates no two
 * edges cross, so each painted x-interval is an exact trapezoid. Those
 * trapezoids are not the output. Shared edges cancel, horizontal runs are
 * split at every vertex on that ordinate so a T-junction cannot hide an
 * internal edge, and the remaining cycles are the outlines and holes of the
 * fill. A probe for nesting is the midpoint of the first even-odd span of a
 * horizontal ray through the cycle, which lies in that cycle.
 */
function arrangementFill(
  rings: readonly (readonly Point2D[])[],
  fillRule: FillRule,
  ringWeights: readonly number[],
): PathFillRings[] {
  const tiles = scanlineTiles(rings, fillRule, ringWeights);
  const regions = dissolvePaintedTiles(tiles);
  return regionsAreClean(regions)
    ? regions
    : tileRingsFromSegments(scanlineTiles(rings, fillRule, ringWeights, true));
}

/**
 * The dissolved rings are what extruders consume. A hole that only touches its
 * outline, or a ring the ear clipper cannot cut into positive triangles, is
 * replaced by the convex tiles of that same fill — still the right area, and
 * still simple. The common contours (a pentagram, two squares) stay one ring.
 */
function regionsAreClean(regions: readonly PathFillRings[]): boolean {
  try {
    for (const region of regions) {
      const points = [region.outline, ...region.holes].flat();
      const indices = triangulatePolygon(region.outline, region.holes);
      for (let i = 0; i < indices.length; i += 3) {
        const a = points[indices[i]];
        const b = points[indices[i + 1]];
        const c = points[indices[i + 2]];
        const signed = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (!(signed > 0)) return false;
      }
    }
    return true;
  } catch (error) {
    if (error instanceof GeometryWorkLimitError) throw error;
    return false;
  }
}

interface TileSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly tile: number;
}

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Returns indices `0 .. count - 1` sorted in ascending order of `keys[i]`,
 * breaking ties by original index. Uses a 3-pass 11/11/10-bit radix sort on
 * the upper IEEE-754 word plus tie refinement on the lower word for large
 * arrays (all exact integer operations, §33 deterministic).
 */
function sortIndicesByFloat64(keys: Float64Array, count: number): Int32Array {
  let src = new Int32Array(count);
  for (let i = 0; i < count; i += 1) src[i] = i;
  if (count < 256 || !IS_LITTLE_ENDIAN) {
    src.sort((a, b) => keys[a] - keys[b] || a - b);
    return src;
  }
  const u32 = new Uint32Array(keys.buffer, keys.byteOffset, count * 2);
  const hi = new Uint32Array(count);
  const lo = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) {
    const h = u32[i * 2 + 1];
    const l = u32[i * 2];
    if ((h & 0x80000000) !== 0) {
      hi[i] = ~h >>> 0;
      lo[i] = ~l >>> 0;
    } else {
      hi[i] = (h ^ 0x80000000) >>> 0;
      lo[i] = l;
    }
  }
  let dst = new Int32Array(count);
  const counts = new Int32Array(2048);
  for (let pass = 0; pass < 3; pass += 1) {
    const shift = pass * 11;
    const mask = pass === 2 ? 1023 : 2047;
    const size = mask + 1;
    counts.fill(0, 0, size);
    for (let i = 0; i < count; i += 1)
      counts[(hi[src[i]] >>> shift) & mask] += 1;
    let sum = 0;
    for (let b = 0; b < size; b += 1) {
      const c = counts[b];
      counts[b] = sum;
      sum += c;
    }
    for (let i = 0; i < count; i += 1) {
      const idx = src[i];
      dst[counts[(hi[idx] >>> shift) & mask]++] = idx;
    }
    const tmp = src;
    src = dst;
    dst = tmp;
  }
  // Refine runs sharing identical upper 32 bits using the lower 32 bits.
  let runStart = 0;
  while (runStart < count) {
    const h = hi[src[runStart]];
    let runEnd = runStart + 1;
    while (runEnd < count && hi[src[runEnd]] === h) runEnd += 1;
    const runLen = runEnd - runStart;
    if (runLen > 1) {
      if (runLen <= 32) {
        for (let i = runStart + 1; i < runEnd; i += 1) {
          const idx = src[i];
          const l = lo[idx];
          let j = i - 1;
          while (j >= runStart && lo[src[j]] > l) {
            src[j + 1] = src[j];
            j -= 1;
          }
          src[j + 1] = idx;
        }
      } else {
        src.subarray(runStart, runEnd).sort((a, b) => lo[a] - lo[b] || a - b);
      }
    }
    runStart = runEnd;
  }
  return src;
}

/** Painted trapezoid boundaries, directed with the fill on the left. */
function scanlineTiles(
  rings: readonly (readonly Point2D[])[],
  fillRule: FillRule,
  ringWeights: readonly number[],
  solid = false,
): TileSegment[] {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let edgeCount = 0;
  let horizontalYsCount = 0;
  for (let index = 0; index < rings.length; index += 1) {
    const ring = rings[index];
    const rLen = ring.length;
    for (let i = 0; i < rLen; i += 1) {
      const a = ring[i];
      const b = ring[i + 1 === rLen ? 0 : i + 1];
      if (a.x < minX) minX = a.x;
      if (a.x > maxX) maxX = a.x;
      if (a.y < minY) minY = a.y;
      if (a.y > maxY) maxY = a.y;
      if (a.y !== b.y) edgeCount += 1;
      else horizontalYsCount += 1;
    }
  }
  if (edgeCount === 0) return [];

  const eAx = new Float64Array(edgeCount);
  const eAy = new Float64Array(edgeCount);
  const eBx = new Float64Array(edgeCount);
  const eBy = new Float64Array(edgeCount);
  const eDx = new Float64Array(edgeCount);
  const eDy = new Float64Array(edgeCount);
  const eMinX = new Float64Array(edgeCount);
  const eMaxX = new Float64Array(edgeCount);
  const eMinY = new Float64Array(edgeCount);
  const eMaxY = new Float64Array(edgeCount);
  const eDir = new Int32Array(edgeCount);
  const extraYs =
    horizontalYsCount > 0 ? new Float64Array(horizontalYsCount) : undefined;
  let extraYCount = 0;
  let eIdx = 0;
  for (let index = 0; index < rings.length; index += 1) {
    const ring = rings[index];
    const weight = ringWeights[index] ?? 1;
    const rLen = ring.length;
    for (let i = 0; i < rLen; i += 1) {
      const a = ring[i];
      const b = ring[i + 1 === rLen ? 0 : i + 1];
      if (a.y !== b.y) {
        const ax = a.x;
        const ay = a.y === 0 ? 0 : a.y;
        const bx = b.x;
        const by = b.y === 0 ? 0 : b.y;
        eAx[eIdx] = ax;
        eAy[eIdx] = ay;
        eBx[eIdx] = bx;
        eBy[eIdx] = by;
        eDx[eIdx] = bx - ax;
        eDy[eIdx] = by - ay;
        eMinX[eIdx] = ax < bx ? ax : bx;
        eMaxX[eIdx] = ax > bx ? ax : bx;
        eMinY[eIdx] = ay < by ? ay : by;
        eMaxY[eIdx] = ay > by ? ay : by;
        eDir[eIdx] = (by > ay ? 1 : -1) * weight;
        eIdx += 1;
      } else if (extraYs !== undefined) {
        extraYs[extraYCount++] = a.y === 0 ? 0 : a.y;
      }
    }
  }
  if (extraYs !== undefined && extraYCount > 1) extraYs.sort();

  const scale = Math.max(maxX - minX, maxY - minY, 1);
  const snap = Math.max(scale * 1e-9, 1e-12);

  // Charge the full logical pair budget in bulk (preserving MAXIMUM_FILL_WORK
  // and FillRingsWork.pairChecks parity), then find all crossings via a
  // sorted-minY sweep with 2D AABB pruning into flat typed arrays.
  countFillPairCheck((edgeCount * (edgeCount - 1)) / 2);

  const byLower = new Int32Array(edgeCount);
  const byUpper = new Int32Array(edgeCount);
  for (let i = 0; i < edgeCount; i += 1) {
    byLower[i] = i;
    byUpper[i] = i;
  }
  byLower.sort((a, b) => eMinY[a] - eMinY[b] || a - b);
  byUpper.sort((a, b) => eMaxY[a] - eMaxY[b] || a - b);

  // Many edges can span the same y range. Skip disjoint blocks without
  // changing the sweep order or the order of coincident crossings.
  const blockSize = 64;
  const blocks = Math.ceil(edgeCount / blockSize);
  const minXByBlock = new Float64Array(blocks).fill(Infinity);
  const maxXByBlock = new Float64Array(blocks).fill(-Infinity);
  for (let b = 0; b < edgeCount; b++) {
    const block = Math.floor(b / blockSize);
    const edge = byLower[b];
    minXByBlock[block] = Math.min(minXByBlock[block], eMinX[edge]);
    maxXByBlock[block] = Math.max(maxXByBlock[block], eMaxX[edge]);
  }

  let crossCap = edgeCount < 256 ? 256 : edgeCount * 2;
  let crossCount = 0;
  let crossY = new Float64Array(crossCap);
  let crossX = new Float64Array(crossCap);
  let crossI = new Int32Array(crossCap);
  let crossJ = new Int32Array(crossCap);

  for (let a = 0; a < edgeCount; a += 1) {
    const rawI = byLower[a];
    const maxYi = eMaxY[rawI];
    const minXi = eMinX[rawI];
    const maxXi = eMaxX[rawI];
    for (let b = a + 1; b < edgeCount; b += 1) {
      const rawJ = byLower[b];
      if (eMinY[rawJ] > maxYi) break;
      if (b % blockSize === 0) {
        const block = b / blockSize;
        if (maxXByBlock[block] < minXi || minXByBlock[block] > maxXi) {
          b += blockSize - 1;
          continue;
        }
      }
      if (eMaxX[rawJ] < minXi || eMinX[rawJ] > maxXi) continue;
      // Order by input edge index so den/t/u/x/y round identically regardless
      // of byLower ordering (§33).
      const i = rawI < rawJ ? rawI : rawJ;
      const j = rawI < rawJ ? rawJ : rawI;
      const ax1 = eAx[i];
      const ay1 = eAy[i];
      const rX = eDx[i];
      const rY = eDy[i];
      const sX = eDx[j];
      const sY = eDy[j];
      const den = rX * sY - rY * sX;
      if (den === 0) continue;
      const dAx = eAx[j] - ax1;
      const dAy = eAy[j] - ay1;
      const t = (dAx * sY - dAy * sX) / den;
      if (t < 0 || t > 1) continue;
      const u = (dAx * rY - dAy * rX) / den;
      if (u < 0 || u > 1) continue;
      if (crossCount === crossCap) {
        crossCap *= 2;
        const ny = new Float64Array(crossCap);
        ny.set(crossY);
        crossY = ny;
        const nx = new Float64Array(crossCap);
        nx.set(crossX);
        crossX = nx;
        const ni = new Int32Array(crossCap);
        ni.set(crossI);
        crossI = ni;
        const nj = new Int32Array(crossCap);
        nj.set(crossJ);
        crossJ = nj;
      }
      const cy = ay1 + t * rY;
      crossY[crossCount] = cy === 0 ? 0 : cy;
      crossX[crossCount] = ax1 + t * rX;
      crossI[crossCount] = i;
      crossJ[crossCount] = j;
      crossCount += 1;
    }
  }

  const crossOrder = sortIndicesByFloat64(crossY, crossCount);

  // Build deduplicated band ordinates via a linear merge of the sorted event
  // streams (eMinY[byLower], eMaxY[byUpper], crossY[crossOrder], extraYs).
  const bands: number[] = [];
  let li = 0;
  let ui = 0;
  let ci = 0;
  let ei = 0;
  while (
    li < edgeCount ||
    ui < edgeCount ||
    ci < crossCount ||
    ei < extraYCount
  ) {
    let nextY = Infinity;
    let source = 0;
    if (li < edgeCount) {
      const v = eMinY[byLower[li]];
      if (v < nextY) {
        nextY = v;
        source = 1;
      }
    }
    if (ui < edgeCount) {
      const v = eMaxY[byUpper[ui]];
      if (v < nextY) {
        nextY = v;
        source = 2;
      }
    }
    if (ci < crossCount) {
      const v = crossY[crossOrder[ci]];
      if (v < nextY) {
        nextY = v;
        source = 3;
      }
    }
    if (ei < extraYCount && extraYs !== undefined) {
      const v = extraYs[ei];
      if (v < nextY) {
        nextY = v;
        source = 4;
      }
    }
    if (source === 1) li += 1;
    else if (source === 2) ui += 1;
    else if (source === 3) ci += 1;
    else ei += 1;
    if (bands.length === 0 || nextY - bands[bands.length - 1] > snap) {
      bands.push(nextY);
    }
  }

  // Lazy O(1) pin lookup at any queryY: scans crossings within [queryY - snap,
  // queryY + snap] only when a band actually emits/updates spans (or when a
  // band is narrower than 4 * snap).
  const pinStamp = new Int32Array(edgeCount);
  const pinY = new Float64Array(edgeCount);
  const pinX = new Float64Array(edgeCount);
  let currentStamp = 0;
  let pinLowCursor = 0;

  const preparePinsAt = (queryY: number, monotonic: boolean): number => {
    currentStamp += 1;
    const stamp = currentStamp;
    const loBound = queryY - snap;
    const hiBound = queryY + snap;
    let start: number;
    if (monotonic) {
      while (
        pinLowCursor < crossCount &&
        crossY[crossOrder[pinLowCursor]] < loBound
      ) {
        pinLowCursor += 1;
      }
      start = pinLowCursor;
    } else {
      let lo = pinLowCursor;
      let hi = crossCount;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (crossY[crossOrder[mid]] < loBound) lo = mid + 1;
        else hi = mid;
      }
      start = lo;
    }
    for (let p = start; p < crossCount; p += 1) {
      const c = crossOrder[p];
      const cy = crossY[c];
      if (cy > hiBound) break;
      const cx = crossX[c];
      const i = crossI[c];
      if (pinStamp[i] !== stamp) {
        pinStamp[i] = stamp;
        pinY[i] = cy;
        pinX[i] = cx;
      }
      const j = crossJ[c];
      if (pinStamp[j] !== stamp) {
        pinStamp[j] = stamp;
        pinY[j] = cy;
        pinX[j] = cx;
      }
    }
    return stamp;
  };

  const xAtPrepared = (edge: number, y: number, stamp: number): number => {
    let bestY = Infinity;
    let bestX = 0;
    if (pinStamp[edge] === stamp) {
      bestY = pinY[edge];
      bestX = pinX[edge];
    }
    const ay = eAy[edge];
    if (Math.abs(ay - y) <= snap && ay < bestY) {
      bestY = ay;
      bestX = eAx[edge];
    }
    const by = eBy[edge];
    if (Math.abs(by - y) <= snap && by < bestY) {
      bestY = by;
      bestX = eBx[edge];
    }
    if (bestY !== Infinity) return bestX;
    return eAx[edge] + ((y - ay) * eDx[edge]) / eDy[edge];
  };

  const active = new Int32Array(edgeCount);
  let activeLen = 0;
  const activeX = new Float64Array(edgeCount);
  const place = new Int32Array(edgeCount).fill(-1);
  const leftWinding = new Int32Array(edgeCount);
  const isEvenOdd = fillRule === "even-odd";

  let cursor = 0;
  let endCursor = 0;
  let swapCursor = 0;
  let windingReady = false;
  const segments: TileSegment[] = [];
  const spans: Span[] = [];
  const open: Span[] = [];
  const nextLeft = new Int32Array(edgeCount);
  const nextRight = new Int32Array(edgeCount);

  const closeOpen = (y1: number, stamp: number): void => {
    for (let i = 0; i < open.length; i += 1) {
      const run = open[i];
      const xL1 = xAtPrepared(run.left, y1, stamp);
      const xR1 = xAtPrepared(run.right, y1, stamp);
      if (!solid) {
        spans.push({
          y0: run.y0,
          y1,
          xL0: run.xL0,
          xR0: run.xR0,
          xL1,
          xR1,
          left: run.left,
          right: run.right,
        });
      }
    }
    open.length = 0;
  };

  for (let k = 0; k + 1 < bands.length; k += 1) {
    const yLow = bands[k];
    const yHigh = bands[k + 1];
    const y = (yLow + yHigh) * 0.5;
    const narrowBand = yHigh - yLow <= 4 * snap;
    let midStamp = 0;

    let removed = false;
    while (endCursor < edgeCount && eMaxY[byUpper[endCursor]] <= y) {
      if (place[byUpper[endCursor]] >= 0) removed = true;
      endCursor += 1;
    }
    if (removed) {
      let write = 0;
      for (let i = 0; i < activeLen; i += 1) {
        const idx = active[i];
        if (eMaxY[idx] > y) {
          active[write] = idx;
          place[idx] = write;
          write += 1;
        } else {
          place[idx] = -1;
        }
      }
      activeLen = write;
    }

    let boundarySwap = false;
    let messy = false;
    while (swapCursor < crossCount && crossY[crossOrder[swapCursor]] <= y) {
      const c = crossOrder[swapCursor++];
      const ia = place[crossI[c]];
      const ib = place[crossJ[c]];
      if (ia < 0 || ib < 0) continue;
      const diff = ia - ib;
      if (diff !== 1 && diff !== -1) {
        messy = true;
      } else {
        const lo = ia < ib ? ia : ib;
        const leftEdge = active[lo];
        const rightEdge = active[lo + 1];
        let xL: number;
        let xR: number;
        if (!narrowBand) {
          xL =
            eAx[leftEdge] +
            ((y - eAy[leftEdge]) * eDx[leftEdge]) / eDy[leftEdge];
          xR =
            eAx[rightEdge] +
            ((y - eAy[rightEdge]) * eDx[rightEdge]) / eDy[rightEdge];
        } else {
          if (midStamp === 0) midStamp = preparePinsAt(y, false);
          xL = xAtPrepared(leftEdge, y, midStamp);
          xR = xAtPrepared(rightEdge, y, midStamp);
        }
        if (xL > xR) {
          let wasBoundary = false;
          if (windingReady) {
            const lwL = leftWinding[leftEdge];
            const lwR = leftWinding[rightEdge];
            const lwL1 = lwL + eDir[leftEdge];
            const lwR1 = lwR + eDir[rightEdge];
            wasBoundary = isEvenOdd
              ? ((lwL & 1) !== 0) !== ((lwL1 & 1) !== 0) ||
                ((lwR & 1) !== 0) !== ((lwR1 & 1) !== 0)
              : (lwL !== 0) !== (lwL1 !== 0) || (lwR !== 0) !== (lwR1 !== 0);
          }
          active[lo] = rightEdge;
          active[lo + 1] = leftEdge;
          place[rightEdge] = lo;
          place[leftEdge] = lo + 1;
          if (windingReady) {
            const winding = leftWinding[leftEdge];
            const rightDir = eDir[rightEdge];
            const newLeftWinding = winding + rightDir;
            leftWinding[rightEdge] = winding;
            leftWinding[leftEdge] = newLeftWinding;
            if (wasBoundary) {
              boundarySwap = true;
            } else {
              const afterLeft = newLeftWinding + eDir[leftEdge];
              const nowBoundary = isEvenOdd
                ? ((winding & 1) !== 0) !== ((newLeftWinding & 1) !== 0) ||
                  ((newLeftWinding & 1) !== 0) !== ((afterLeft & 1) !== 0)
                : (winding !== 0) !== (newLeftWinding !== 0) ||
                  (newLeftWinding !== 0) !== (afterLeft !== 0);
              if (nowBoundary) boundarySwap = true;
            }
          } else {
            boundarySwap = true;
          }
        }
      }
    }
    if (messy) {
      if (narrowBand && midStamp === 0) midStamp = preparePinsAt(y, false);
      for (let i = 0; i < activeLen; i += 1) {
        const idx = active[i];
        activeX[idx] = narrowBand
          ? xAtPrepared(idx, y, midStamp)
          : eAx[idx] + ((y - eAy[idx]) * eDx[idx]) / eDy[idx];
      }
      active
        .subarray(0, activeLen)
        .sort((a, b) => activeX[a] - activeX[b] || eDir[a] - eDir[b]);
      for (let i = 0; i < activeLen; i += 1) place[active[i]] = i;
    }

    let inserted = false;
    while (cursor < edgeCount) {
      const index = byLower[cursor];
      if (eMinY[index] > y) break;
      cursor += 1;
      if (eMaxY[index] <= y) continue;
      if (narrowBand && midStamp === 0) midStamp = preparePinsAt(y, false);
      const x = narrowBand
        ? xAtPrepared(index, y, midStamp)
        : eAx[index] + ((y - eAy[index]) * eDx[index]) / eDy[index];
      const dir = eDir[index];
      let lo = 0;
      let hi = activeLen;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const other = active[mid];
        const ox = narrowBand
          ? xAtPrepared(other, y, midStamp)
          : eAx[other] + ((y - eAy[other]) * eDx[other]) / eDy[other];
        const delta = ox - x;
        if (delta < 0 || (delta === 0 && eDir[other] <= dir)) lo = mid + 1;
        else hi = mid;
      }
      if (lo < activeLen) {
        active.copyWithin(lo + 1, lo, activeLen);
      }
      active[lo] = index;
      activeLen += 1;
      for (let i = lo; i < activeLen; i += 1) place[active[i]] = i;
      inserted = true;
    }

    if (removed || inserted || messy || boundarySwap || !windingReady) {
      let winding = 0;
      let painted = false;
      let from = -1;
      let nextLen = 0;
      for (let i = 0; i < activeLen; i += 1) {
        const hit = active[i];
        countFillBandEdge();
        leftWinding[hit] = winding;
        winding += eDir[hit];
        const now = isEvenOdd ? (winding & 1) !== 0 : winding !== 0;
        if (now === painted) continue;
        if (now) {
          from = hit;
          painted = true;
        } else if (from >= 0) {
          nextLeft[nextLen] = from;
          nextRight[nextLen] = hit;
          nextLen += 1;
          painted = false;
          from = -1;
        }
      }
      windingReady = true;
      let same = nextLen === open.length;
      for (let i = 0; same && i < nextLen; i += 1) {
        same = nextLeft[i] === open[i].left && nextRight[i] === open[i].right;
      }
      if (!same) {
        const lowStamp = preparePinsAt(yLow, true);
        if (!solid) closeOpen(yLow, lowStamp);
        else {
          for (let i = 0; i < open.length; i += 1) {
            const run = open[i];
            const xL1 = xAtPrepared(run.left, yLow, lowStamp);
            const xR1 = xAtPrepared(run.right, yLow, lowStamp);
            pushTile(
              segments,
              run.xL0,
              run.y0,
              run.xR0,
              run.y0,
              xR1,
              yLow,
              xL1,
              yLow,
            );
          }
          open.length = 0;
        }
        for (let i = 0; i < nextLen; i += 1) {
          const left = nextLeft[i];
          const right = nextRight[i];
          open.push({
            y0: yLow,
            y1: yLow,
            xL0: xAtPrepared(left, yLow, lowStamp),
            xR0: xAtPrepared(right, yLow, lowStamp),
            xL1: 0,
            xR1: 0,
            left,
            right,
          });
        }
      }
    }
  }
  const finalY = bands[bands.length - 1] ?? 0;
  if (open.length > 0) {
    const finalStamp = preparePinsAt(finalY, true);
    if (!solid) closeOpen(finalY, finalStamp);
    else {
      for (let i = 0; i < open.length; i += 1) {
        const run = open[i];
        const xL1 = xAtPrepared(run.left, finalY, finalStamp);
        const xR1 = xAtPrepared(run.right, finalY, finalStamp);
        pushTile(
          segments,
          run.xL0,
          run.y0,
          run.xR0,
          run.y0,
          xR1,
          finalY,
          xL1,
          finalY,
        );
      }
    }
  }
  if (!solid) emitSpanBoundary(segments, spans, snap);
  return segments;
}

interface Span {
  readonly y0: number;
  readonly y1: number;
  readonly xL0: number;
  readonly xR0: number;
  readonly xL1: number;
  readonly xR1: number;
  readonly left: number;
  readonly right: number;
}

/** Slanted paint-changes, plus horizontals only where the neighbour band is empty. */
function emitSpanBoundary(
  out: TileSegment[],
  spans: readonly Span[],
  snap: number,
): void {
  const key = (y: number): number => Math.round(y / snap);
  const byLow = new Map<number, Span[]>();
  const byHigh = new Map<number, Span[]>();
  let tile = out.length;
  const along = new Map<
    number,
    { y0: number; y1: number; x0: number; x1: number; down: boolean }[]
  >();
  const pushAlong = (
    edge: number,
    y0: number,
    x0: number,
    y1: number,
    x1: number,
    down: boolean,
  ): void => {
    const list = along.get(edge);
    const piece = { y0, y1, x0, x1, down };
    if (list === undefined) along.set(edge, [piece]);
    else list.push(piece);
  };
  for (const span of spans) {
    pushAlong(span.left, span.y1, span.xL1, span.y0, span.xL0, true);
    pushAlong(span.right, span.y0, span.xR0, span.y1, span.xR1, false);
    const low = byLow.get(key(span.y0));
    if (low === undefined) byLow.set(key(span.y0), [span]);
    else low.push(span);
    const high = byHigh.get(key(span.y1));
    if (high === undefined) byHigh.set(key(span.y1), [span]);
    else high.push(span);
  }
  for (const pieces of along.values()) {
    pieces.sort((a, b) => Math.max(b.y0, b.y1) - Math.max(a.y0, a.y1));
    let run = pieces[0];
    const flush = (): void => {
      if (Math.abs(run.y0 - run.y1) <= snap) return;
      out.push({ x1: run.x0, y1: run.y0, x2: run.x1, y2: run.y1, tile });
      tile += 1;
    };
    for (let i = 1; i < pieces.length; i += 1) {
      const piece = pieces[i];
      const runLow = Math.min(run.y0, run.y1);
      const pieceHigh = Math.max(piece.y0, piece.y1);
      if (piece.down === run.down && Math.abs(pieceHigh - runLow) <= snap) {
        const lowY = Math.min(piece.y0, piece.y1);
        const lowX = piece.y0 < piece.y1 ? piece.x0 : piece.x1;
        const highY = Math.max(run.y0, run.y1);
        const highX = run.y0 > run.y1 ? run.x0 : run.x1;
        run = run.down
          ? { y0: highY, x0: highX, y1: lowY, x1: lowX, down: true }
          : { y0: lowY, x0: lowX, y1: highY, x1: highX, down: false };
      } else {
        flush();
        run = piece;
      }
    }
    flush();
  }
  const ys = new Set<number>();
  for (const span of spans) {
    ys.add(span.y0);
    ys.add(span.y1);
  }
  const rangesAt = (
    list: readonly Span[] | undefined,
    y: number,
    atLow: boolean,
  ): [number, number][] => {
    if (list === undefined) return [];
    const ranges: [number, number][] = [];
    for (const span of list) {
      const a = atLow ? span.xL0 : span.xL1;
      const b = atLow ? span.xR0 : span.xR1;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      if (hi - lo > snap) ranges.push([lo, hi]);
    }
    return ranges;
  };
  for (const y of ys) {
    const above = rangesAt(byLow.get(key(y)), y, true);
    const below = rangesAt(byHigh.get(key(y)), y, false);
    const emit = (
      mine: [number, number][],
      other: [number, number][],
      leftToRight: boolean,
    ) => {
      if (mine.length === 0) return;
      if (other.length === 0) {
        for (const [lo, hi] of mine) {
          out.push(
            leftToRight
              ? { x1: lo, y1: y, x2: hi, y2: y, tile }
              : { x1: hi, y1: y, x2: lo, y2: y, tile },
          );
          tile += 1;
        }
        return;
      }
      let cuts: ReturnType<typeof indexRanges> | undefined;
      let cursor = 0;
      let previous = -Infinity;
      for (const [start, end] of mine) {
        // Adjacent bands often cover the same spans. While starts advance,
        // earlier cuts ending before this span remain irrelevant. If the
        // first possible cut consumes it, the ordered subtraction is done.
        // Keep the indexed walk for gaps, partial cuts and backtracking.
        if (start >= previous) {
          previous = start;
          while (cursor < other.length && other[cursor][1] <= start + snap)
            cursor += 1;
          const cut = other[cursor];
          if (
            cut &&
            cut[0] < end - snap &&
            cut[0] <= start + snap &&
            cut[1] >= end - snap
          )
            continue;
        }
        cuts ??= indexRanges(other);
        // The pieces stay in ascending order and apart, so one cut changes a
        // run of neighbours that a binary search finds.
        const pieces: [number, number][] = [[start, end]];
        for (const [cutLo, cutHi] of cuts.meeting(start, end, snap)) {
          let first = 0;
          for (let high = pieces.length; first < high;) {
            const middle = (first + high) >> 1;
            if (cutLo >= pieces[middle][1] - snap) first = middle + 1;
            else high = middle;
          }
          let last = first;
          const next: [number, number][] = [];
          for (; last < pieces.length; last += 1) {
            const [lo, hi] = pieces[last];
            if (cutHi <= lo + snap) break;
            if (cutLo > lo + snap) next.push([lo, cutLo]);
            if (cutHi < hi - snap) next.push([cutHi, hi]);
          }
          if (last > first) pieces.splice(first, last - first, ...next);
        }
        for (const [lo, hi] of pieces) {
          out.push(
            leftToRight
              ? { x1: lo, y1: y, x2: hi, y2: y, tile }
              : { x1: hi, y1: y, x2: lo, y2: y, tile },
          );
          tile += 1;
        }
      }
    };
    emit(below, above, false);
    emit(above, below, true);
  }
}

/**
 * Finds the ranges that reach into a span, so that a band with many spans does
 * not compare every span with every range.
 */
function indexRanges(ranges: readonly [number, number][]): {
  /** The ranges that overlap `start`…`end` by more than `snap`, in their given order. */
  meeting(start: number, end: number, snap: number): [number, number][];
} {
  const order = ranges.map((_, index) => index);
  order.sort((a, b) => ranges[a][0] - ranges[b][0] || a - b);
  // The highest end among the ranges up to each position.
  const reach: number[] = [];
  let highest = -Infinity;
  for (const index of order) {
    highest = Math.max(highest, ranges[index][1]);
    reach.push(highest);
  }
  return {
    meeting(start, end, snap) {
      let stop = 0;
      for (let high = order.length; stop < high;) {
        const middle = (stop + high) >> 1;
        if (ranges[order[middle]][0] < end - snap) stop = middle + 1;
        else high = middle;
      }
      let from = 0;
      for (let high = stop; from < high;) {
        const middle = (from + high) >> 1;
        if (reach[middle] > start + snap) high = middle;
        else from = middle + 1;
      }
      const found: number[] = [];
      for (let at = from; at < stop; at += 1) {
        if (ranges[order[at]][1] > start + snap) found.push(order[at]);
      }
      found.sort((a, b) => a - b);
      return found.map((index) => ranges[index]);
    },
  };
}

/** CCW boundary of a triangle or quad. Degenerate corners are skipped. */
function pushTile(out: TileSegment[], ...coords: number[]): void {
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < coords.length; i += 2) {
    const x = coords[i];
    const y = coords[i + 1];
    const last = points[points.length - 1];
    if (last !== undefined && last.x === x && last.y === y) continue;
    points.push({ x, y });
  }
  if (points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first.x === last.x && first.y === last.y) points.pop();
  }
  if (points.length < 3) return;
  const signed = doubleSignedArea(points);
  if (Math.abs(signed) < 1e-18) return;
  if (signed < 0) points.reverse();
  const tile = out.length;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    out.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, tile });
  }
}

interface DissolvedVertex {
  readonly x: number;
  readonly y: number;
}

/**
 * Cancels every edge two tiles traverse in opposite directions and chains
 * what remains into outlines (fill on the left) and holes.
 */
function dissolvePaintedTiles(
  segments: readonly TileSegment[],
): PathFillRings[] {
  if (segments.length === 0) return [];
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const segment of segments) {
    minX = Math.min(minX, segment.x1, segment.x2);
    minY = Math.min(minY, segment.y1, segment.y2);
    maxX = Math.max(maxX, segment.x1, segment.x2);
    maxY = Math.max(maxY, segment.y1, segment.y2);
  }
  const scale = Math.max(maxX - minX, maxY - minY, 1);
  const snap = Math.max(scale * 1e-9, 1e-12);
  const verts: DissolvedVertex[] = [];
  const indexOf = new Map<string, number>();
  const intern = (x: number, y: number): number => {
    const key = `${String(Math.round(x / snap))},${String(Math.round(y / snap))}`;
    const found = indexOf.get(key);
    if (found !== undefined) return found;
    const id = verts.length;
    verts.push({ x, y });
    indexOf.set(key, id);
    return id;
  };
  const raw: { a: number; b: number; tile: number }[] = [];
  for (const segment of segments) {
    countFillTileOp();
    const a = intern(segment.x1, segment.y1);
    const b = intern(segment.x2, segment.y2);
    if (a !== b) raw.push({ a, b, tile: segment.tile });
  }
  const byY = new Map<number, number[]>();
  for (let id = 0; id < verts.length; id += 1) {
    const key = Math.round(verts[id].y / snap);
    const list = byY.get(key);
    if (list === undefined) byY.set(key, [id]);
    else list.push(id);
  }
  for (const list of byY.values()) {
    list.sort((p, q) => verts[p].x - verts[q].x);
  }
  const directed: { a: number; b: number; tile: number }[] = [];
  for (const edge of raw) {
    countFillTileOp();
    const ay = verts[edge.a].y;
    const by = verts[edge.b].y;
    if (Math.abs(ay - by) > snap) {
      directed.push(edge);
      continue;
    }
    const list = byY.get(Math.round(ay / snap)) ?? [];
    const x0 = verts[edge.a].x;
    const x1 = verts[edge.b].x;
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    let left = 0;
    let right = list.length;
    while (left < right) {
      const mid = (left + right) >> 1;
      if (verts[list[mid]].x <= lo + snap) left = mid + 1;
      else right = mid;
    }
    let end = left;
    while (end < list.length && verts[list[end]].x < hi - snap) end += 1;
    const mids = list
      .slice(left, end)
      .filter((id) => id !== edge.a && id !== edge.b);
    if (x1 < x0) mids.reverse();
    const chain = [edge.a, ...mids, edge.b];
    for (let i = 0; i + 1 < chain.length; i += 1) {
      countFillTileOp();
      if (chain[i] !== chain[i + 1]) {
        directed.push({ a: chain[i], b: chain[i + 1], tile: edge.tile });
      }
    }
  }
  // Tiles that share an edge are one face. Only that face's boundary is
  // walked, so two regions that merely touch at a vertex cannot be stitched
  // into a single self-crossing ring.
  const parentOf = new Map<number, number>();
  const findTile = (tile: number): number => {
    let root = tile;
    while (parentOf.has(root)) root = parentOf.get(root) as number;
    let cursor = tile;
    while (cursor !== root) {
      const next = parentOf.get(cursor) as number;
      parentOf.set(cursor, root);
      cursor = next;
    }
    return root;
  };
  const uniteTiles = (left: number, right: number): void => {
    const a = findTile(left);
    const b = findTile(right);
    if (a !== b) parentOf.set(a, b);
  };
  const halves = new Map<string, { a: number; b: number; tile: number }[]>();
  for (const edge of directed) {
    const lo = edge.a < edge.b ? edge.a : edge.b;
    const hi = edge.a < edge.b ? edge.b : edge.a;
    const key = `${String(lo)},${String(hi)}`;
    const list = halves.get(key);
    if (list === undefined) halves.set(key, [edge]);
    else list.push(edge);
  }
  const boundaryEdges: { a: number; b: number; tile: number }[] = [];
  for (const list of halves.values()) {
    countFillTileOp();
    const pending = list.slice();
    for (let i = 0; i < pending.length; i += 1) {
      const edge = pending[i];
      if (edge === undefined) continue;
      for (let j = i + 1; j < pending.length; j += 1) {
        countFillTileOp();
        const other = pending[j];
        if (other !== undefined && other.a === edge.b && other.b === edge.a) {
          uniteTiles(edge.tile, other.tile);
          pending[i] = undefined as unknown as (typeof pending)[number];
          pending[j] = undefined as unknown as (typeof pending)[number];
          break;
        }
      }
    }
    for (const edge of pending) {
      if (edge !== undefined) boundaryEdges.push(edge);
    }
  }
  const boundary = new Map<number, { a: number; b: number }[]>([
    [0, boundaryEdges.map((edge) => ({ a: edge.a, b: edge.b }))],
  ]);
  const cycles: number[][] = [];
  for (const edges of boundary.values()) {
    const outgoing = new Map<number, number[]>();
    for (const edge of edges) {
      const list = outgoing.get(edge.a);
      if (list === undefined) outgoing.set(edge.a, [edge.b]);
      else list.push(edge.b);
    }
    for (const [start, firsts] of outgoing) {
      while (firsts.length > 0) {
        const cycle: number[] = [start];
        let prev = start;
        let current = firsts.pop() as number;
        const guard = verts.length + 2;
        let steps = 0;
        while (current !== start && steps < guard) {
          countFillTileOp();
          cycle.push(current);
          const next = takeNextEdge(prev, current, outgoing, verts) as number;
          prev = current;
          current = next;
          steps += 1;
        }
        if (current === start && cycle.length >= 3) {
          for (const simple of splitPinchedCycle(cycle)) cycles.push(simple);
        }
      }
    }
  }
  const loops: { ring: Point2D[]; area: number; inside: Point2D }[] = [];
  for (const cycle of cycles) {
    const ring: Point2D[] = [];
    for (const id of cycle) {
      const point = verts[id];
      const last = ring[ring.length - 1];
      if (last !== undefined && last.x === point.x && last.y === point.y)
        continue;
      ring.push({ x: point.x, y: point.y });
    }
    if (ring.length >= 2) {
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first.x === last.x && first.y === last.y) ring.pop();
    }
    const simplified = dropCollinearRing(ring);
    const area = simplified.length < 3 ? 0 : doubleSignedArea(simplified) / 2;
    if (simplified.length < 3 || Math.abs(area) < 1e-12) continue;
    loops.push({ ring: simplified, area, inside: interiorOfRing(simplified) });
  }
  loops.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  const parent = new Array<number>(loops.length).fill(-1);
  for (let i = 0; i < loops.length; i += 1) {
    let best = -1;
    let bestAbs = Infinity;
    const probe = loops[i].inside;
    for (let j = 0; j < i; j += 1) {
      countFillTileOp();
      const abs = Math.abs(loops[j].area);
      if (abs <= Math.abs(loops[i].area) || abs >= bestAbs) continue;
      if (pointInSimpleRing(loops[j].ring, probe.x, probe.y)) {
        best = j;
        bestAbs = abs;
      }
    }
    parent[i] = best;
  }
  const depthOf = (index: number): number => {
    let depth = 0;
    let cursor = parent[index];
    while (cursor >= 0) {
      depth += 1;
      cursor = parent[cursor];
    }
    return depth;
  };
  const regions: PathFillRings[] = [];
  const holeLists = new Map<number, Point2D[][]>();
  for (let i = 0; i < loops.length; i += 1) {
    if (depthOf(i) % 2 !== 0) continue;
    if (loops[i].area < 0) loops[i].ring.reverse();
    const holes: Point2D[][] = [];
    regions.push({ outline: loops[i].ring, holes });
    holeLists.set(i, holes);
  }
  for (let i = 0; i < loops.length; i += 1) {
    if (depthOf(i) % 2 !== 1) continue;
    if (loops[i].area > 0) loops[i].ring.reverse();
    let owner = parent[i];
    while (owner >= 0 && depthOf(owner) % 2 === 1) owner = parent[owner];
    holeLists.get(owner)?.push(loops[i].ring);
  }
  return regions;
}

/** Rebuilds convex tile rings from their boundary segments, in edge order. */
function tileRingsFromSegments(
  segments: readonly TileSegment[],
): PathFillRings[] {
  const byTile = new Map<number, Point2D[]>();
  for (const segment of segments) {
    countFillTileOp();
    let ring = byTile.get(segment.tile);
    if (ring === undefined) {
      ring = [{ x: segment.x1, y: segment.y1 }];
      byTile.set(segment.tile, ring);
    }
    ring.push({ x: segment.x2, y: segment.y2 });
  }
  const regions: PathFillRings[] = [];
  for (const ring of byTile.values()) {
    countFillTileOp();
    const last = ring[ring.length - 1];
    const first = ring[0];
    if (
      last !== undefined &&
      first !== undefined &&
      last.x === first.x &&
      last.y === first.y
    ) {
      ring.pop();
    }
    if (ring.length >= 3) regions.push({ outline: ring, holes: [] });
  }
  return regions;
}

/**
 * Splits a cycle that revisits a vertex into the simple loops meeting there.
 * A bowtie's lobes touch at the crossing and must stay two rings; a walk that
 * steps from one lobe into the other comes back through that vertex.
 */
function splitPinchedCycle(cycle: readonly number[]): number[][] {
  const loops: number[][] = [];
  const current: number[] = [];
  const at = new Map<number, number>();
  const visit = (vertex: number): void => {
    const previous = at.get(vertex);
    if (previous !== undefined) {
      const loop = current.slice(previous);
      if (loop.length >= 3) loops.push(loop);
      for (let i = current.length - 1; i > previous; i -= 1) {
        at.delete(current[i]);
        current.pop();
      }
      return;
    }
    at.set(vertex, current.length);
    current.push(vertex);
  };
  for (const vertex of cycle) visit(vertex);
  visit(cycle[0]);
  return loops;
}

/** Drops vertices that do not turn, so a straight run is one edge. */
function dropCollinearRing(ring: readonly Point2D[]): Point2D[] {
  if (ring.length < 4) return [...ring];
  const kept: Point2D[] = [];
  const count = ring.length;
  for (let i = 0; i < count; i += 1) {
    const previous = ring[(i + count - 1) % count];
    const current = ring[i];
    const next = ring[(i + 1) % count];
    const cross =
      (current.x - previous.x) * (next.y - current.y) -
      (current.y - previous.y) * (next.x - current.x);
    if (Math.abs(cross) > 1e-9) kept.push(current);
  }
  return kept.length >= 3 ? kept : [...ring];
}

/** Outgoing edge that keeps the filled side on the left of a CCW walk. */
function takeNextEdge(
  previous: number,
  at: number,
  outgoing: Map<number, number[]>,
  verts: readonly DissolvedVertex[],
): number | undefined {
  const options = outgoing.get(at);
  if (options === undefined || options.length === 0) return undefined;
  if (options.length === 1) return options.pop();
  const bx = verts[previous].x - verts[at].x;
  const by = verts[previous].y - verts[at].y;
  let best = 0;
  for (let i = 1; i < options.length; i += 1) {
    if (
      smallerClockwiseTurn(
        bx,
        by,
        verts[options[i]].x - verts[at].x,
        verts[options[i]].y - verts[at].y,
        verts[options[best]].x - verts[at].x,
        verts[options[best]].y - verts[at].y,
      )
    ) {
      best = i;
    }
  }
  return options.splice(best, 1)[0];
}

/**
 * Whether `v` turns clockwise off `back` by a smaller positive angle than `w`.
 * `+`, `-` and `*` only, so the choice does not depend on `Math.atan2` (§33).
 */
function smallerClockwiseTurn(
  bx: number,
  by: number,
  vx: number,
  vy: number,
  wx: number,
  wy: number,
): boolean {
  const vDot = vx * bx + vy * by;
  const vCross = bx * vy - by * vx;
  const wDot = wx * bx + wy * by;
  const wCross = bx * wy - by * wx;
  const rank = (cross: number, dot: number): number =>
    cross < 0 ? 0 : cross > 0 ? 2 : dot < 0 ? 1 : 3;
  const vRank = rank(vCross, vDot);
  const wRank = rank(wCross, wDot);
  if (vRank !== wRank) return vRank < wRank;
  return vDot * wCross - vCross * wDot < 0;
}

/** A point strictly inside a simple ring: midpoint of the first ray span. */
function interiorOfRing(ring: readonly Point2D[]): Point2D {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of ring) {
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const samples = [0.5, 0.37, 0.63, 0.25, 0.75];
  for (const fraction of samples) {
    const y = minY + (maxY - minY) * fraction;
    const xs: number[] = [];
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (a.y > y === b.y > y) continue;
      xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    xs.sort((a, b) => a - b);
    if (xs.length >= 2 && xs[1] > xs[0]) {
      return { x: (xs[0] + xs[1]) / 2, y };
    }
  }
  const first = ring[0];
  return { x: first.x, y: first.y };
}

/** Even-odd point-in-polygon for a simple ring. */
function pointInSimpleRing(
  ring: readonly Point2D[],
  x: number,
  y: number,
): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (
      a.y > y !== b.y > y &&
      x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** Whether the fill rule paints a winding number (§51). */
function paints(winding: number, fillRule: FillRule): boolean {
  return fillRule === "even-odd" ? (winding & 1) !== 0 : winding !== 0;
}

/** One flattened subpath. */
interface FlatSubpath {
  readonly points: Point2D[];
  readonly closed: boolean;
}

/** Flattens every subpath of a command list. */
function flattenSubpaths(
  commands: readonly PathCommand[],
  tolerance: number,
): FlatSubpath[] {
  const toleranceSquared = tolerance * tolerance;
  const subpaths: FlatSubpath[] = [];
  let points: Point2D[] = [];
  let open = false;
  let currentX = 0;
  let currentY = 0;
  let startX = 0;
  let startY = 0;

  let remaining = MAXIMUM_FLATTENED_POINTS;
  const emit = (x: number, y: number): void => {
    const last = points[points.length - 1];
    if (last !== undefined && last.x === x && last.y === y) {
      return;
    }
    remaining -= 1;
    if (remaining < 0) {
      throw new RangeError(
        `Path flattening emits more than ${String(MAXIMUM_FLATTENED_POINTS)} points ` +
          `at tolerance ${String(tolerance)}; pass a larger tolerance (§85).`,
      );
    }
    points.push({ x, y });
  };

  const finish = (closed: boolean): void => {
    if (!open) {
      return;
    }
    if (closed && points.length > 1) {
      const first = points[0];
      const last = points[points.length - 1];
      if (first.x === last.x && first.y === last.y) {
        points.pop();
      }
    }
    subpaths.push({ points, closed });
    points = [];
    open = false;
  };

  const ensureOpen = (): void => {
    if (!open) {
      points = [{ x: currentX, y: currentY }];
      startX = currentX;
      startY = currentY;
      open = true;
    }
  };

  for (const command of commands) {
    countFillPoint();
    switch (command.kind) {
      case "move":
        finish(false);
        points = [{ x: command.x, y: command.y }];
        open = true;
        currentX = command.x;
        currentY = command.y;
        startX = command.x;
        startY = command.y;
        break;
      case "line":
        ensureOpen();
        emit(command.x, command.y);
        currentX = command.x;
        currentY = command.y;
        break;
      case "quadratic":
        ensureOpen();
        flattenQuadratic(
          currentX,
          currentY,
          command.controlX,
          command.controlY,
          command.x,
          command.y,
          toleranceSquared,
          0,
          emit,
        );
        currentX = command.x;
        currentY = command.y;
        break;
      case "cubic":
        ensureOpen();
        flattenCubic(
          currentX,
          currentY,
          command.control1X,
          command.control1Y,
          command.control2X,
          command.control2Y,
          command.x,
          command.y,
          toleranceSquared,
          0,
          emit,
        );
        currentX = command.x;
        currentY = command.y;
        break;
      case "arc": {
        ensureOpen();
        const end = flattenArc(command, tolerance, emit);
        currentX = end.x;
        currentY = end.y;
        break;
      }
      case "close":
        finish(true);
        currentX = startX;
        currentY = startY;
        break;
    }
  }
  finish(false);
  return subpaths;
}

/**
 * Emits a quadratic Bézier as line segment endpoints, splitting at `t = ½`
 * until flat.
 *
 * A quadratic's greatest distance from its chord is half the control point's:
 * `|cross| / (2 · |chord|)`, so the flatness test is
 * `cross² ≤ 4 · tolerance² · |chord|²` — exact, no square roots. A chord
 * shorter than the tolerance (a curve that returns to where it started) makes
 * the ratio meaningless, so the arm is compared directly instead.
 */
function flattenQuadratic(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  toleranceSquared: number,
  depth: number,
  emit: (x: number, y: number) => void,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const chordSquared = dx * dx + dy * dy;
  let flat: boolean;
  if (chordSquared <= toleranceSquared) {
    flat = squaredDistance(x0, y0, cx, cy) <= 4 * toleranceSquared;
  } else {
    const cross = (cx - x0) * dy - (cy - y0) * dx;
    flat = cross * cross <= 4 * toleranceSquared * chordSquared;
  }
  if (flat || depth >= MAX_SUBDIVISION_DEPTH) {
    emit(x1, y1);
    return;
  }
  const ax = (x0 + cx) * 0.5;
  const ay = (y0 + cy) * 0.5;
  const bx = (cx + x1) * 0.5;
  const by = (cy + y1) * 0.5;
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  flattenQuadratic(x0, y0, ax, ay, mx, my, toleranceSquared, depth + 1, emit);
  flattenQuadratic(mx, my, bx, by, x1, y1, toleranceSquared, depth + 1, emit);
}

/**
 * Emits a cubic Bézier as line segment endpoints, splitting at `t = ½` until
 * flat.
 *
 * The flatness test is the classic one: with `d₁` and `d₂` the perpendicular
 * distances of the two control points from the chord, the curve stays within
 * `¾ · max(d₁, d₂)` of that chord, so `(d₁ + d₂)² ≤ tolerance² · |chord|²`
 * bounds the deviation by `¾ · tolerance` — conservative on purpose, and built
 * from cross products so nothing is approximated.
 */
function flattenCubic(
  x0: number,
  y0: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x1: number,
  y1: number,
  toleranceSquared: number,
  depth: number,
  emit: (x: number, y: number) => void,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const chordSquared = dx * dx + dy * dy;
  let flat: boolean;
  if (chordSquared <= toleranceSquared) {
    flat =
      squaredDistance(x0, y0, c1x, c1y) <= toleranceSquared &&
      squaredDistance(x0, y0, c2x, c2y) <= toleranceSquared;
  } else {
    const cross1 = (c1x - x1) * dy - (c1y - y1) * dx;
    const cross2 = (c2x - x1) * dy - (c2y - y1) * dx;
    const sum = Math.abs(cross1) + Math.abs(cross2);
    flat = sum * sum <= toleranceSquared * chordSquared;
  }
  if (flat || depth >= MAX_SUBDIVISION_DEPTH) {
    emit(x1, y1);
    return;
  }
  const ax = (x0 + c1x) * 0.5;
  const ay = (y0 + c1y) * 0.5;
  const bx = (c1x + c2x) * 0.5;
  const by = (c1y + c2y) * 0.5;
  const cx = (c2x + x1) * 0.5;
  const cy = (c2y + y1) * 0.5;
  const dx1 = (ax + bx) * 0.5;
  const dy1 = (ay + by) * 0.5;
  const ex = (bx + cx) * 0.5;
  const ey = (by + cy) * 0.5;
  const mx = (dx1 + ex) * 0.5;
  const my = (dy1 + ey) * 0.5;
  flattenCubic(
    x0,
    y0,
    ax,
    ay,
    dx1,
    dy1,
    mx,
    my,
    toleranceSquared,
    depth + 1,
    emit,
  );
  flattenCubic(
    mx,
    my,
    ex,
    ey,
    cx,
    cy,
    x1,
    y1,
    toleranceSquared,
    depth + 1,
    emit,
  );
}

/**
 * Emits an arc as line segment endpoints at a uniform angular step, and returns
 * its end point.
 *
 * The step comes from the sagitta: a chord subtending `φ` on a circle of radius
 * `r` bulges `r(1 − cos(φ/2))` from the curve, so `φ = 2·acos(1 − tolerance/r)`
 * is the largest step within tolerance, with the larger semi-axis standing in
 * for `r` on an ellipse (conservative). The step is additionally capped at a
 * third of a turn so a full circle never degenerates into a line or a triangle,
 * and a tolerance larger than the arc itself still yields one chord.
 *
 * **Same-runtime tier (§33)**, unavoidably: `Math.acos` decides the sample
 * *count* and `Math.cos`/`Math.sin` produce the sample *values*, and ECMA-262
 * leaves all three implementation-approximated. This is the one place in the
 * module where two conforming engines are allowed to disagree.
 *
 * The arc's first point is emitted like any other, which is what materializes
 * the implicit straight segment from the current point when they differ — and
 * which the emitter's duplicate check removes when they do not.
 */
function flattenArc(
  command: PathArcCommand,
  tolerance: number,
  emit: (x: number, y: number) => void,
): Point2D {
  const radius = Math.max(command.radiusX, command.radiusY);
  const ratio = 1 - tolerance / radius;
  const step =
    ratio <= -1
      ? TAU / 3
      : Math.min(TAU / 3, 2 * Math.acos(Math.min(ratio, 1)));
  const count = Math.min(
    MAX_ARC_SEGMENTS,
    Math.max(1, Math.ceil(Math.abs(command.deltaAngle) / step)),
  );
  const first = arcPoint(command, command.startAngle);
  const fullTurn = Math.abs(command.deltaAngle) === TAU;
  emit(first.x, first.y);
  let last = first;
  for (let i = 1; i <= count; i += 1) {
    // A full turn ends where it started — analytically, not numerically:
    // `cos(θ + 2π)` is not `cos θ` in floating point, and a circle whose last
    // sample missed its first by an ulp is a ring with a spike in it. Reusing
    // the first point is the exact answer, not an epsilon.
    last =
      fullTurn && i === count
        ? first
        : arcPoint(
            command,
            command.startAngle + command.deltaAngle * (i / count),
          );
    emit(last.x, last.y);
  }
  return last;
}

// ---------------------------------------------------------------------------
// Measurement
// ---------------------------------------------------------------------------

/** One edge of a flattened path, with its position along the whole path. */
interface PathEdge {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  /** Length of this edge in world units; always greater than zero. */
  readonly length: number;
  /** Arc length from the start of the path to this edge's first point. */
  readonly start: number;
}

/** A flattened path reduced to what the measuring operations need. */
interface SampledPath {
  readonly edges: readonly PathEdge[];
  readonly total: number;
}

/**
 * Flattens a command list into measurable edges.
 *
 * Closing segments of closed subpaths are materialized (they are part of the
 * path's length); the jump from one subpath to the next is not (it is not).
 * Zero-length edges cannot occur — the flattener never emits two equal points
 * in a row, and a closed ring's duplicate final point is dropped — which is
 * what lets every consumer divide by an edge length without a guard.
 */
function samplePath(
  commands: readonly PathCommand[],
  tolerance: number,
): SampledPath {
  const edges: PathEdge[] = [];
  let total = 0;
  for (const subpath of flattenSubpaths(commands, tolerance)) {
    const points = subpath.points;
    const last = subpath.closed ? points.length : points.length - 1;
    for (let i = 0; i < last; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const length = Math.sqrt(squaredDistance(a.x, a.y, b.x, b.y));
      edges.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, length, start: total });
      total += length;
    }
  }
  return { edges, total };
}

/** One indexed section of a PathStrokeSegments mesh (§52). */
export interface PathStrokeSegment {
  /** Stable zero-based ID in drawing order. Moves do not draw. */
  readonly id: number;
  /** Vector source of this section. A close runs back to the subpath start. */
  readonly command: PathSegmentCommand | PathCloseCommand;
  /** Owned by the parent. Attach once, even when subsequent edits resize the mesh. */
  readonly geometry: BufferGeometry;
}

interface StrokeSection extends PathStrokeSegment {
  command: PathSegmentCommand | PathCloseCommand;
  cursor: PathCursor;
  follows: boolean;
}

/**
 * Editable snapshot of a path as solid, round-joined, round-capped strokes.
 * Draw each segment's geometry with the same opaque material. Round caps
 * overlap at shared endpoints to form the join. Translucency, continuous
 * dashes and fills need whole-path tessellation.
 *
 * Each drawn command, including a closing edge, gets one ID. Editing a line
 * or Bézier endpoint invalidates its own section and at most its immediate
 * successor. Moves and closes interrupt this dependency. Dispose the snapshot
 * once its meshes leave the scene.
 */
export class PathStrokeSegments {
  readonly #parts: StrokeSection[] = [];
  readonly #width: number;
  readonly #tolerance: number;
  #disposed = false;

  constructor(
    path: Path,
    width: number,
    tolerance = DEFAULT_FLATTEN_TOLERANCE,
  ) {
    this.#width = requirePositive("stroke width", width);
    this.#tolerance = requirePositive("stroke tolerance", tolerance);
    const cursor = newCursor();
    let follows = false;
    try {
      for (const command of path.commands) {
        if (command.kind !== "move") {
          const geometry = new BufferGeometry(this.#build(cursor, command));
          this.#parts.push({
            id: this.#parts.length,
            geometry,
            cursor: { ...cursor },
            command,
            follows,
          });
        }
        // Match flattenArc's exact full-turn endpoint. Evaluating sin(2π)
        // again would turn the empty closing edge into a round-capped dot.
        if (command.kind === "arc" && Math.abs(command.deltaAngle) === TAU) {
          const first = arcPoint(command, command.startAngle);
          cursor.x = first.x;
          cursor.y = first.y;
        } else {
          advance(command, cursor);
        }
        follows = command.kind !== "move" && command.kind !== "close";
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** Sections in drawing order, indexed by ID. */
  get segments(): readonly PathStrokeSegment[] {
    return this.#parts;
  }

  /** Move a line or Bézier endpoint in local space, preserving control points. */
  setEndpoint(id: number, x: number, y: number): void {
    if (this.#disposed) throw new Error("PathStrokeSegments is disposed.");
    const part = this.#parts[id];
    if (!Number.isInteger(id) || !part)
      throw new RangeError("Unknown stroke segment.");
    const command = part.command;
    if (command.kind === "arc" || command.kind === "close")
      throw new RangeError(
        "Only line and Bézier segments have explicit endpoints.",
      );
    requireFinite("x", x);
    requireFinite("y", y);
    if (command.x === x && command.y === y) return;
    const replacement = { ...command, x, y };
    const updates = [
      {
        part,
        cursor: part.cursor,
        command: replacement as PathStrokeSegment["command"],
      },
    ];
    const next = this.#parts[id + 1];
    if (next?.follows)
      updates.push({
        part: next,
        cursor: { ...next.cursor, x, y },
        command: next.command,
      });
    const meshes = updates.map((update) =>
      this.#build(update.cursor, update.command),
    );
    for (const [i, update] of updates.entries()) {
      const geometry = update.part.geometry;
      // An empty index stream is valid for both old and new counts.
      geometry.indices = new Uint16Array(0);
      geometry.positions = meshes[i].positions;
      geometry.indices = meshes[i].indices;
      update.part.command = update.command;
      update.part.cursor = update.cursor;
    }
  }

  /** Release all owned segment geometry. */
  dispose(): void {
    for (const part of this.#parts) part.geometry.dispose();
    this.#disposed = true;
  }

  #build(cursor: PathCursor, command: PathStrokeSegment["command"]) {
    const move: PathMoveCommand = { kind: "move", x: cursor.x, y: cursor.y };
    const edge: PathSegmentCommand =
      command.kind === "close"
        ? { kind: "line", x: cursor.startX, y: cursor.startY }
        : command;
    const lines = flattenSubpaths([move, edge], this.#tolerance);
    const mesh = expandStroke(lines, {
      width: this.#width,
      tolerance: this.#tolerance,
      lineCap: "round",
      lineJoin: "round",
    });
    const positions = new Float32Array(mesh.positions.length * 3);
    for (const [i, p] of mesh.positions.entries()) {
      positions[3 * i] = p.x;
      positions[3 * i + 1] = p.y;
      if (
        !Number.isFinite(positions[3 * i]) ||
        !Number.isFinite(positions[3 * i + 1])
      )
        throw new RangeError("Stroke position outside float32 range.");
    }
    return { positions, indices: mesh.indices };
  }
}
