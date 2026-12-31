import {
  shaderLineDashMask,
  type NodeMaterialBuilder,
  type ShaderExpression,
} from "@fourjs/materials";
import { DoubleSide } from "./material.js";
import { Vector2 } from "./math.js";
import { NodeMaterial, type NodeMaterialParameters } from "./node-material.js";
import { flag, surfaceScalar } from "./surface-materials.js";
import {
  cameraProjectionMatrix,
  cameraNear,
  cameraViewport,
  highpModelViewMatrix,
} from "./tsl-attributes.js";
import type { TslNode } from "./tsl-core.js";
import { materialValue } from "./tsl-uniforms.js";

/** Screen-pixel or world-space ribbon widths with optional typed graph overrides. */
export interface Line2NodeMaterialParameters extends NodeMaterialParameters {
  linewidth?: number;
  resolution?: Vector2;
  worldUnits?: boolean;
  dashed?: boolean;
  dashSize?: number;
  gapSize?: number;
  dashScale?: number;
  dashOffset?: number;
  lineColorNode?: TslNode | null;
  lineWidthNode?: TslNode | null;
  dashSizeNode?: TslNode | null;
  gapSizeNode?: TslNode | null;
  dashScaleNode?: TslNode | null;
  dashOffsetNode?: TslNode | null;
}

// Clip each segment before the perspective divide. Keep its original endpoint
// fractions for interpolating colors and dash length through the near plane.
function project(b: NodeMaterialBuilder) {
  const view = highpModelViewMatrix.build(b),
    projection = cameraProjectionMatrix.build(b);
  const start = view.multiply(
    b.vec4(b.customAttribute("instanceStart", "vec3", "instance"), 1),
  );
  const end = view.multiply(
    b.vec4(b.customAttribute("instanceEnd", "vec3", "instance"), 1),
  );
  const near = cameraNear.build(b);
  const a = start.swizzle("z").negate(),
    z = end.swizzle("z").negate();
  const delta = z.subtract(a);
  const cut = near
    .subtract(a)
    .divide(delta.abs().compare(">", 1e-8).choose(delta, 1))
    .clamp();
  const low = a.compare("<", near).choose(cut, 0),
    high = z.compare("<", near).choose(cut, 1);
  const from = projection.multiply(start.mix(end, low));
  const to = projection.multiply(start.mix(end, high));
  const uv = b.uv();
  const along = uv.swizzle("y").clamp();
  return {
    from,
    to,
    along,
    fraction: low.mix(high, along),
    projection,
    hidden: a.max(z).compare("<", near),
  };
}

