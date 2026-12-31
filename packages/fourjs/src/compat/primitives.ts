import {
  BufferGeometry as NativeGeometry,
  expandDrawIndices,
} from "@fourjs/geometry";
import {
  PrimitivePickGeometry,
  type PickHit,
  type PickPrimitiveKind,
} from "@fourjs/input";
import type {
  UnlitMaterial,
  NodeMaterial,
  PointMaterial,
  ShaderPointMaterial,
} from "@fourjs/materials";
import type {
  LineBasicNodeMaterial,
  PointsNodeMaterial,
} from "./node-primitives.js";
import { Mesh as NativeMesh, PointCloud } from "@fourjs/render";
import { resolveWorldTransform } from "@fourjs/scene";
import { threeLineDashes } from "../three-line-dashes.js";
import { threePrimitiveSources } from "../three-instance-sources.js";
import { BufferAttribute, BufferGeometry } from "./geometry.js";
import { reference, type ResourceTables } from "./json-resources.js";
import { Vector3, type Frustum } from "./math.js";
import { Object3D } from "./object3d.js";
import {
  LineBasicMaterial,
  LineDashedMaterial,
  PointsMaterial,
} from "./primitive-materials.js";
import type { Intersection, Raycaster } from "./raycaster.js";

type LineSurface = LineBasicMaterial | LineBasicNodeMaterial;
type PointSurface = PointsMaterial | PointsNodeMaterial;
type Draw =
  | NativeMesh<UnlitMaterial | NodeMaterial>
  | PointCloud<PointMaterial | ShaderPointMaterial>;

/** Read a safe range before expanding indices or allocating an export view. */
export function primitiveRange(source: NativeGeometry) {
  const { start, count } = source.drawRange;
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !(count === Infinity || (Number.isSafeInteger(count) && count >= 0))
  )
    throw new RangeError("Invalid primitive draw range.");
  return source.drawRange;
}

/** Expand the authored draw range before either painting dashes or exporting logical edges. */
export function lineIndices(source: NativeGeometry, kind: PickPrimitiveKind) {
  const { start, count } = source.drawRange;
  const total = source.indices?.length ?? source.vertexCount;
  let size = Math.min(count, Math.max(0, total - start));
  if (kind === "line-segments") size -= size % 2;
  const Index = source.vertexCount <= 65536 ? Uint16Array : Uint32Array;
  const input =
    source.indices?.subarray(start, start + size) ??
    new Index(size).map((_, i) => start + i);
  const indices =
    kind === "line-loop" || kind === "line-strip"
      ? expandDrawIndices(kind, source.vertexCount, input)
      : input;
  return { indices, size };
}

// Derived topology belongs to a draw, not the authored buffer. In particular,
// a single geometry can back a mesh, an open line and a closed loop at once.
abstract class Primitive<
  G extends BufferGeometry,
  M extends LineSurface | PointSurface,
> extends Object3D {
  declare readonly native: Draw;
  protected abstract readonly kind: PickPrimitiveKind;
  #source?: NativeGeometry;
  #version = -1;
  #start = 0;
  #count = 0;
  #pattern = "";
  constructor(
    public geometry: G,
    public material: M,
    draw: Draw,
  ) {
    super(draw);
  }
  /** Synchronize authored buffers and render state before building the native draw list. */
  syncResources(): void {
    const draw = this.native;
    draw.material = this.material.native;
    draw.frustumCulled = this.frustumCulled;
    draw.castShadow = this.castShadow;
    draw.receiveShadow = this.receiveShadow;
    draw.renderOrder = this.renderOrder;
    const source = this.geometry.native;
    const { start, count } = primitiveRange(source);
    const dashed =
      this.material instanceof LineDashedMaterial ? this.material : undefined;
    const pattern = dashed
      ? ([dashed.dashSize, dashed.gapSize, dashed.scale] as const)
      : undefined;
    const shader = draw.material.kind === "node";
    if (
      !(draw instanceof PointCloud) &&
      draw.material.kind === "node" &&
      draw.material.reflection.customAttributes?.some(
        (a) => a.name === "lineDistance",
      ) &&
      source.vertexCount &&
      !source.getAttribute("lineDistance")
    )
      throw new Error(
        "LineDashedNodeMaterial requires lineDistance. Call computeLineDistances() before rendering.",
      );
    const key = shader ? "node" : (pattern?.join("/") ?? "");
    if (
      source === this.#source &&
      this.#version === source.version &&
      this.#start === start &&
      this.#count === count &&
      this.#pattern === key
    )
      return;
    if (draw instanceof PointCloud) {
      // PointCloud owns a view cache but borrows this input. Invalidate its
      // quads by updating the streams in dependency order, including resizes.
      const target = draw.source;
      for (const [name] of target.attributes?.entries() ?? [])
        target.deleteAttribute(name);
      target.indices = undefined;
      target.colors = undefined;
      target.positions = source.positions;
      target.colors = source.colors;
      target.indices = source.indices;
      if (shader)
        for (const [name, attribute] of source.attributes?.entries() ?? [])
          target.setAttribute(name, attribute);
      target.setDrawRange(start, count);
    } else {
      const { indices, size } = lineIndices(source, this.kind);
      const view =
        (pattern && threeLineDashes(source, indices, pattern)) ??
        new NativeGeometry({
          mode: "lines",
          positions: source.positions,
          indices,
          colors: source.colors,
          uvs: source.uvs,
          uvs1: source.uvs1,
          normals: source.normals,
          tangents: source.tangents,
        });
      if (shader)
        for (const [name, attribute] of source.attributes?.entries() ?? [])
          view.setAttribute(name, attribute);
      threePrimitiveSources.set(view, {
        geometry: source,
        kind: this.kind,
        start,
        count: size,
      });
      draw.geometry.dispose();
      draw.geometry = view;
    }
    this.#source = source;
    this.#version = source.version;
    this.#start = start;
    this.#count = count;
    this.#pattern = key;
  }

  /** Release generated streams and point-view caches, leaving shared inputs alive. */
  dispose(): void {
    if (this.native instanceof PointCloud) this.native.source.dispose();
    else this.native.geometry.dispose();
    this.native.dispose();
    this.#source = undefined;
  }
  override intersectsFrustum(frustum: Frustum): boolean {
    return frustum.intersectsObject(this);
  }
  /** Pick authored segments, including gaps, and retain the original vertex or edge index. */
  override raycast(raycaster: Raycaster, intersections: Intersection[]): void {
    const geometry = this.geometry.native;
    const { origin, direction } = raycaster.ray;
    if (!geometry.vertexCount || !direction.lengthSq()) return;
    const points = this.kind === "points";
    const primitive = new PrimitivePickGeometry(this.kind, geometry, {
      threshold: (points ? raycaster.params.Points : raycaster.params.Line)
        .threshold,
      near: raycaster.near,
      far: raycaster.far,
    });
    const bounds = geometry.computeBounds();
    const hits: PickHit[] = [];
    primitive.intersect(
      { node: this.native, boundsMin: bounds.min, boundsMax: bounds.max },
      resolveWorldTransform(this.native),
      origin,
      direction.clone().normalize(),
      hits,
      0,
    );
    for (const hit of hits)
      intersections.push({
        object: this,
        distance: hit.distance,
        point: new Vector3().copy(hit.point),
        index: hit.primitive!.index,
        ...(points && { distanceToRay: hit.primitive!.distanceToRay }),
      });
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ): void {
    object.geometry = reference(tables, "geometries", this.geometry);
    object.material = reference(tables, "materials", this.material);
  }
  override copy(source: Primitive<G, M>, recursive = true): this {
    super.copy(source, recursive);
    this.geometry = source.geometry;
    this.material = source.material;
    return this;
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new (
      geometry: G,
      material: M,
    ) => this;
    return new Constructor(this.geometry, this.material).copy(this, recursive);
  }
}

