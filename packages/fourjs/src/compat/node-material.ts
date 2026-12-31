import {
  createMatcapMaterial,
  createNormalMaterial,
  NodeMaterialBuilder,
  type NodeMaterial as NativeGraph,
  type NodeMaterialOptions,
  type ShaderExpression,
} from "@fourjs/materials";
import {
  Texture as NativeTexture,
  GGX_DFG_LUT_SIZE,
  ggxDfgLutBytes,
} from "@fourjs/render";
import { Color, type ColorRepresentation } from "./basic.js";
import { hemisphereHook } from "./classic-lights.js";
import { GraphMaterial } from "./graph-material.js";
import type { MaterialParameters } from "./material.js";
import { alphaThreshold, flag, TextureBinding } from "./surface-materials.js";
import type { Texture } from "./texture.js";
import { snapshot, type TslNode } from "./tsl-core.js";
import { withMaterialContext } from "./tsl-material-context.js";
import { bindTslTextures, tslTextureChannelsChanged } from "./tsl-textures.js";
import { bindTslStorage } from "./tsl-storage-registry.js";
import { bindTslUniforms } from "./tsl-uniforms.js";

/** Typed graph inputs. A fragment override replaces the complete surface, including lighting. */
export interface NodeMaterialParameters extends MaterialParameters {
  color?: ColorRepresentation;
  colorNode?: TslNode | null;
  positionNode?: TslNode | null;
  opacityNode?: TslNode | null;
  fragmentNode?: TslNode | null;
  vertexColors?: boolean;
  alphaTest?: number;
  map?: Texture | null;
}

function rgba(b: NodeMaterialBuilder, value: TslNode, name: string) {
  const expr = snapshot(value)(b);
  switch (b.typeOf(expr)) {
    case "float":
      return b.vec4(expr, expr, expr, 1);
    case "vec3":
      return b.vec4(expr, 1);
    case "vec4":
      return expr;
    default:
      throw new TypeError("Use float, vec3 or vec4 for " + name + ".");
  }
}

/** Owns one compiled graph and any generated lookup texture. Authored nodes and textures are borrowed. */
export class NodeMaterial extends GraphMaterial {
  readonly isNodeMaterial = true;
  override readonly type: string = "NodeMaterial";
  readonly color = new Color();
  colorNode: TslNode | null = null;
  /** Object-local vertex position, before the model and camera transforms. */
  positionNode: TslNode | null = null;
  opacityNode: TslNode | null = null;
  fragmentNode: TslNode | null = null;
  vertexColors = false;
  alphaTest = 0;
  protected readonly albedo = new TextureBinding("map");
  protected readonly maps = [this.albedo];
  #compiled?: readonly unknown[];
  #lookup?: NativeTexture;

