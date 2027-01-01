import { GaussianSplatMesh, type GaussianRasterSource } from "@fourjs/render";
import type { Camera } from "../../cameras.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { Box3, Sphere, Vector3 } from "../../math.js";
import { Object3D } from "../../object3d.js";
import type { Intersection, Raycaster } from "../../raycaster.js";
import { writeCovariance } from "../utils/GaussianSplatUtils.js";

interface StoredSplatSource {
  readonly positions: Float32Array;
  readonly covariances: Float32Array;
  readonly colors: Uint8Array;
  readonly sphericalHarmonics?: Float32Array;
  readonly sphericalHarmonicsDegree?: number;
  readonly colorSpace?: GaussianRasterSource["colorSpace"];
}

function extractRasterSource(geometry: BufferGeometry): GaussianRasterSource {
  const stored = geometry.userData.gaussianSplats as
    StoredSplatSource | undefined;
  if (stored) {
    return {
      positions: stored.positions,
      covariances: stored.covariances,
      colors: stored.colors,
      sphericalHarmonics: stored.sphericalHarmonics,
      sphericalHarmonicsDegree: stored.sphericalHarmonicsDegree,
      colorSpace: stored.colorSpace,
    };
  }
  const posAttr = geometry.getAttribute("position");
  const positions = posAttr ? posAttr.toFloat32() : new Float32Array();
  const count = Math.floor(positions.length / 3);
  const colorAttr = geometry.getAttribute("color");
  const colors =
    colorAttr && colorAttr.array instanceof Uint8Array
      ? colorAttr.array
      : new Uint8Array(count * 4).fill(255);
  const covariances = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    writeCovariance(covariances, i, [0, 0, 0, 1], [0.05, 0.05, 0.05]);
  }
  return {
    positions,
    covariances,
    colors,
  };
}

/** 3D Gaussian Splatting scene object backed by native `@fourjs/render` {@link GaussianSplatMesh}. */
export class GaussianSplat extends Object3D {
  readonly isGaussianSplat = true;
  override type = "GaussianSplat";
  declare readonly native: GaussianSplatMesh;
  readonly geometry: BufferGeometry;
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  #lastWidth = 512;
  #lastHeight = 512;

  constructor(source: BufferGeometry | GaussianSplatMesh) {
    super(
      source instanceof GaussianSplatMesh
        ? source
        : new GaussianSplatMesh(extractRasterSource(source)),
    );
    if (source instanceof BufferGeometry) {
      this.geometry = source;
    } else {
      const splats = source.splats;
      this.geometry = new BufferGeometry();
      this.geometry.setAttribute(
        "position",
        new BufferAttribute(splats.positions, 3),
      );
      if (splats.colors)
        this.geometry.setAttribute(
          "color",
          new BufferAttribute(splats.colors, 4, true),
        );
      this.geometry.userData.gaussianSplats = splats;
    }
  }

  /** Computes the local-space axis-aligned bounding box enclosing all splat centers and 3-sigma bounds. */
  computeBoundingBox(): void {
    const box = (this.boundingBox ??= new Box3());
    box.makeEmpty();
    const { positions, covariances } = this.native.splats;
    const count = Math.floor(positions.length / 3);
    const point = new Vector3();
    for (let i = 0; i < count; i++) {
      const cOff = i * 6;
      const rx = 3 * Math.sqrt(Math.max(0, covariances[cOff] ?? 0));
      const ry = 3 * Math.sqrt(Math.max(0, covariances[cOff + 3] ?? 0));
      const rz = 3 * Math.sqrt(Math.max(0, covariances[cOff + 5] ?? 0));
      const x = positions[i * 3];
      const y = positions[i * 3 + 1];
      const z = positions[i * 3 + 2];
      box.expandByPoint(point.set(x - rx, y - ry, z - rz));
      box.expandByPoint(point.set(x + rx, y + ry, z + rz));
    }
  }

  /** Computes the local-space bounding sphere enclosing all splats. */
  computeBoundingSphere(): void {
    if (this.boundingBox === null) this.computeBoundingBox();
    const sphere = (this.boundingSphere ??= new Sphere());
    this.boundingBox!.getBoundingSphere(sphere);
  }

  /** Sorts and projects Gaussian footprints for the supplied camera and viewport dimensions. */
  updateSort(
    camera: Camera,
    width = this.#lastWidth,
    height = this.#lastHeight,
  ): void {
    this.#lastWidth = width;
    this.#lastHeight = height;
    this.native.updateSplats(camera.native, width, height);
  }

  /** Refreshes view-dependent spherical harmonics shading for the supplied camera. */
  updateSphericalHarmonics(camera: Camera): void {
    this.native.updateSplats(camera.native, this.#lastWidth, this.#lastHeight);
  }

  /** Intersects a ray against the splat covariance ellipsoids via native `@fourjs/geometry`. */
  override raycast(raycaster: Raycaster, intersects: Intersection[]): void {
    const nativeHits: {
      object: GaussianSplatMesh;
      index: number;
      point: Vector3;
      distance: number;
    }[] = [];
    this.native.raycast(
      {
        ray: raycaster.ray,
        near: raycaster.near,
        far: raycaster.far,
      },
      nativeHits,
    );
    for (const hit of nativeHits) {
      intersects.push({
        distance: hit.distance,
        point: new Vector3(hit.point.x, hit.point.y, hit.point.z),
        object: this,
        index: hit.index,
      });
    }
  }
}