/** Instanced endpoint pairs expanded by a typed vertex graph on both native GPU backends. */
export class Line2NodeMaterial extends NodeMaterial {
  readonly isLine2NodeMaterial = true;
  override readonly type: string = "Line2NodeMaterial";
  resolution = new Vector2(1, 1);
  /** Physical surface extent for subview scaling. Zero retains explicit resolution. */
  readonly drawingBufferSize = new Vector2();
  linewidth = 1;
  worldUnits = false;
  dashed = false;
  dashSize = 1;
  gapSize = 1;
  dashScale = 1;
  dashOffset = 0;
  lineWidthNode: TslNode | null = null;
  dashSizeNode: TslNode | null = null;
  gapSizeNode: TslNode | null = null;
  dashScaleNode: TslNode | null = null;
  dashOffsetNode: TslNode | null = null;
  readonly #gradient = new WeakMap<NodeMaterialBuilder, ShaderExpression>();
  constructor(options?: Line2NodeMaterialParameters) {
    super();
    this.side = DoubleSide;
    if (options) this.setValues(options);
  }
  get lineColorNode() {
    return this.colorNode;
  }
  set lineColorNode(value: TslNode | null) {
    this.colorNode = value;
  }
  override setValues(options: Line2NodeMaterialParameters) {
    super.setValues(options);
    for (const name of [
      "linewidth",
      "dashSize",
      "gapSize",
      "dashScale",
      "dashOffset",
    ] as const)
      if (options[name] !== undefined)
        this[name] = surfaceScalar(options[name]);
    for (const name of ["worldUnits", "dashed"] as const)
      if (options[name] !== undefined) this[name] = flag(options[name]);
    for (const name of [
      "lineColorNode",
      "lineWidthNode",
      "dashSizeNode",
      "gapSizeNode",
      "dashScaleNode",
      "dashOffsetNode",
    ] as const)
      if (options[name] !== undefined) this[name] = options[name];
    if (options.resolution) this.resolution.copy(options.resolution);
  }
  protected override signature() {
    for (const n of [
      this.linewidth,
      this.dashScale,
      this.dashSize,
      this.gapSize,
    ])
      if (surfaceScalar(n) < 0)
        throw new RangeError(
          "Expected nonnegative width, scale and dash lengths.",
        );
    surfaceScalar(this.dashOffset);
    if (
      surfaceScalar(this.resolution.x) <= 0 ||
      surfaceScalar(this.resolution.y) <= 0
    )
      throw new RangeError("Expected positive line resolution.");
    if (this.positionNode || this.wireframe)
      throw new TypeError(
        "Wide lines require endpoint attributes and a solid triangle template.",
      );
    return [
      ...super.signature(),
      flag(this.dashed),
      flag(this.worldUnits),
      this.lineWidthNode,
      this.dashSizeNode,
      this.gapSizeNode,
      this.dashScaleNode,
      this.dashOffsetNode,
    ];
  }
  protected override vertex(b: NodeMaterialBuilder) {
    const { from, to, along, fraction, projection, hidden } = project(b);
    // ArrayCamera eyes can occupy differently-sized regions of the same surface.
    const frame = materialValue(b, () => this.drawingBufferSize);
    const surface = materialValue(b, () => this.resolution);
    const viewport = frame
      .swizzle("x")
      .compare(">", 0)
      .choose(
        cameraViewport
          .build(b)
          .swizzle("zw")
          .multiply(surface)
          .divide(frame.max(1)),
        surface,
      )
      .max(1);
    const width = (
      this.input(b, "lineWidthNode", this.lineWidthNode, "float") ??
      materialValue(b, () => this.linewidth)
    ).max(0);
    const screen = (p: ShaderExpression) =>
      p.swizzle("xy").divide(p.swizzle("w").max(1e-8));
    const delta = screen(to).subtract(screen(from)).multiply(viewport);
    const len = delta.length();
    const direction = len
      .compare("<", 1e-8)
      .choose([1, 0], delta.divide(len.max(1e-8)));
    const normal = b.vec2(
      direction.swizzle("y").negate(),
      direction.swizzle("x"),
    );
    const uv = b.uv();
    const transverse = uv.swizzle("x");
    const cap = uv.swizzle("y").subtract(along);
    let offset = normal.multiply(transverse);
    if (!this.dashed) offset = offset.add(direction.multiply(cap));
    const pos = from.mix(to, along);
    const displacement = this.worldUnits
      ? projection
          .multiply(b.vec4(offset.multiply(width.multiply(0.5)), 0, 0))
          .swizzle("xy")
      : offset.multiply(width).multiply(pos.swizzle("w")).divide(viewport);
    b.output.clipPosition = hidden.choose(
      [0, 0, -2, 1],
      pos.add(b.vec4(displacement, 0, 0)),
    );
    const mix = (key: string, type: "vec3" | "float") =>
      b.interpolate(
        b
          .customAttribute("instance" + key + "Start", type, "instance")
          .mix(
            b.customAttribute("instance" + key + "End", type, "instance"),
            fraction,
          ),
      );
    if (this.vertexColors) this.#gradient.set(b, mix("Color", "vec3"));
    if (this.dashed) {
      const length = (
        this.input(b, "dashSizeNode", this.dashSizeNode, "float") ??
        materialValue(b, () => this.dashSize)
      ).max(0);
      const gap = (
        this.input(b, "gapSizeNode", this.gapSizeNode, "float") ??
        materialValue(b, () => this.gapSize)
      ).max(0);
      b.output.coverage = shaderLineDashMask(b, {
        distance: mix("Distance", "float"),
        scale:
          this.input(b, "dashScaleNode", this.dashScaleNode, "float") ??
          materialValue(b, () => this.dashScale),
        offset:
          this.input(b, "dashOffsetNode", this.dashOffsetNode, "float") ??
          materialValue(b, () => this.dashOffset),
        length: length.add(length.add(gap).compare("==", 0)),
        gap,
      });
    } else {
      const circle = b.vec2(transverse, cap);
      b.output.coverage = circle.dot(circle).compare("<=", 1);
    }
  }
  protected override vertexColor(b: NodeMaterialBuilder) {
    return b.vec4(this.#gradient.get(b)!, 1);
  }
}
