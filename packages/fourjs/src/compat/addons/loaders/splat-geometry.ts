import type { GaussianSplatAsset } from "@fourjs/assets";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";

/** Asset shape shared by native Gaussian splat loaders with optional spherical harmonics. */
export interface SplatAssetWithHarmonics extends GaussianSplatAsset {
  readonly harmonicDegree?: number;
  readonly harmonics?: Uint8Array;
}

/**
 * Convert a native GaussianSplatAsset into a compatibility BufferGeometry carrying
 * GPU-valid `position` (vec3), `color` (rgba8 normalized), `covA` (xx,xy,xz),
 * and `covB` (yy,yz,zz) attributes, plus full packed `covariance` and
 * `sphericalHarmonics1..3` buffers in `userData` for native GaussianSplatMesh reuse.
 */
export function splatAssetToGeometry(
  asset: SplatAssetWithHarmonics,
): BufferGeometry {
  const geometry = new BufferGeometry();
  const count = asset.positions.length / 3;
  geometry.setAttribute("position", new BufferAttribute(asset.positions, 3));
  geometry.setAttribute("color", new BufferAttribute(asset.colors, 4, true));

  const covA = new Float32Array(count * 3);
  const covB = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    covA[i * 3] = asset.covariances[i * 6];
    covA[i * 3 + 1] = asset.covariances[i * 6 + 1];
    covA[i * 3 + 2] = asset.covariances[i * 6 + 2];
    covB[i * 3] = asset.covariances[i * 6 + 3];
    covB[i * 3 + 1] = asset.covariances[i * 6 + 4];
    covB[i * 3 + 2] = asset.covariances[i * 6 + 5];
  }
  geometry.setAttribute("covA", new BufferAttribute(covA, 3));
  geometry.setAttribute("covB", new BufferAttribute(covB, 3));

  const degree = asset.harmonicDegree ?? 0;
  const harmonics = asset.harmonics;
  const bands: Record<string, Uint8Array> = {};
  if (degree >= 1 && harmonics && count > 0) {
    const perSplat = harmonics.length / count;
    if (perSplat >= 9) {
      const band1 = new Uint8Array(count * 9);
      for (let i = 0; i < count; i++) {
        band1.set(harmonics.subarray(i * perSplat, i * perSplat + 9), i * 9);
      }
      bands.sphericalHarmonics1 = band1;
    }
    if (degree >= 2 && perSplat >= 24) {
      const band2 = new Uint8Array(count * 15);
      for (let i = 0; i < count; i++) {
        band2.set(
          harmonics.subarray(i * perSplat + 9, i * perSplat + 24),
          i * 15,
        );
      }
      bands.sphericalHarmonics2 = band2;
    }
    if (degree >= 3 && perSplat >= 45) {
      const band3 = new Uint8Array(count * 21);
      for (let i = 0; i < count; i++) {
        band3.set(
          harmonics.subarray(i * perSplat + 24, i * perSplat + 45),
          i * 21,
        );
      }
      bands.sphericalHarmonics3 = band3;
    }
  }
  geometry.userData.splatCount = count;
  geometry.userData.covariance = asset.covariances;
  geometry.userData.harmonicDegree = degree;
  if (harmonics) geometry.userData.harmonics = harmonics;
  Object.assign(geometry.userData, bands);
  geometry.userData.splatAsset = asset;
  return geometry;
}
