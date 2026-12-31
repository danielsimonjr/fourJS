import { resolveWorldTransform } from "@fourjs/scene";
import type { ColorRepresentation } from "../../basic.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { copyPart } from "../../helper-parts.js";
import { Matrix3, Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import { LineBasicMaterial } from "../../primitive-materials.js";
import { LineSegments } from "../../primitives.js";

/** An object with CPU-readable position and direction attributes. */
export type VertexSource = Object3D & { geometry: BufferGeometry };

/** One independent world-space line segment per vertex, including unreferenced vertices. */
export abstract class VertexGuide extends LineSegments {
  constructor(
    public object: VertexSource,
    public size: number,
    color: ColorRepresentation,
    private readonly field: "normal" | "tangent",
  ) {
    super(new BufferGeometry(), new LineBasicMaterial({ color }));
    this.matrixAutoUpdate = false;
    try {
      this.update();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** Re-read local attributes and the source's current world transform. */
  update(): void {
    const source = this.object.geometry;
    const positions = source.getAttribute("position");
    const directions = source.getAttribute(this.field);
    if (!positions || !directions || directions.count !== positions.count)
      throw new TypeError("Expected one " + this.field + " per position.");
    if (!Number.isFinite(this.size))
      throw new RangeError("Expected a finite guide size.");
    const world = resolveWorldTransform(this.object.native);
    const normalMatrix =
      this.field === "normal" ? new Matrix3().getNormalMatrix(world) : null;
    const start = new Vector3(),
      tip = new Vector3();
    let line = this.geometry.getAttribute("position");
    if (line?.count !== 2 * positions.count) {
      line = new BufferAttribute(new Float32Array(6 * positions.count), 3);
      this.geometry.setAttribute("position", line);
    }
    for (let i = 0; i < positions.count; i++) {
      start.fromBufferAttribute(positions, i).applyMatrix4(world);
      tip.fromBufferAttribute(directions, i);
      if (normalMatrix) tip.applyNormalMatrix(normalMatrix);
      else tip.transformDirection(world).normalize();
      tip.multiplyScalar(this.size).add(start);
      line.setXYZ(i * 2, start.x, start.y, start.z);
      line.setXYZ(i * 2 + 1, tip.x, tip.y, tip.z);
    }
    line.needsUpdate = true;
    this.geometry.computeBoundingSphere();
    this.syncResources();
  }
  override copy(source: this, recursive = true): this {
    this.object = source.object;
    this.size = source.size;
    copyPart(this, source, recursive);
    return this;
  }
  override clone(recursive = true): this {
    const Guide = this.constructor as new (object: VertexSource) => this;
    return new Guide(this.object).copy(this, recursive);
  }
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
