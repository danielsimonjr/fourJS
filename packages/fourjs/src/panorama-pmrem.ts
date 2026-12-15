import { equirectangularToCube, type LinearPanorama } from "@fourjs/assets";
import {
  createPmremCube,
  pmremCaptureSize,
  type PmremCube,
} from "@fourjs/render";

/** Prefilters a linear RGBA panorama using the r187 PMREM face-size rule and
 * roughness schedule. Row zero faces the south pole. CPU filtering is
 * synchronous, so large inputs are best prepared before rendering. */
export function createPanoramaPmrem(panorama: LinearPanorama): PmremCube {
  const size = pmremCaptureSize(panorama.width / 4);
  const cube = equirectangularToCube(panorama, { faceSize: size });
  return createPmremCube(cube.data, { size });
}
