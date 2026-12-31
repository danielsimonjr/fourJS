import { gaussianColor } from "./gaussian-color.js";
import { BufferGeometry, raycastGaussianSplats } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3, type Ray, type DepthRange } from "@fourjs/math";
import { resolveWorldTransform, type Camera } from "@fourjs/scene";
import { Mesh } from "./mesh.js";
import { Texture } from "./texture.js";
import type { GaussianRasterSource } from "./gaussian-source.js";
import { projectGaussians } from "./gaussian-projection.js";

function kernel() {
  const size = 65,
    data = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const q =
        ((x / (size - 1) - 0.5) ** 2 + (y / (size - 1) - 0.5) ** 2) * 36;
      data[(size * y + x) * 4 + 3] =
        q > 9 ? 0 : Math.round(255 * Math.exp(-q / 2));
    }
  return new Texture({
    width: size,
    height: size,
    data,
    filter: "linear",
    colorSpace: "linear",
  });
}

/** A transparent native mesh that draws depth-ordered, oriented Gaussian footprints on WebGL2 or WebGPU. */
export class GaussianSplatMesh extends Mesh<UnlitMaterial> {
  readonly #kernel: Texture;
  readonly #material: UnlitMaterial;
  #footprint: BufferGeometry;
  constructor(readonly splats: GaussianRasterSource) {
    const map = kernel();
    super(
      new BufferGeometry({ positions: new Float32Array() }),
      new UnlitMaterial({
        map,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.#kernel = map;
    this.#material = this.material;
    this.#footprint = this.geometry;
  }
  /** Refit and sort the quads after changing the camera, mesh transform, viewport, or source cloud. */
  updateSplats(
    camera: Camera,
    width: number,
    height: number,
    depthRange: DepthRange = "negative-one-to-one",
  ): void {
    if (![width, height].every((n) => Number.isSafeInteger(n) && n > 0))
      throw new RangeError("Invalid splat viewport.");
    camera.updateViewMatrix();
    camera.updateProjectionMatrix(depthRange);
    const world = resolveWorldTransform(this);
    const clip = new Matrix4()
      .multiplyMatrices(camera.projectionMatrix, camera.viewMatrix)
      .multiply(world);
    if (!clip.determinant())
      throw new RangeError("Splat projection must be invertible.");
    const inverse = clip.clone().invert(),
      n = this.splats.positions.length / 3;
    const eye = new Vector3().setFromMatrixPosition(
      inverse.clone().multiply(camera.projectionMatrix),
    );
    const evaluate = gaussianColor(this.splats, eye);
    const positions = new Float32Array(12 * n),
      uvs = new Float32Array(8 * n),
      colors = new Float32Array(16 * n),
      indices =
        n * 4 <= 65536 ? new Uint16Array(6 * n) : new Uint32Array(6 * n);
    const point = new Vector3();
    let count = 0;
    projectGaussians(
      this.splats,
      clip,
      width,
      height,
      depthRange,
      true,
      (i, px, py, z, a, b, c) => {
        const l = Math.sqrt(a),
          shear = b / l,
          h = Math.sqrt(Math.max(0, c - shear * shear)),
          rgb = evaluate(i);
        for (let j = 0; j < 4; j++) {
          const u = j & 1,
            v = j >> 1,
            dx = u ? 3 : -3,
            dy = v ? 3 : -3;
          point
            .set(
              px + (2 * l * dx) / width,
              py + (2 * (shear * dx + h * dy)) / height,
              z,
            )
            .applyProjection(inverse)
            .toArray(positions, 12 * count + 3 * j);
          const base = 4 * count + j;
          uvs[2 * base] = (0.5 + 64 * u) / 65;
          uvs[2 * base + 1] = (0.5 + 64 * v) / 65;
          for (let k = 0; k < 3; k++) colors[4 * base + k] = rgb[k];
          colors[4 * base + 3] = this.splats.colors[4 * i + 3] / 255;
        }
        const start = 4 * count;
        indices.set(
          [start, start + 1, start + 2, start + 2, start + 1, start + 3],
          6 * count++,
        );
      },
      eye,
      world,
    );
    const prev = this.#footprint;
    this.#footprint = new BufferGeometry({
      positions: positions.subarray(0, 12 * count),
      uvs: uvs.subarray(0, 8 * count),
      colors: colors.subarray(0, 16 * count),
      indices: indices.subarray(0, 6 * count),
    });
    this.geometry = this.#footprint;
    prev.dispose();
  }
  /** Appends world-space hits on the source covariance ellipsoids, independently of a prepared camera footprint. */
  raycast(
    query: { readonly ray: Ray; readonly near: number; readonly far: number },
    hits: {
      push(hit: {
        object: GaussianSplatMesh;
        index: number;
        point: Vector3;
        distance: number;
      }): unknown;
    },
  ): void {
    const world = resolveWorldTransform(this);
    if (world.determinant() === 0) return;
    const ray = query.ray.clone();
    ray.direction.normalize();
    if (!ray.direction.lengthSq()) return;
    const localRay = ray.clone().applyMatrix4(world.clone().invert());
    // The affine transform preserves the original normalized ray's world-distance parameter.
    raycastGaussianSplats(this.splats, localRay, {
      far: query.far,
      onHit: (index, distance) => {
        if (distance >= query.near)
          hits.push({
            object: this,
            index,
            point: ray.at(distance, new Vector3()),
            distance,
          });
      },
    });
  }
  override dispose(): void {
    this.#footprint.dispose();
    this.#material.dispose();
    this.#kernel.dispose();
    super.dispose();
  }
}
