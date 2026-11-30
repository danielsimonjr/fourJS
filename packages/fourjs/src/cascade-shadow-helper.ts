import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  MAX_SHADOW_CASCADES,
  Mesh,
  type SceneLights,
  type ShadowFitCamera,
} from "@fourjs/render";
import { Group, resolveWorldTransform } from "@fourjs/scene";

// Four corners in counterclockwise order, then the corresponding four on the other face.
const ring = [0, 1, 1, 2, 2, 3, 3, 0];
const box = [...ring, ...ring.map((i) => i + 4), 0, 4, 1, 5, 2, 6, 3, 7];
const triangles = [0, 1, 2, 0, 2, 3];

function helperMesh(
  count: number,
  vertices: number,
  indices: readonly number[],
  material: UnlitMaterial,
) {
  const elements = new Uint16Array(count * indices.length);
  for (let i = 0; i < count; i++)
    for (let j = 0; j < indices.length; j++)
      elements[i * indices.length + j] = indices[j] + i * vertices;
  const geometry = new BufferGeometry({
    positions: new Float32Array(count * vertices * 3),
    indices: elements,
    mode: indices === triangles ? "triangles" : "lines",
  });
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = false;
  return mesh;
}

/** Displays camera slice boundaries and the fitted directional shadow volumes of one rendered view. */
export class CascadeShadowHelper extends Group {
  displayFrustum = true;
  displayPlanes = true;
  displayShadowBounds = true;
  readonly #white = new UnlitMaterial();
  readonly frustumLines = helperMesh(1, 8, box, this.#white);
  readonly cascadeLines = helperMesh(MAX_SHADOW_CASCADES, 4, ring, this.#white);
  readonly cascadePlanes = helperMesh(
    MAX_SHADOW_CASCADES,
    4,
    triangles,
    new UnlitMaterial({
      color: [1, 1, 1, 0.1],
      transparent: true,
      depthWrite: false,
      side: "double",
    }),
  );
  readonly shadowLines = helperMesh(
    MAX_SHADOW_CASCADES,
    8,
    box,
    new UnlitMaterial({ color: [1, 1, 0, 1] }),
  );
  readonly #local = new Matrix4();
  readonly #clip = new Matrix4();
  readonly #corner = new Vector3();

  constructor(
    readonly camera: ShadowFitCamera,
    readonly lights: SceneLights,
  ) {
    super();
    this.add(
      this.frustumLines,
      this.cascadeLines,
      this.cascadePlanes,
      this.shadowLines,
    );
    this.update();
  }

  #face(positions: Float32Array, start: number, z: number, matrix: Matrix4) {
    for (let i = 0; i < 4; i++)
      this.#corner
        .set(i === 0 || i === 3 ? 1 : -1, i < 2 ? 1 : -1, z)
        .applyProjection(matrix)
        .toArray(positions, (start + i) * 3);
  }

  /** Refreshes world-space geometry from the current camera and collected shadow atlas. */
  update(): this {
    const { camera, lights } = this,
      count = lights.shadowCascadeCount;
    const local = resolveWorldTransform(this, this.#local);
    if (local.determinantAffine() === 0)
      throw new RangeError(
        "CascadeShadowHelper requires an invertible transform.",
      );
    local.invert();
    const bounds = this.shadowLines.geometry;
    for (let i = 0; i < count; i++) {
      this.#clip.copy(lights.shadowTileMatrices[i]).invert().premultiply(local);
      this.#face(bounds.positions, i * 8, -1, this.#clip);
      this.#face(bounds.positions, i * 8 + 4, 1, this.#clip);
    }
    bounds.setDrawRange(0, count * box.length);
    bounds.markDirty();
    if (count > 1) {
      camera.updateViewMatrix?.();
      this.#clip
        .multiplyMatrices(camera.projectionMatrix, camera.viewMatrix)
        .invert()
        .premultiply(local);
      const projection = camera.projectionMatrix.elements;
      const z = (depth: number) =>
        (projection[14] - depth * projection[10]) /
        (projection[15] - depth * projection[11]);
      const frustum = this.frustumLines.geometry,
        lines = this.cascadeLines.geometry,
        planes = this.cascadePlanes.geometry;
      this.#face(
        frustum.positions,
        0,
        z(lights.shadowCascadeSplits[count - 1]),
        this.#clip,
      );
      this.#face(frustum.positions, 4, z(camera.near), this.#clip);
      for (let i = 0; i < count; i++)
        this.#face(
          lines.positions,
          i * 4,
          z(lights.shadowCascadeSplits[i]),
          this.#clip,
        );
      planes.positions.set(lines.positions);
      lines.setDrawRange(0, count * ring.length);
      planes.setDrawRange(0, count * triangles.length);
      frustum.markDirty();
      lines.markDirty();
      planes.markDirty();
    }
    this.updateVisibility();
    return this;
  }

  /** Applies visibility switches without rebuilding geometry. A single fixed shadow has no camera splits. */
  updateVisibility(): void {
    const fitted = this.lights.shadowCascadeCount > 1 && this.displayFrustum;
    this.frustumLines.visible = this.cascadeLines.visible = fitted;
    this.cascadePlanes.visible = fitted && this.displayPlanes;
    this.shadowLines.visible =
      this.lights.shadowCascadeCount > 0 && this.displayShadowBounds;
  }

  /** Releases the helper's GPU resources. The view camera and light record remain caller-owned. */
  dispose(): void {
    for (const mesh of [
      this.frustumLines,
      this.cascadeLines,
      this.cascadePlanes,
      this.shadowLines,
    ]) {
      this.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#white.dispose();
    this.cascadePlanes.material.dispose();
    this.shadowLines.material.dispose();
  }
}