  constructor(options?: NodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
  get map() {
    return this.albedo.value;
  }
  set map(value: Texture | null) {
    this.albedo.value = value;
  }

  override setValues(options: NodeMaterialParameters) {
    super.setValues(options);
    if (options.color !== undefined) this.color.set(options.color);
    if (options.map !== undefined) this.map = options.map;
    if (options.vertexColors !== undefined)
      this.vertexColors = flag(options.vertexColors);
    if (options.alphaTest !== undefined)
      this.alphaTest = alphaThreshold(options.alphaTest);
    for (const name of [
      "positionNode",
      "colorNode",
      "opacityNode",
      "fragmentNode",
    ] as const)
      if (options[name] !== undefined) this[name] = options[name];
  }
  override clone(): this {
    return super.clone() as this;
  }
  override toJSON(): never {
    throw new TypeError(
      "Live TSL expressions cannot be embedded in material JSON.",
    );
  }
  protected signature(): unknown[] {
    return [
      this.version,
      this.positionNode,
      this.fragmentNode,
      this.colorNode,
      this.opacityNode,
      this.transparent,
      this.alphaToCoverage,
      flag(this.vertexColors),
      alphaThreshold(this.alphaTest),
      ...(!this.colorNode ? this.color.native : []),
    ];
  }
  protected input(
    b: NodeMaterialBuilder,
    name: string,
    node: TslNode | null,
    type: "vec3" | "float",
  ): ShaderExpression | undefined {
    if (node === null) return;
    const value = snapshot(node)(b);
    if (b.typeOf(value) !== type)
      throw new TypeError("Use " + type + " for " + name + ".");
    return value;
  }
  protected position(b: NodeMaterialBuilder) {
    return this.input(b, "positionNode", this.positionNode, "vec3");
  }
  protected coverage(b: NodeMaterialBuilder) {
    return this.input(b, "opacityNode", this.opacityNode, "float");
  }
  protected tint(b: NodeMaterialBuilder) {
    return this.colorNode ? rgba(b, this.colorNode, "colorNode") : undefined;
  }
  /** Stroke templates interpolate their own endpoint colors instead of the base vertex attribute. */
  protected vertexColor(builder: NodeMaterialBuilder) {
    return builder.attribute("color");
  }
  protected vertex(builder: NodeMaterialBuilder) {
    const position = this.position(builder);
    if (position)
      builder.output.positionOffset = position.subtract(
        builder.attribute("position"),
      );
  }
  protected compileUnlit(
    builder: NodeMaterialBuilder,
    options: NodeMaterialOptions,
  ) {
    return builder.build(options);
  }
  protected unlit() {
    const builder = new NodeMaterialBuilder();
    this.vertex(builder);
    if (this.fragmentNode) {
      builder.output.color = rgba(builder, this.fragmentNode, "fragmentNode");
    } else {
      const tint = this.tint(builder);
      let color = tint ?? builder.constant([...this.color.native, 1]);
      if (!tint && this.map) {
        const uv = builder
          .constant(Array.from(this.map.matrix.elements))
          .multiply(builder.vec3(builder.uv(), 1))
          .swizzle("xy");
        color = color.multiply(builder.sampler("map", uv));
      }
      if (this.vertexColors) color = color.multiply(this.vertexColor(builder));
      const opacity =
        this.transparent || this.alphaTest ? this.coverage(builder) : undefined;
      if (opacity)
        color = builder.vec4(
          color.swizzle("xyz"),
          color.swizzle("w").multiply(opacity),
        );
      if (this.alphaTest)
        builder.alphaDiscard = {
          cutoff: this.alphaTest,
          discardEqual: true,
          smooth: this.alphaToCoverage,
          opaque: !this.transparent,
        };
      else if (!this.transparent) color = builder.vec4(color.swizzle("xyz"), 1);
      builder.output.color = color;
    }
    return {
      builder,
      graph: this.compileUnlit(builder, {
        transparent: this.transparent,
        textures:
          this.albedo.native && !this.colorNode && !this.fragmentNode
            ? { map: this.albedo.native }
            : undefined,
      }),
    };
  }
  protected surface(): {
    builder: NodeMaterialBuilder;
    graph: NativeGraph;
    lit?: boolean;
  } {
    return this.unlit();
  }
  override get native() {
    const state = this.signature();
    let changed = false;
    for (const map of this.maps) if (map.prepare()) changed = true;
    if (
      !this.nativeMaterial ||
      changed ||
      tslTextureChannelsChanged(this.nativeMaterial) ||
      this.#compiled?.length !== state.length ||
      state.some((value, i) => value !== this.#compiled?.[i])
    ) {
      const {
        builder,
        graph: next,
        lit,
      } = withMaterialContext(this, () =>
        this.fragmentNode ? { ...this.unlit(), lit: false } : this.surface(),
      );
      let lookup: NativeTexture | undefined;
      try {
        bindTslUniforms(builder, next, lit ? hemisphereHook(next) : undefined);
        bindTslTextures(builder, next);
        bindTslStorage(builder, next);
        if (
          next.reflection.textures.some(
            (texture) => texture.name === "fourDfgLut",
          )
        ) {
          lookup =
            this.#lookup ??
            new NativeTexture({
              width: GGX_DFG_LUT_SIZE,
              height: GGX_DFG_LUT_SIZE,
              format: "rgba16float",
              filter: "linear",
              data: ggxDfgLutBytes(),
            });
          next.setTexture("fourDfgLut", lookup);
        }
      } catch (error) {
        if (lookup !== this.#lookup) lookup?.dispose();
        next.dispose();
        throw error;
      }
      this.nativeMaterial?.dispose();
      if (lookup !== this.#lookup) this.#lookup?.dispose();
      this.#lookup = lookup;
      this.nativeMaterial = next;
      for (const map of this.maps) map.commit();
      this.#compiled = state;
    }
    return this.syncGraph(this.nativeMaterial, this.graphOpacity());
  }
  protected graphOpacity() {
    return !this.fragmentNode && this.transparent && !this.opacityNode
      ? this.opacity
      : 1;
  }
  override dispose() {
    this.#lookup?.dispose();
    this.#lookup = undefined;
    this.#compiled = undefined;
    for (const map of this.maps) map.release();
    super.dispose();
  }
}

/** Color, opacity and vertex inputs for the unlit mesh surface. */
export type MeshBasicNodeMaterialParameters = NodeMaterialParameters;

/** Basic unlit surface accepting deferred numeric color and opacity expressions. */
export class MeshBasicNodeMaterial extends NodeMaterial {
  readonly isMeshBasicNodeMaterial = true;
  override readonly type = "MeshBasicNodeMaterial";
}

/** Camera-space shading normal shared by lit and visualization surfaces. */
export interface MeshNormalNodeMaterialParameters extends NodeMaterialParameters {
  normalNode?: TslNode | null;
  flatShading?: boolean;
}

/** Shared authoring state for surfaces with camera-space normal overrides. */
export abstract class NormalNodeSurface extends NodeMaterial {
  normalNode: TslNode | null = null;
  flatShading = false;
  protected override signature() {
    return [
      ...super.signature(),
      this.side,
      flag(this.flatShading),
      this.normalNode,
    ];
  }
  override setValues(options: MeshNormalNodeMaterialParameters) {
    super.setValues(options);
    if (options.normalNode !== undefined) this.normalNode = options.normalNode;
    if (options.flatShading !== undefined)
      this.flatShading = flag(options.flatShading);
  }
  protected parameters() {
    return {
      ...this.renderState,
      blendMode: "source-over" as const,
      color: this.color.native,
      vertexColors: this.vertexColors,
      flatShading: this.flatShading,
      alphaCutoff: this.alphaTest,
      map: this.albedo.native,
      mapTransform: this.albedo.transform,
    };
  }
  protected inputs(b: NodeMaterialBuilder) {
    return {
      position: this.position(b),
      opacity: this.coverage(b),
      normal: this.input(b, "normalNode", this.normalNode, "vec3"),
      color: this.tint(b),
    };
  }
}

/** Display packed view normals, decoded from sRGB to the linear working space. */
export class MeshNormalNodeMaterial extends NormalNodeSurface {
  readonly isMeshNormalNodeMaterial = true;
  override readonly type = "MeshNormalNodeMaterial";
  constructor(options?: MeshNormalNodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
  protected override graphOpacity() {
    return !this.opacityNode && !this.fragmentNode ? this.opacity : 1;
  }
  protected override surface() {
    let builder!: NodeMaterialBuilder;
    const graph = createNormalMaterial(
      {
        ...this.renderState,
        blendMode: "source-over",
        flatShading: this.flatShading,
        packedColorSpace: "srgb",
        preserveOpacity: true,
      },
      (b) => {
        builder = b;
        return {
          position: this.position(b),
          normal: this.input(b, "normalNode", this.normalNode, "vec3"),
          opacity: this.coverage(b),
        };
      },
    );
    return { builder, graph };
  }
}

/** View-dependent capture texture for a mesh with optional authored normal. */
export interface MeshMatcapNodeMaterialParameters extends MeshNormalNodeMaterialParameters {
  matcap?: Texture | null;
}

/** Shade a surface from a spherical material capture or a procedural gradient. */
export class MeshMatcapNodeMaterial extends NormalNodeSurface {
  readonly isMeshMatcapNodeMaterial = true;
  override readonly type = "MeshMatcapNodeMaterial";
  readonly #capture = new TextureBinding("matcap");
  constructor(options?: MeshMatcapNodeMaterialParameters) {
    super();
    this.maps.push(this.#capture);
    if (options) this.setValues(options);
  }
  get matcap() {
    return this.#capture.value;
  }
  set matcap(value: Texture | null) {
    this.#capture.value = value;
  }
  override setValues(options: MeshMatcapNodeMaterialParameters) {
    super.setValues(options);
    if (options.matcap !== undefined) this.matcap = options.matcap;
  }
  protected override surface() {
    let builder!: NodeMaterialBuilder;
    const graph = createMatcapMaterial(
      {
        ...this.parameters(),
        matcap: this.#capture.native,
        color: [...this.color.native, 1],
      },
      (b) => {
        builder = b;
        return this.inputs(b);
      },
    );
    return { builder, graph };
  }
}