/** Connected line strip. Indices, when present, define the vertex order. */
export class Line<
  G extends BufferGeometry = BufferGeometry,
  M extends LineSurface = LineBasicMaterial,
> extends Primitive<G, M> {
  readonly isLine = true;
  override type = "Line";
  protected override readonly kind: PickPrimitiveKind = "line-strip";
  declare readonly native: NativeMesh<M["native"]>;
  constructor(
    geometry: G = new BufferGeometry() as G,
    material: M = new LineBasicMaterial() as M,
  ) {
    const surface = material.native;
    super(
      geometry,
      material,
      new NativeMesh(
        new NativeGeometry({ mode: "lines", positions: new Float32Array() }),
        surface,
      ),
    );
  }
  /** Accumulate path length on a non-indexed line. For disjoint segments, skip the gap between pairs. */
  computeLineDistances(): this {
    const attr = this.geometry.getAttribute("position");
    if (!attr || this.geometry.index) return this;
    const values = new Float32Array(attr.count);
    const a = new Vector3(),
      b = new Vector3();
    let length = 0;
    for (let i = 1; i < attr.count; i++) {
      if (this.kind !== "line-segments" || i % 2 === 1)
        length += a
          .fromBufferAttribute(attr, i - 1)
          .distanceTo(b.fromBufferAttribute(attr, i));
      values[i] = length;
    }
    this.geometry.setAttribute("lineDistance", new BufferAttribute(values, 1));
    return this;
  }
}

/** A strip with a final edge from the last vertex back to the first. */
export class LineLoop<
  G extends BufferGeometry = BufferGeometry,
  M extends LineSurface = LineBasicMaterial,
> extends Line<G, M> {
  readonly isLineLoop = true;
  override type = "LineLoop";
  protected override readonly kind: PickPrimitiveKind = "line-loop";
}

/** Independent pairs of line endpoints. An unmatched final vertex is ignored. */
export class LineSegments<
  G extends BufferGeometry = BufferGeometry,
  M extends LineSurface = LineBasicMaterial,
> extends Line<G, M> {
  readonly isLineSegments = true;
  override type = "LineSegments";
  protected override readonly kind: PickPrimitiveKind = "line-segments";
}

/** Camera-facing point sprites backed by native PointCloud draws. */
export class Points<
  G extends BufferGeometry = BufferGeometry,
  M extends PointSurface = PointsMaterial,
> extends Primitive<G, M> {
  readonly isPoints = true;
  override type = "Points";
  protected override readonly kind: PickPrimitiveKind = "points";
  declare readonly native: PointCloud<M["native"]>;
  constructor(
    geometry: G = new BufferGeometry() as G,
    material: M = new PointsMaterial() as M,
  ) {
    const surface = material.native;
    super(
      geometry,
      material,
      new PointCloud(
        new NativeGeometry({ mode: "points", positions: new Float32Array() }),
        surface,
      ),
    );
  }
}
