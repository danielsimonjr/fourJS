import type { Item } from "./types.js";

/** Shared projection parameters for viewport cameras and their script counterparts. */
export function cameraLens(lens: Item["camera"], aspect: number) {
  const near = Math.max(0.001, lens?.near ?? 0.1);
  const half = (lens?.size ?? 6) / 2;
  return {
    near,
    far: Math.max(near + 0.01, lens?.far ?? 1000),
    zoom: lens?.zoom ?? 1,
    fov: lens?.fov ?? 50,
    customFrustum: !!lens?.customFrustum,
    left: lens?.customFrustum ? (lens.left ?? -3) : -half * aspect,
    right: lens?.customFrustum ? (lens.right ?? 3) : half * aspect,
    top: lens?.customFrustum ? (lens.top ?? 3) : half,
    bottom: lens?.customFrustum ? (lens.bottom ?? -3) : -half,
  };
}
