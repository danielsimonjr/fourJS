import type { PolygonOffset } from "@fourjs/materials";

/** Only filled triangles with a depth attachment can use WebGPU rasterizer bias. */
export function polygonBias(
  offset: PolygonOffset | undefined,
  topology: string,
  depthFormat: string | null,
): PolygonOffset | undefined {
  return offset &&
    (offset.factor !== 0 || offset.units !== 0) &&
    topology === "triangle-list" &&
    depthFormat !== null
    ? offset
    : undefined;
}

/** Bias is immutable GPU pipeline state, including the slope for slanted polygons. */
export function biasKey(offset: PolygonOffset | undefined): string {
  return offset ? `|bias:${offset.factor},${offset.units}` : "";
}

/** WebGPU accepts signed 32-bit constant bias; saturate the reflected minimum. */
export function biasState(offset: PolygonOffset | undefined, reversed = false) {
  if (!offset) return undefined;
  return {
    depthBias: reversed ? Math.min(2147483647, -offset.units) : offset.units,
    depthBiasSlopeScale: reversed ? -offset.factor : offset.factor,
  };
}
