import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import { NodeSpace } from "./node-space.js";
import type { Node } from "./node.js";

/**
 * One camera's resolved matrices and its rectangle in logical pixels.
 * The projection carries the backend's depth convention (§7a).
 */
export interface NodeSpaceFrame {
  readonly cameraWorld: Matrix4;
  readonly viewProjection: Matrix4;
  readonly projection: Matrix4;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Optional §8 projection for custom drawing and overlays. Reuse one resolver
 * across views. Its scratch never escapes. Stock draw lists use their own
 * cameras and sprite billboards, so attaching NodeSpace alone is declarative.
 */
export class NodeSpaceView {
  readonly #position = new Vector3();
  readonly #scale = new Vector3();
  readonly #rotation = new Quaternion();
  readonly #axis = new Vector3(0, 0, 1);
  readonly #normal = new Vector3();
  readonly #matrix = new Matrix4();

  /**
   * Write local-to-clip into a separate output. Use an already resolved
   * authored matrix (including any interpolation) in the nearest declared
   * frame. Screen coordinates include the viewport offset, viewport coordinates
   * start at its top left. Pixel layers use clip z=0 at authored z=0.
   * A local plane rotates XY about the frame origin to the declared normal.
   * A billboard keeps translation and scale and aligns its normal to camera +Z.
   */
  project(
    node: Node,
    authored: Matrix4,
    frame: NodeSpaceFrame,
    out: Matrix4,
  ): Matrix4 {
    let declaration: NodeSpace | undefined;
    for (let current: Node | null = node; current; current = current.parent) {
      declaration = current.getComponent(NodeSpace);
      if (declaration !== undefined) break;
    }
    if (declaration === undefined || declaration.space === "world")
      return out.multiplyMatrices(frame.viewProjection, authored);
    const mode = declaration.space;
    if (mode === "camera")
      return out.multiplyMatrices(frame.projection, authored);
    if (mode === "screen" || mode === "viewport") {
      const { x, y, width, height } = frame;
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      )
        throw new RangeError(
          "Expected a finite viewport with positive dimensions.",
        );
      const sx = 2 / width,
        sy = -2 / height;
      this.#matrix
        .makeScale(sx, sy, 1)
        .setPosition(
          -1 - (mode === "screen" ? x * sx : 0),
          1 - (mode === "screen" ? y * sy : 0),
          0,
        );
      return out.multiplyMatrices(this.#matrix, authored);
    }
    const normal = this.#normal.copy(declaration.planeNormal);
    const length = normal.length();
    if (!Number.isFinite(length) || length === 0)
      throw new RangeError("Expected a finite, nonzero plane normal.");
    normal.normalize();
    if (mode === "local-plane") {
      this.#matrix
        .makeRotationFromQuaternion(
          this.#rotation.setFromUnitVectors(this.#axis, normal),
        )
        .multiply(authored);
    } else {
      authored.decompose(this.#position, this.#rotation, this.#scale, true);
      this.#rotation.setFromUnitVectors(normal, this.#axis);
      this.#matrix.extractRotation(frame.cameraWorld);
      out.makeRotationFromQuaternion(this.#rotation);
      this.#matrix.multiply(out).scale(this.#scale).setPosition(this.#position);
    }
    return out.multiplyMatrices(frame.viewProjection, this.#matrix);
  }
}
