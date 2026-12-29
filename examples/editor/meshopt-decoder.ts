import type { GltfMeshoptDecoder } from "fourJS/assets";
import { decodeAttributes } from "./meshopt-attributes.js";
import { filterAttributes } from "./meshopt-filters.js";
import { decodeIndices } from "./meshopt-indices.js";

/**
 * Decode a single EXT or KHR meshopt buffer view into the storage reserved
 * by the fourJS glTF reader. The reader limits cumulative bytes per model.
 */
export const meshoptDecoder: GltfMeshoptDecoder = {
  supported: true,
  ready: Promise.resolve(),
  /** Expand attributes or indices into the exact target view, then apply any attribute filter. */
  decodeGltfBuffer(target, count, stride, source, mode, filter = "NONE") {
    if (
      !Number.isSafeInteger(count) ||
      count <= 0 ||
      !Number.isSafeInteger(stride) ||
      stride <= 0 ||
      target.length !== count * stride ||
      target.length > 64 * 1024 * 1024 ||
      !source.length
    )
      throw Error("Invalid meshopt buffer length.");

    if (mode === "ATTRIBUTES") {
      if (stride > 256 || stride % 4 !== 0)
        throw Error("Invalid meshopt attribute stride.");
      decodeAttributes(target, count, stride, source);
      if (filter !== "NONE") filterAttributes(target, count, stride, filter);
    } else if (
      (mode === "TRIANGLES" || mode === "INDICES") &&
      (stride === 2 || stride === 4) &&
      filter === "NONE" &&
      (mode !== "TRIANGLES" || count % 3 === 0)
    ) {
      decodeIndices(target, count, stride, source, mode === "TRIANGLES");
    } else throw Error("Invalid meshopt mode, filter or index stride.");
  },
};
