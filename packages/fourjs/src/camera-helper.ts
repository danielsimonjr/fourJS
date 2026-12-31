import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Vector4, srgbToLinear, type ColorRGB } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  resolveWorldTransform,
  setNodeWorldMatrix,
  type Camera,
} from "@fourjs/scene";

// Projected points use x, y and a near/far selector; point zero is the eye.
const points = [
  [0, 0, 0],
  [-1, -1, 0],
  [1, -1, 0],
  [-1, 1, 0],
  [1, 1, 0],
  [-1, -1, 1],
  [1, -1, 1],
  [-1, 1, 1],
  [1, 1, 1],
  [0.7, 1.1, 0],
  [-0.7, 1.1, 0],
  [0, 2, 0],
  [0, 0, 0],
  [0, 0, 1],
  [-1, 0, 0],
  [1, 0, 0],
  [0, -1, 0],
  [0, 1, 0],
  [-1, 0, 1],
  [1, 0, 1],
  [0, -1, 1],
  [0, 1, 1],
];
const groups = [
  [1, 2, 2, 4, 4, 3, 3, 1, 5, 6, 6, 8, 8, 7, 7, 5, 1, 5, 2, 6, 3, 7, 4, 8],
  [0, 1, 0, 2, 0, 3, 0, 4],
  [9, 10, 10, 11, 11, 9],
  [12, 13],
  [0, 12, 14, 15, 16, 17, 18, 19, 20, 21],
];
const vertices = groups.flat();
const gray = srgbToLinear(0.2);
const defaults: ColorRGB[] = [
  [1, srgbToLinear(170 / 255), 0],
  [1, 0, 0],
  [0, srgbToLinear(170 / 255), 1],
  [1, 1, 1],
  [gray, gray, gray],
];

/** Vertex count shared by the editable RGB stream and native RGBA draw. */
export const cameraGuideCount = vertices.length;

/** Assign each category of line endpoints its own color. */
export function paintCameraGuide(
  colors: Float32Array,
  stride: 3 | 4,
  palette: readonly Readonly<ColorRGB>[] = defaults,
): void {
  let offset = 0;
  for (let g = 0; g < groups.length; g++)
    for (let i = 0; i < groups[g].length; i++) {
      colors.set(palette[g], offset);
      if (stride === 4) colors[offset + 3] = 1;
      offset += stride;
    }
}

/** Reusable projection scratch for a native or compatibility camera guide. */
export class CameraGuideProjection {
  readonly #projectionPoints = new Float64Array(points.length * 3);
  readonly #h = new Vector4();

  /** Compute all points before replacing the previous finite frustum. */
  write(camera: Camera, data: Float32Array, distance?: number): void {
    const { inverseProjectionMatrix: inverse, projectionDepthRange: range } =
      camera;
    const near =
        range === "reversed-zero-to-one" ? 1 : range === "zero-to-one" ? 0 : -1,
      far = range === "reversed-zero-to-one" ? 0 : 1;
    if (
      distance !== undefined &&
      (!Number.isFinite(distance) || distance <= camera.near)
    )
      throw new RangeError(
        "Camera helper far distance must be finite and beyond the near plane.",
      );
    for (let i = 1; i < points.length; i++) {
      const [x, y, isFar] = points[i];
      const h = this.#h.set(x, y, isFar ? far : near, 1).applyMatrix4(inverse);
      if (isFar && distance !== undefined) {
        // Intersect this clip-space ray with camera-local z = -distance,
        // retaining homogeneous coordinates even for a far endpoint at infinity.
        const farZ = h.z,
          farW = h.w,
          farX = h.x,
          farY = h.y;
        h.set(x, y, near, 1).applyMatrix4(inverse);
        const start = h.z + distance * h.w,
          end = farZ + distance * farW,
          t = start / (start - end);
        h.set(
          h.x + (farX - h.x) * t,
          h.y + (farY - h.y) * t,
          h.z + (farZ - h.z) * t,
          h.w + (farW - h.w) * t,
        );
      }
      if (h.w === 0 || !Number.isFinite(h.w))
        throw new RangeError(
          "Unbounded camera helper; provide a finite farDistance.",
        );
      this.#projectionPoints[3 * i] = h.x / h.w;
      this.#projectionPoints[3 * i + 1] = h.y / h.w;
      this.#projectionPoints[3 * i + 2] = h.z / h.w;
    }
    for (let i = 0; i < vertices.length; i++) {
      const j = 3 * vertices[i];
      data[3 * i] = this.#projectionPoints[j];
      data[3 * i + 1] = this.#projectionPoints[j + 1];
      data[3 * i + 2] = this.#projectionPoints[j + 2];
    }
  }
}

/** A scene overlay for a camera's frustum, eye cone, up marker, target axis and plane crosshairs. */
export class CameraHelper extends Mesh<UnlitMaterial> {
  readonly #projection = new CameraGuideProjection();

  constructor(
    readonly camera: Camera,
    public farDistance?: number,
  ) {
    super(
      new BufferGeometry({
        mode: "lines",
        positions: new Float32Array(vertices.length * 3),
        colors: new Float32Array(vertices.length * 4),
      }),
      new UnlitMaterial({ vertexColors: true }),
    );
    this.castShadow = this.receiveShadow = false;
    this.setColors(
      defaults[0],
      defaults[1],
      defaults[2],
      defaults[3],
      defaults[4],
    );
    this.update();
  }

  /** Changes the five linear RGB component colors without rebuilding the camera projection. */
  setColors(
    frustum: ColorRGB,
    cone: ColorRGB,
    up: ColorRGB,
    target: ColorRGB,
    cross: ColorRGB,
  ): this {
    paintCameraGuide(this.geometry.colors!, 4, [
      frustum,
      cone,
      up,
      target,
      cross,
    ]);
    this.geometry.markDirty();
    return this;
  }

  /** Refreshes the guide after a camera pose or projection change. Infinite lenses require a finite visible distance. */
  update(): this {
    this.#projection.write(
      this.camera,
      this.geometry.positions,
      this.farDistance,
    );
    this.geometry.markDirty();
    setNodeWorldMatrix(this, resolveWorldTransform(this.camera));
    return this;
  }

  /** Releases the helper geometry and material. The camera remains caller-owned. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
