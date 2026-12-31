import {
  type NodeMaterialBuilder,
  type NodeMaterialOptions,
  SHADER_LIGHT_SLOTS,
  ShaderPointMaterial,
  shaderLineDashMask,
  shaderPointSpriteNodeClipPosition,
  shaderSpriteNodeClipPosition,
} from "@fourjs/materials";
import { DoubleSide } from "./material.js";
import { NodeMaterial, type NodeMaterialParameters } from "./node-material.js";
import { flag, surfaceScalar } from "./surface-materials.js";
import { cameraProjectionMatrix, cameraViewport } from "./tsl-attributes.js";
import { snapshot, type TslNode } from "./tsl-core.js";
import { materialValue } from "./tsl-uniforms.js";
import { normalWorldGeometry } from "./tsl-uv.js";

/** Color and position overrides on native line primitives. */
export type LineBasicNodeMaterialParameters = NodeMaterialParameters;

/** A one-pixel unlit line shaded with a typed surface graph. */
export class LineBasicNodeMaterial extends NodeMaterial {
  readonly isLineBasicNodeMaterial = true;
  override readonly type: string = "LineBasicNodeMaterial";
}

/** A repeating fragment mask over the interpolated lineDistance stream. */
export interface LineDashedNodeMaterialParameters extends LineBasicNodeMaterialParameters {
  scale?: number;
  dashSize?: number;
  gapSize?: number;
  dashOffset?: number;
  scaleNode?: TslNode | null;
  dashSizeNode?: TslNode | null;
  gapSizeNode?: TslNode | null;
  dashOffsetNode?: TslNode | null;
}

