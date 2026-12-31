import {
  ShaderGraphBuilder,
  ShaderSubBuilds,
  applyShaderClipping,
  shaderRTT,
  type ShaderExpression,
  type ShaderRTTOptions,
  type ShaderValueType,
} from "@fourjs/materials";
import {
  PassNode as NativePassNode,
  ShaderReflector,
  ShaderRenderTexture,
  ToonOutlinePassNode as NativeToonOutlinePassNode,
  shaderReflectorSample,
  shaderRenderOutput,
  type PassNodeOptions,
  type PassNodeScope,
  type RenderTarget,
  type RenderTargetTexture,
  type Renderer as NativeRenderer,
  type ScreenEffectRenderer,
  type ShaderReflectorOptions,
  type ShaderReflectorOutput,
  type ShaderReflectorRenderer,
  type ShaderToneMappingOperator,
  type ToonOutlinePassOptions,
} from "@fourjs/render";
import type { Vector4 } from "@fourjs/math";
import type { Camera } from "./cameras.js";
import type { Plane } from "./math.js";
import type { Object3D } from "./object3d.js";
import { backgroundValue, velocityValue } from "./tsl-attribute-bindings.js";
import { positionLocal } from "./tsl-uv.js";
import {
  node,
  snapshot,
  uv,
  vec4,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";
import { texture, type TslTextureNode } from "./tsl-textures.js";

type CompatOrNativeRenderer =
  | Pick<NativeRenderer, "render">
  | { readonly native: Pick<NativeRenderer, "render"> };

function unwrapRenderer(
  renderer: CompatOrNativeRenderer,
): Pick<NativeRenderer, "render"> {
  return "native" in renderer ? renderer.native : renderer;
}

/** Compat wrapper over native `@fourjs/render` PassNode accepting compat Scene/Camera objects. */
class CompatPassNode {
  static readonly COLOR = NativePassNode.COLOR;
  static readonly DEPTH = NativePassNode.DEPTH;

  readonly isPassNode = true;
  readonly native: NativePassNode;
  readonly scene: Object3D;
  readonly camera: Camera;

  constructor(
    scope: PassNodeScope | string,
    scene: Object3D,
    camera: Camera,
    options: PassNodeOptions = {},
    nativeOverride?: NativePassNode,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.native =
      nativeOverride ??
      new NativePassNode(scope, scene.native, camera.native, options);
  }

  get scope(): PassNodeScope {
    return this.native.scope;
  }
  get options(): PassNodeOptions {
    return this.native.options;
  }
  get renderTarget(): RenderTarget {
    return this.native.renderTarget;
  }
  getTexture(name = "output"): RenderTargetTexture {
    return this.native.getTexture(name);
  }
  getPreviousTexture(name = "output"): RenderTargetTexture {
    return this.native.getPreviousTexture(name);
  }
  toggleTexture(name = "output"): void {
    this.native.toggleTexture(name);
  }
  getTextureNode(name = "output"): TslTextureNode {
    return texture(this.native.getTexture(name));
  }
  getPreviousTextureNode(name = "output"): TslTextureNode {
    return texture(this.native.getPreviousTexture(name));
  }
  setResolutionScale(scale: number): this {
    this.native.setResolutionScale(scale);
    return this;
  }
  getResolutionScale(): number {
    return this.native.getResolutionScale();
  }
  setResolution(scale: number): this {
    this.native.setResolution(scale);
    return this;
  }
  getResolution(): number {
    return this.native.getResolution();
  }
  setViewport(rect: Pick<Vector4, "x" | "y" | "z" | "w"> | null): void;
  setViewport(x: number, y: number, width: number, height: number): void;
  setViewport(
    x: number | Pick<Vector4, "x" | "y" | "z" | "w"> | null,
    y?: number,
    width?: number,
    height?: number,
  ): void {
    if (typeof x === "number") this.native.setViewport(x, y!, width!, height!);
    else this.native.setViewport(x);
  }
  setSize(width: number, height: number): void {
    this.native.setSize(width, height);
  }
  render(renderer: CompatOrNativeRenderer): void {
    this.native.render(unwrapRenderer(renderer));
  }
  dispose(): void {
    this.native.dispose();
  }
}

/** Compat wrapper over native `@fourjs/render` ToonOutlinePassNode. */
class CompatToonOutlinePassNode extends CompatPassNode {
  readonly isToonOutlinePassNode = true;
  declare readonly native: NativeToonOutlinePassNode;

  constructor(
    scene: Object3D,
    camera: Camera,
    colorNode?: readonly [number, number, number],
    thicknessNode?: number,
    alphaNode?: number,
    options: ToonOutlinePassOptions = {},
  ) {
    const native = new NativeToonOutlinePassNode(
      scene.native,
      camera.native,
      colorNode,
      thicknessNode,
      alphaNode,
      options,
    );
    super(CompatPassNode.COLOR, scene, camera, options, native);
  }

  get colorNode(): readonly [number, number, number] {
    return this.native.colorNode;
  }
  get thicknessNode(): number {
    return this.native.thicknessNode;
  }
  get alphaNode(): number {
    return this.native.alphaNode;
  }
}

/** Create a color scene render pass backed by native `@fourjs/render`. */
function compatPass(
  scene: Object3D,
  camera: Camera,
  options: PassNodeOptions = {},
): CompatPassNode {
  return new CompatPassNode(CompatPassNode.COLOR, scene, camera, options);
}

/** Create a depth scene render pass backed by native `@fourjs/render`. */
function compatDepthPass(
  scene: Object3D,
  camera: Camera,
  options: PassNodeOptions = {},
): CompatPassNode {
  return new CompatPassNode(CompatPassNode.DEPTH, scene, camera, options);
}

/** Select a texture from a PassNode as a TSL texture node. */
function compatPassTexture(
  passNode: CompatPassNode,
  passTex: RenderTargetTexture,
): TslTextureNode {
  if (!(passNode instanceof CompatPassNode))
    throw new TypeError(
      "passTexture takes (pass, texture), not (texture, pass).",
    );
  return texture(passTex);
}

/** Create a toon outline pass backed by native `@fourjs/render`. */
function compatToonOutlinePass(
  scene: Object3D,
  camera: Camera,
  color?: readonly [number, number, number],
  thickness?: number,
  alpha?: number,
  options: ToonOutlinePassOptions = {},
): CompatToonOutlinePassNode {
  return new CompatToonOutlinePassNode(
    scene,
    camera,
    color,
    thickness,
    alpha,
    options,
  );
}

export {
  CompatPassNode as PassNode,
  CompatToonOutlinePassNode as ToonOutlinePassNode,
  compatPass as pass,
  compatDepthPass as depthPass,
  compatPassTexture as passTexture,
  compatToonOutlinePass as toonOutlinePass,
};

/** Options accepted by compat ReflectorNode / reflector(). */
export interface CompatReflectorOptions extends Omit<
  ShaderReflectorOptions,
  "target"
> {
  target?: Object3D;
}

/** Planar reflection capture node backed by native `@fourjs/render` ShaderReflector. */
export class ReflectorNode {
  readonly isReflectorNode = true;
  readonly native: ShaderReflector;
  #target?: Object3D;

  constructor(options: CompatReflectorOptions = {}) {
    this.#target = options.target;
    this.native = new ShaderReflector({
      ...options,
      target: options.target?.native,
    });
  }

  get target(): Object3D | undefined {
    return this.#target;
  }
  set target(value: Object3D | undefined) {
    this.#target = value;
    this.native.target = value?.native;
  }
  get resolutionScale(): number {
    return this.native.resolutionScale;
  }
  get bounces(): boolean {
    return this.native.bounces;
  }
  get capture(): RenderTarget {
    return this.native.capture;
  }
  get uvProjection() {
    return this.native.uvProjection;
  }
  get flipY(): boolean {
    return this.native.flipY;
  }
  update(
    renderer:
      ShaderReflectorRenderer | { readonly native: ShaderReflectorRenderer },
    scene: Object3D,
    camera: Camera,
    output: ShaderReflectorOutput,
  ): boolean {
    const host = "native" in renderer ? renderer.native : renderer;
    return this.native.update(host, scene.native, camera.native, output);
  }
  dispose(): void {
    this.native.dispose();
  }
}

/** TSL planar reflector node sampling the captured reflection target. */
export type TslReflectorNode = TslNode & {
  readonly isReflectorNode: true;
  readonly reflector: ReflectorNode;
  target: Object3D | undefined;
  update: ReflectorNode["update"];
  dispose(): void;
};

/** Create a planar reflection TSL node backed by native ShaderReflector. */
export function reflector(
  options: CompatReflectorOptions = {},
): TslReflectorNode {
  const impl = new ReflectorNode(options);
  return node(
    (b) => shaderReflectorSample(b, impl.capture.colorTexture),
    false,
    undefined,
    {
      isReflectorNode: true,
      reflector: impl,
      get target() {
        return impl.target;
      },
      set target(value: Object3D | undefined) {
        impl.target = value;
      },
      update: impl.update.bind(impl),
      dispose: impl.dispose.bind(impl),
    },
  ) as TslReflectorNode;
}

/** Render-to-texture node backed by native `shaderRTT` and `ShaderRenderTexture`. */
export class RTTNode {
  readonly isRTTNode = true;
  readonly width: number;
  readonly height: number;
  readonly native: ShaderRenderTexture;

  constructor(
    sourceNode: TslInput,
    width: number | null = null,
    height: number | null = null,
    options: ShaderRTTOptions = {},
  ) {
    const builder = new ShaderGraphBuilder("screen");
    const rttSpec = shaderRTT(
      builder,
      vec4(sourceNode).build(builder),
      width,
      height,
      options,
    );
    this.width = rttSpec.width;
    this.height = rttSpec.height;
    this.native = new ShaderRenderTexture(rttSpec.content, {
      size: width !== null && height !== null ? [width, height] : undefined,
      resolutionScale: rttSpec.resolutionScale,
      autoUpdate: rttSpec.autoUpdate,
    });
  }

  get autoUpdate(): boolean {
    return this.native.autoUpdate;
  }
  set autoUpdate(value: boolean) {
    this.native.autoUpdate = value;
  }
  get resolutionScale(): number {
    return this.native.resolutionScale;
  }
  set resolutionScale(scale: number) {
    this.native.resolutionScale = scale;
  }
  getResolutionScale(): number {
    return this.native.getResolutionScale();
  }
  setResolutionScale(scale: number): this {
    this.native.setResolutionScale(scale);
    return this;
  }
  setSize(width: number, height: number): void {
    this.native.setSize(width, height);
  }
  update(
    renderer: ScreenEffectRenderer | { readonly native: ScreenEffectRenderer },
    source: RenderTargetTexture,
  ): RenderTargetTexture {
    const host = "native" in renderer ? renderer.native : renderer;
    return this.native.update(host, source);
  }
  getTextureNode(): TslTextureNode {
    return texture(this.native.target.colorTexture);
  }
  dispose(): void {
    this.native.dispose();
  }
}

/** Render a TSL expression into an offscreen render-target texture. */
export function rtt(
  sourceNode: TslInput,
  width: number | null = null,
  height: number | null = null,
  options: ShaderRTTOptions = {},
): RTTNode {
  return new RTTNode(sourceNode, width, height, options);
}

/** Convert a TSL expression into a render-target texture node. */
export function convertToTexture(
  sourceNode: TslInput,
  width: number | null = null,
  height: number | null = null,
  options: ShaderRTTOptions = {},
): RTTNode {
  return new RTTNode(sourceNode, width, height, options);
}

const TONE_MAP_OPS: Readonly<Record<number, ShaderToneMappingOperator>> = {
  0: "none",
  1: "linear",
  2: "reinhard",
  3: "cineon",
  4: "aces-filmic",
  6: "agx",
  7: "neutral",
};

/** Applies tone mapping and output color space conversion backed by native `shaderRenderOutput`. */
export class RenderOutputNode {
  readonly isRenderOutputNode = true;
  readonly colorNode: TslInput;
  readonly toneMapping: number;
  readonly outputColorSpace: string;

  constructor(colorNode: TslInput, toneMapping = 0, outputColorSpace = "") {
    this.colorNode = colorNode;
    this.toneMapping = toneMapping;
    this.outputColorSpace = outputColorSpace;
  }

  toNode(): TslNode {
    const read = snapshot(this.colorNode);
    const op = TONE_MAP_OPS[this.toneMapping] ?? "none";
    const space = this.outputColorSpace === "srgb" ? "srgb" : null;
    return node((b) =>
      shaderRenderOutput(b, b.vec4(read(b)), {
        toneMapping: op,
        outputColorSpace: space,
      }),
    );
  }
}

/** Live scene background intensity uniform backed by native ShaderBackgroundBindings. */
export const backgroundIntensity: TslNode =
  /* @__PURE__ */ backgroundValue("intensity");

/** Live scene background blurriness uniform backed by native ShaderBackgroundBindings. */
export const backgroundBlurriness: TslNode =
  /* @__PURE__ */ backgroundValue("blurriness");

/** Live scene background rotation matrix backed by native ShaderBackgroundBindings. */
export const backgroundRotation: TslNode =
  /* @__PURE__ */ backgroundValue("rotation");

/** Screen-space NDC motion vector backed by native ShaderVelocityBindings. */
export const velocity: TslNode = /* @__PURE__ */ velocityValue();

/** Previous-frame local vertex position (defaults to current local position). */
export const positionPrevious: TslNode = positionLocal;

type PlaneInput = Plane | TslInput;

function planeOperand(
  b: ShaderGraphBuilder,
  plane: PlaneInput,
): ShaderExpression {
  if (
    plane &&
    typeof plane === "object" &&
    "normal" in plane &&
    "constant" in plane
  ) {
    const p = plane as Plane;
    return b.constant([p.normal.x, p.normal.y, p.normal.z, p.constant]);
  }
  return snapshot(plane as TslInput)(b);
}

function makeClippingNode(
  mode: "fragment" | "alpha" | "hardware",
  unionPlanes: readonly PlaneInput[],
  intersectionPlanes: readonly PlaneInput[] = [],
  position: TslInput = positionLocal,
): TslNode {
  const readPos = snapshot(position);
  return node((b) => {
    applyShaderClipping(b, readPos(b), {
      union: unionPlanes.map((p) => planeOperand(b, p)),
      intersection: intersectionPlanes.map((p) => planeOperand(b, p)),
      mode,
    });
    return b.output.coverage ?? b.constant(1);
  });
}

/** Apply fragment clipping planes backed by native `applyShaderClipping`. */
export function clipping(
  unionPlanes: readonly PlaneInput[] = [],
  intersectionPlanes: readonly PlaneInput[] = [],
  position: TslInput = positionLocal,
): TslNode {
  return makeClippingNode(
    "fragment",
    unionPlanes,
    intersectionPlanes,
    position,
  );
}

/** Apply alpha-antialiased clipping planes backed by native `applyShaderClipping`. */
export function clippingAlpha(
  unionPlanes: readonly PlaneInput[] = [],
  intersectionPlanes: readonly PlaneInput[] = [],
  position: TslInput = positionLocal,
): TslNode {
  return makeClippingNode("alpha", unionPlanes, intersectionPlanes, position);
}

/** Apply hardware clip-distance planes backed by native `applyShaderClipping`. */
export function hardwareClipping(
  unionPlanes: readonly PlaneInput[] = [],
  intersectionPlanes: readonly PlaneInput[] = [],
  position: TslInput = positionLocal,
): TslNode {
  return makeClippingNode(
    "hardware",
    unionPlanes,
    intersectionPlanes,
    position,
  );
}

const subBuildRegistry = /* @__PURE__ */ new WeakMap<
  ShaderGraphBuilder,
  ShaderSubBuilds
>();

/** Evaluate an expression within a named sub-build layer backed by native `ShaderSubBuilds`. */
export function subBuild(
  value: TslInput,
  name: string,
  _type?: ShaderValueType,
): TslNode {
  const read = snapshot(value);
  return node((b) => {
    let sub = subBuildRegistry.get(b);
    if (!sub) subBuildRegistry.set(b, (sub = new ShaderSubBuilds(b)));
    return sub.withLayer(name, () => read(b));
  });
}

/** Evaluate an expression in the vertex stage and interpolate it to the fragment stage. */
export function vertexStage(value: TslInput): TslNode {
  return node(snapshot(value)).toVertexStage();
}

function defaultZeroForType(type: ShaderValueType | "bool"): TslNode {
  switch (type) {
    case "vec2":
      return node((b) => b.constant([0, 0]));
    case "vec3":
      return node((b) => b.constant([0, 0, 0]));
    case "vec4":
      return node((b) => b.constant([0, 0, 0, 0]));
    case "mat2":
      return node((b) => b.constant([1, 0, 0, 1], { type: "mat2" }));
    case "mat3":
      return node((b) =>
        b.constant([1, 0, 0, 0, 1, 0, 0, 0, 1], { type: "mat3" }),
      );
    case "mat4":
      return node((b) =>
        b.constant([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], {
          type: "mat4",
        }),
      );
    case "int":
      return node((b) => b.integer("int", 0));
    case "uint":
      return node((b) => b.integer("uint", 0));
    case "bool":
      return node((b) => b.constant(false));
    default:
      return node((b) => b.constant(0));
  }
}

/** Declare a mutable typed shader property variable. */
export function property(
  type: ShaderValueType | "bool" = "float",
  _name?: string,
): TslNode {
  return defaultZeroForType(type).toVar();
}

/** Declare a typed varying property interpolated from the vertex stage. */
export function varyingProperty(
  type: ShaderValueType | "bool" = "float",
  _name?: string,
): TslNode {
  return defaultZeroForType(type).toVar();
}

/** Declare a typed parameter placeholder defaulting to the type's zero/identity value. */
export function parameter(
  type: ShaderValueType | "bool" = "float",
  _name?: string,
): TslNode {
  return defaultZeroForType(type);
}

/** Tag a node with a human-readable debug label without altering its compiled value. */
export function label(value: TslInput, _name: string): TslNode {
  return node(snapshot(value));
}

/** Assign a logical variable name hint to a node without altering its compiled value. */
export function setName(value: TslInput, _name: string): TslNode {
  return node(snapshot(value));
}

/** Pass through a node for inspection without altering its compiled graph value. */
export function inspect(value: TslInput): TslNode {
  return node(snapshot(value));
}

/** Mark an expression as uniform control flow without altering its typed graph value. */
export function uniformFlow(value: TslInput): TslNode {
  return node(snapshot(value));
}

/** Apply context overrides to a TSL node. */
export function mergeContext(
  value: TslInput,
  options: { readonly overrideNodes?: Iterable<readonly [TslNode, TslInput]> },
): TslNode {
  const base = node(snapshot(value));
  return options.overrideNodes
    ? base.overrideNodes(options.overrideNodes)
    : base;
}

/** Sequence side-effecting nodes and yield the final expression in the list. */
export function stack(nodes: readonly TslInput[]): TslNode {
  if (nodes.length === 0) return node((b) => b.constant(0));
  let acc = node(snapshot(nodes[0]));
  for (let i = 1; i < nodes.length; i++) {
    acc = node(snapshot(nodes[i])).bypass(acc);
  }
  return acc;
}

/** Return a scoping wrapper that replaces default `uv(0)` inside any child expression. */
export function replaceDefaultUV(
  replacement: TslInput,
): (target: TslInput) => TslNode {
  const defaultUv = uv(0);
  const next = snapshot(replacement);
  return (target: TslInput) =>
    node(snapshot(target)).overrideNode(defaultUv, node(next));
}
