import { createWideLinePickable, type PickHit } from "@fourjs/input";
import { resolveWorldTransform } from "@fourjs/scene";
import { type Vector2, Vector3 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import type { Intersection, Raycaster } from "../../raycaster.js";
import type { Line2NodeMaterial } from "../../wide-line-material.js";
import { LineMaterial } from "./LineMaterial.js";
import { LineSegmentsGeometry } from "./LineSegmentsGeometry.js";

interface Renderer {
  getSize(target: Vector2): Vector2;
  getDrawingBufferSize?(target: Vector2): Vector2;
  getRenderTarget?(): { width: number; height: number } | null;
  getActiveMipmapLevel?(): number;
}

/** A set of independent variable-width strokes, rendered in one instanced draw. */
export class LineSegments2<
  G extends LineSegmentsGeometry = LineSegmentsGeometry,
  M extends Line2NodeMaterial = LineMaterial,
> extends Mesh<G, M> {
  readonly isLineSegments2 = true;
  override type = "LineSegments2";
  constructor(
    geometry = new LineSegmentsGeometry() as G,
    material = new LineMaterial() as Line2NodeMaterial as M,
  ) {
    super(geometry, material);
    // The template bounds do not enclose the instanced endpoints or their screen-space padding.
    this.frustumCulled = false;
  }
  /** Recompute accumulated local path lengths after editing the endpoint attributes. */
  computeLineDistances(): this {
    this.geometry.updateDistances();
    return this;
  }
  /** Screen widths use logical pixels on the canvas and texels on an offscreen target. */
  override onBeforeRender(renderer: Renderer, ..._args: unknown[]): void {
    const { resolution, drawingBufferSize } = this.material;
    const target = renderer.getRenderTarget?.();
    if (target) {
      const factor = 2 ** (renderer.getActiveMipmapLevel?.() ?? 0);
      resolution.set(
        Math.max(1, Math.floor(target.width / factor)),
        Math.max(1, Math.floor(target.height / factor)),
      );
      drawingBufferSize.copy(resolution);
    } else {
      renderer.getSize(resolution);
      if (renderer.getDrawingBufferSize)
        renderer.getDrawingBufferSize(drawingBufferSize);
      else drawingBufferSize.copy(resolution);
      resolution.set(Math.max(1, resolution.x), Math.max(1, resolution.y));
    }
  }
  /** Pick the centerline and both caps, including dash gaps. */
  override raycast(raycaster: Raycaster, intersections: Intersection[]): void {
    const { geometry, material } = this;
    const { origin, direction } = raycaster.ray;
    if (
      !direction.lengthSq() ||
      material.linewidth === 0 ||
      !geometry.instanceCount
    )
      return;
    const centers = geometry.endpoints;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const { resolution, drawingBufferSize: frame } = material;
    const viewport = raycaster.camera?.viewport;
    const width =
      viewport && frame.x > 0
        ? (resolution.x * viewport.z) / frame.x
        : resolution.x;
    const height =
      viewport && frame.y > 0
        ? (resolution.y * viewport.w) / frame.y
        : resolution.y;
    const candidate = createWideLinePickable(
      this.native,
      {
        positions: centers,
        drawRange: { start: 0, count: geometry.instanceCount * 2 },
        computeBounds: () => geometry.boundingBox!,
      },
      {
        kind: "line-segments",
        width: material.linewidth,
        threshold: raycaster.params.Line2.threshold,
        near: raycaster.near,
        far: raycaster.far,
        ...(material.worldUnits
          ? { units: "world" as const }
          : { units: "pixels" as const, viewport: { width, height } }),
      },
    );
    const hits: PickHit[] = [];
    candidate.primitives.intersect(
      candidate,
      resolveWorldTransform(this.native),
      origin,
      direction.clone().normalize(),
      hits,
      0,
      raycaster.camera?.native,
    );
    for (const hit of hits)
      intersections.push({
        object: this,
        distance: hit.distance,
        point: new Vector3().copy(hit.primitive!.pointOnRay),
        pointOnLine: new Vector3().copy(hit.point),
        faceIndex: hit.primitive!.index / 2,
      });
  }
}