/** Draw dashes in path-length units. Compute the line distances before drawing. */
export class LineDashedNodeMaterial extends LineBasicNodeMaterial {
  readonly isLineDashedNodeMaterial = true;
  override readonly type = "LineDashedNodeMaterial";
  scale = 1;
  dashSize = 3;
  gapSize = 1;
  dashOffset = 0;
  scaleNode: TslNode | null = null;
  dashSizeNode: TslNode | null = null;
  gapSizeNode: TslNode | null = null;
  dashOffsetNode: TslNode | null = null;
  constructor(options?: LineDashedNodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
  override setValues(options: LineDashedNodeMaterialParameters) {
    super.setValues(options);
    for (const key of ["scale", "dashSize", "gapSize", "dashOffset"] as const)
      if (options[key] !== undefined) this[key] = options[key];
    for (const key of [
      "scaleNode",
      "dashSizeNode",
      "gapSizeNode",
      "dashOffsetNode",
    ] as const)
      if (options[key] !== undefined) this[key] = options[key];
  }
  protected override signature() {
    if (
      surfaceScalar(this.dashSize) < 0 ||
      surfaceScalar(this.gapSize) < 0 ||
      surfaceScalar(this.scale) < 0
    )
      throw new RangeError("Expected nonnegative dash sizes and scale.");
    surfaceScalar(this.dashOffset);
    return [
      ...super.signature(),
      this.scaleNode,
      this.dashSizeNode,
      this.gapSizeNode,
      this.dashOffsetNode,
    ];
  }
  protected override vertex(b: NodeMaterialBuilder) {
    super.vertex(b);
    if (this.fragmentNode) return;
    const length = (
      this.input(b, "dashSizeNode", this.dashSizeNode, "float") ??
      materialValue(b, () => this.dashSize)
    ).max(0);
    const gap = (
      this.input(b, "gapSizeNode", this.gapSizeNode, "float") ??
      materialValue(b, () => this.gapSize)
    ).max(0);
    // A zero period is a solid line. Keep the divisor positive in both shader branches.
    b.output.coverage = shaderLineDashMask(b, {
      distance: b.customAttribute("lineDistance", "float", "vertex"),
      scale:
        this.input(b, "scaleNode", this.scaleNode, "float") ??
        materialValue(b, () => this.scale),
      offset:
        this.input(b, "dashOffsetNode", this.dashOffsetNode, "float") ??
        materialValue(b, () => this.dashOffset),
      length: length.add(length.add(gap).compare("==", 0)),
      gap,
    });
  }
}

/** A local sprite center, radians and a scalar or two-component scale. */
export interface SpriteNodeMaterialParameters extends NodeMaterialParameters {
  rotation?: number;
  rotationNode?: TslNode | null;
  scaleNode?: TslNode | null;
  sizeAttenuation?: boolean;
}

function extent(b: NodeMaterialBuilder, node: TslNode | null, name: string) {
  if (node === null) return;
  const value = snapshot(node)(b);
  const type = b.typeOf(value);
  if (type !== "float" && type !== "vec2")
    throw new TypeError("Use float or vec2 for " + name + ".");
  return value;
}

/** Billboard shaded from the original object transform, including its scale. */
export class SpriteNodeMaterial extends NodeMaterial {
  readonly isSpriteNodeMaterial = true;
  override readonly type: string = "SpriteNodeMaterial";
  rotation = 0;
  rotationNode: TslNode | null = null;
  scaleNode: TslNode | null = null;
  sizeAttenuation = true;
  constructor(options?: SpriteNodeMaterialParameters) {
    super();
    this.transparent = true;
    if (options) this.setValues(options);
  }
  override setValues(options: SpriteNodeMaterialParameters) {
    super.setValues(options);
    if (options.rotation !== undefined) this.rotation = options.rotation;
    if (options.rotationNode !== undefined)
      this.rotationNode = options.rotationNode;
    if (options.scaleNode !== undefined) this.scaleNode = options.scaleNode;
    if (options.sizeAttenuation !== undefined)
      this.sizeAttenuation = options.sizeAttenuation;
  }
  protected override signature() {
    surfaceScalar(this.rotation);
    return [
      ...super.signature(),
      this.rotationNode,
      this.scaleNode,
      flag(this.sizeAttenuation),
    ];
  }
  protected spriteInputs(b: NodeMaterialBuilder) {
    return {
      scaleNode: extent(b, this.scaleNode, "scaleNode"),
      rotationNode:
        this.input(b, "rotationNode", this.rotationNode, "float") ??
        materialValue(b, () => this.rotation),
    };
  }
  protected override vertex(b: NodeMaterialBuilder) {
    b.output.clipPosition = shaderSpriteNodeClipPosition(b, [0, 0, 0], {
      ...this.spriteInputs(b),
      positionNode: this.position(b),
      sizeAttenuation: this.sizeAttenuation,
      projectionMatrix: cameraProjectionMatrix.build(b),
    });
  }
}

/** A sprite-drawn point may use a scalar diameter or a pair of pixel dimensions. */
export interface PointsNodeMaterialParameters extends SpriteNodeMaterialParameters {
  size?: number;
  sizeNode?: TslNode | null;
}

/** PointCloud material using repeated centers and projected, independently sized point quads. */
export class PointsNodeMaterial extends SpriteNodeMaterial {
  readonly isPointsNodeMaterial = true;
  override readonly type = "PointsNodeMaterial";
  size = 1;
  sizeNode: TslNode | null = null;
  constructor(options?: PointsNodeMaterialParameters) {
    super();
    this.transparent = false;
    this.side = DoubleSide;
    if (options) this.setValues(options);
  }
  override setValues(options: PointsNodeMaterialParameters) {
    super.setValues(options);
    if (options.size !== undefined) this.size = options.size;
    if (options.sizeNode !== undefined) this.sizeNode = options.sizeNode;
  }
  protected override signature() {
    if (surfaceScalar(this.size) < 0)
      throw new RangeError("Point size must be nonnegative.");
    return [...super.signature(), this.sizeNode];
  }
  protected override vertex(b: NodeMaterialBuilder) {
    const viewport = cameraViewport.build(b).swizzle("zw");
    const center = this.position(b) ?? b.attribute("position");
    let size =
      extent(b, this.sizeNode, "sizeNode") ?? materialValue(b, () => this.size);
    if (this.sizeAttenuation) {
      const clip = b.modelViewProjection().multiply(b.vec4(center, 1));
      const perspective = cameraProjectionMatrix
        .build(b)
        .multiply([0, 0, 0, 1])
        .swizzle("w")
        .compare("==", 0);
      const attenuated = viewport
        .swizzle("y")
        .multiply(0.5)
        .divide(clip.swizzle("w").max(1e-8));
      size = size.multiply(perspective.choose(attenuated, 1));
    }
    b.output.clipPosition = shaderPointSpriteNodeClipPosition(
      b,
      center,
      size,
      viewport,
      {
        ...this.spriteInputs(b),
        cornerPosition: b.uv().subtract(0.5),
      },
    );
  }
  protected override compileUnlit(
    b: NodeMaterialBuilder,
    options: NodeMaterialOptions,
  ) {
    return new ShaderPointMaterial(b.graph(), {
      ...options,
      projectCenters: true,
      size: this.size,
      sizeAttenuation: this.sizeAttenuation,
    });
  }
  override get native() {
    const graph = super.native as ShaderPointMaterial;
    graph.size = this.size;
    return graph;
  }
}

/** Shadow tint and alpha expressions on a transparent receiver. */
export type ShadowNodeMaterialParameters = NodeMaterialParameters;

/** Composite only the fraction of incident light hidden by the scene's shadow maps. */
export class ShadowNodeMaterial extends NodeMaterial {
  readonly isShadowNodeMaterial = true;
  override readonly type = "ShadowNodeMaterial";
  constructor(options?: ShadowNodeMaterialParameters) {
    super();
    this.color.setHex(0);
    this.transparent = true;
    if (options) this.setValues(options);
  }
  protected override coverage(b: NodeMaterialBuilder) {
    const authored = this.position(b);
    const position = b
      .modelMatrix()
      .multiply(
        b.vec4(authored ? b.interpolate(authored) : b.attribute("position"), 1),
      )
      .swizzle("xyz");
    const normal = normalWorldGeometry.build(b);
    let visible = b.directionalShadow(position, normal);
    for (let i = 1; i <= SHADER_LIGHT_SLOTS; i++)
      visible = visible.multiply(b.lightShadow(i, position, normal));
    const opacity = super.coverage(b);
    return opacity ? visible.oneMinus().multiply(opacity) : visible.oneMinus();
  }
}
