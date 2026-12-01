import { NodeMaterial, type NodeMaterialOptions } from "./node-material.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";
import type { ShaderGraph } from "./shader-graph.js";
import type { MaterialOptions } from "./material.js";
import {
  StandardMaterial,
  type StandardMaterialOptions,
} from "./standard-material.js";

/** Unlit square point sprites, optionally tinted by a texture and per-point RGBA. */
export interface PointMaterialOptions
  extends
    MaterialOptions,
    Pick<
      StandardMaterialOptions,
      "map" | "baseColor" | "vertexColors" | "alphaCutoff"
    > {
  size?: number;
  sizeAttenuation?: boolean;
}
function pointSize(value: number): number {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError("Point size must be finite and nonnegative.");
  return value;
}

/** Shared appearance of a PointCloud. Orthographic sizes are always measured in physical pixels. */
export class PointMaterial extends StandardMaterial {
  #size = 1;
  sizeAttenuation: boolean;
  constructor(options: PointMaterialOptions = {}) {
    super({ ...options, unlit: true, side: "double" });
    this.size = options.size ?? 1;
    this.sizeAttenuation = options.sizeAttenuation ?? true;
  }
  get size() {
    return this.#size;
  }
  set size(value: number) {
    this.#size = pointSize(value);
  }
}

/** Surface shader material for sized PointCloud sprites. The graph reads the generated sprite UVs. */
export class ShaderPointMaterial extends NodeMaterial {
  #size = 1;
  sizeAttenuation: boolean;
  constructor(
    graph: ShaderGraph,
    options: NodeMaterialOptions &
      Pick<PointMaterialOptions, "size" | "sizeAttenuation"> = {},
  ) {
    super(graph, { side: "double", ...options });
    this.size = options.size ?? 1;
    this.sizeAttenuation = options.sizeAttenuation ?? true;
  }
  /** Square size in physical pixels for orthographic and non-attenuated views. */
  get size(): number {
    return this.#size;
  }
  set size(value: number) {
    this.#size = pointSize(value);
  }
}

/**
 * Project a centered unit quad around a local-space particle center. Assign this
 * expression to the surface graph's clipPosition. Size and viewport dimensions
 * use physical pixels; scalar sizes produce squares and vec2 sizes rectangles.
 */
export function shaderPointSpriteClipPosition(
  builder: ShaderGraphBuilder,
  center: ShaderOperand,
  pixelSize: ShaderOperand,
  viewportSize: ShaderOperand,
): ShaderExpression {
  const clip = builder.modelViewProjection().multiply(builder.vec4(center, 1));
  const offset = builder
    .attribute("position")
    .swizzle("xy")
    .multiply(pixelSize)
    .multiply(2)
    .divide(viewportSize)
    .multiply(clip.swizzle("w"));
  return clip.add(builder.vec4(offset, 0, 0));
}
