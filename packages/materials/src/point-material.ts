import { rotateShaderPosition } from "./shader-uv.js";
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
  /** Expand each point as four identical centers, so clipPosition owns the projected corners. */
  readonly projectCenters: boolean;
  #size = 1;
  sizeAttenuation: boolean;
  constructor(
    graph: ShaderGraph,
    options: NodeMaterialOptions &
      Pick<PointMaterialOptions, "size" | "sizeAttenuation"> & {
        projectCenters?: boolean;
      } = {},
  ) {
    if (options.projectCenters && graph.clipPosition === undefined)
      throw new TypeError(
        "Projecting point centers requires a clipPosition output.",
      );
    const size = pointSize(options.size ?? 1);
    super(graph, { side: "double", ...options });
    this.projectCenters = options.projectCenters ?? false;
    this.size = size;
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
  rotation?: ShaderOperand,
  cornerPosition?: ShaderExpression,
): ShaderExpression {
  const clip = builder.modelViewProjection().multiply(builder.vec4(center, 1));
  const corner = cornerPosition ?? builder.attribute("position").swizzle("xy");
  const offset = (
    rotation === undefined
      ? corner
      : rotateShaderPosition(builder, corner, rotation)
  )
    .multiply(pixelSize)
    .multiply(2)
    .divide(viewportSize)
    .multiply(clip.swizzle("w"));
  return clip.add(builder.vec4(offset, 0, 0));
}

/**
 * r187 `PointsNodeMaterial`'s per-node overrides for a sprite-drawn point, as
 * `setupVertexSprite` applies them. `positionNode` replaces the point center
 * (r187's default is the object's `position`), and `scaleNode` multiplies the
 * point size — r187 splats the override to `vec2` before multiplying, so a
 * scalar doubles both axes of a rectangular point alike.
 */
export interface ShaderPointNodeOverrides {
  /** Point-center replacement — r187's `positionNode` field. */
  positionNode?: ShaderOperand;
  /** Point-size multiplier — r187's `scaleNode` field. */
  scaleNode?: ShaderOperand;
  /** Rotate the unit corner before multiplying by the rectangular pixel size. */
  rotationNode?: ShaderOperand;
  /** Centered corner offset, e.g. uv - 0.5 when position already holds the point center. */
  cornerPosition?: ShaderExpression;
}

/**
 * Builds the sprite-drawn point vertex position with the r187
 * `PointsNodeMaterial` per-node overrides applied. `center` is the point
 * center used when no `positionNode` override is set, `pixelSize` the
 * material's point size in physical pixels (r187's `materialPointSize` role,
 * already including `screenDPR` and any perspective attenuation the caller
 * applies), and `viewportSize` the physical viewport extent — all consumed by
 * {@link shaderPointSpriteClipPosition}, whose clip-space form this composes.
 */
export function shaderPointSpriteNodeClipPosition(
  builder: ShaderGraphBuilder,
  center: ShaderOperand,
  pixelSize: ShaderOperand,
  viewportSize: ShaderOperand,
  overrides: ShaderPointNodeOverrides = {},
): ShaderExpression {
  const position = overrides.positionNode ?? center;
  const size =
    overrides.scaleNode === undefined
      ? pixelSize
      : builder
          .expression(pixelSize)
          .multiply(builder.expression(overrides.scaleNode));
  return shaderPointSpriteClipPosition(
    builder,
    position,
    size,
    viewportSize,
    overrides.rotationNode,
    overrides.cornerPosition,
  );
}
