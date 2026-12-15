import type { ShaderGraph } from "@fourjs/render";

/** A screen pass with a physical pixel density gate and a two-column UV transform. */
export function denseScreenSample(): ShaderGraph {
  return {
    domain: "screen",
    nodes: [
      { kind: "screenDPR" },
      { kind: "constant", type: "float", value: [1] },
      { kind: "binary", op: ">", left: 0, right: 1 },
      { kind: "uniform", type: "mat2", name: "rotate" },
      { kind: "attribute", name: "uv" },
      { kind: "binary", op: "multiply", left: 3, right: 4 },
      { kind: "texture", name: "source", uv: 5 },
    ],
    coverage: 2,
    color: 6,
  };
}

/** The same atlas is sampled twice with different signed displacements.
 * The near footprint uses per-point coordinates, the far one a centroid UV.
 */
export function atlasFootprints(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "position" },
      { kind: "constant", type: "float", value: [1] },
      { kind: "compose", type: "vec4", parts: [0, 1] },
      { kind: "modelMatrix" },
      { kind: "viewProjection" },
      { kind: "binary", op: "multiply", left: 3, right: 2 },
      { kind: "binary", op: "multiply", left: 4, right: 5 },
      { kind: "fragmentDepth" },
      { kind: "constant", type: "float", value: [0.5] },
      { kind: "binary", op: "<", left: 7, right: 8 },
      { kind: "attribute", name: "uv" },
      { kind: "interpolate", mode: "centroid", source: 10 },
      { kind: "pointUV" },
      { kind: "texture", name: "atlas", uv: 12, offset: [-8, 7] },
      { kind: "texture", name: "atlas", uv: 11, offset: [7, -8] },
      { kind: "ternary", op: "choose", inputs: [9, 13, 14] },
    ],
    color: 15,
    clipPosition: 6,
  };
}
