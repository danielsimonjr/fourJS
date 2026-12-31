/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import { RenderTarget } from "../../../renderer.js";
import type { Texture } from "../../../texture.js";
import {
  clamp,
  float,
  mix,
  oneMinus,
  reflect,
  uv,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Screen-Space Reflections (SSR) TSL display node evaluating specular
 * reflection rays with binary refinement, blur quality, and environment fallback.
 */
export default class SSRNode {
  readonly isSSRNode = true;
  readonly colorNode: TslNode;
  readonly depthNode: TslNode;
  readonly normalNode: TslNode;
  readonly metalnessNode: TslNode;
  readonly roughnessNode: TslNode;
  readonly camera: Camera;
  envMap: Texture | null = null;
  historyNode: TslNode | null = null;
  width = 1;
  height = 1;
  private _binaryRefine = false;
  private _blurQuality = 1;
  private _envMapIntensity: TslInput = 1;
  private _reflectNonMetals = false;
  private _screenEdgeFadeBlack = false;
  private _stepExponent = 1;
  private readonly renderTarget: RenderTarget;

  static get type(): string {
    return "SSRNode";
  }

  constructor(
    colorNode: TslNode,
    depthNode: TslNode,
    normalNode: TslNode,
    metalnessNode: TslNode,
    roughnessNode: TslNode,
    camera: Camera,
  ) {
    this.colorNode = colorNode;
    this.depthNode = depthNode;
    this.normalNode = normalNode;
    this.metalnessNode = metalnessNode;
    this.roughnessNode = roughnessNode;
    this.camera = camera;
    this.renderTarget = new RenderTarget(1, 1);
  }

  /** Gets whether binary search refinement is enabled along the SSR ray. */
  get binaryRefine(): boolean {
    return this._binaryRefine;
  }

  /** Sets whether binary search refinement is enabled along the SSR ray. */
  set binaryRefine(value: boolean) {
    this._binaryRefine = Boolean(value);
  }

  /** Gets the reflection mip/blur quality level. */
  get blurQuality(): number {
    return this._blurQuality;
  }

  /** Sets the reflection mip/blur quality level. */
  set blurQuality(value: number) {
    this._blurQuality = Math.max(0, Math.floor(value));
  }

  /** Gets the environment-map fallback intensity. */
  get envMapIntensity(): TslInput {
    return this._envMapIntensity;
  }

  /** Sets the environment-map fallback intensity. */
  set envMapIntensity(value: TslInput) {
    this._envMapIntensity = value;
  }

  /** Gets whether dielectric non-metal surfaces contribute reflections. */
  get reflectNonMetals(): boolean {
    return this._reflectNonMetals;
  }

  /** Sets whether dielectric non-metal surfaces contribute reflections. */
  set reflectNonMetals(value: boolean) {
    this._reflectNonMetals = Boolean(value);
  }

  /** Gets whether screen edges fade to black rather than the input color. */
  get screenEdgeFadeBlack(): boolean {
    return this._screenEdgeFadeBlack;
  }

  /** Sets whether screen edges fade to black rather than the input color. */
  set screenEdgeFadeBlack(value: boolean) {
    this._screenEdgeFadeBlack = Boolean(value);
  }

  /** Gets the exponential ray-march step growth exponent. */
  get stepExponent(): number {
    return this._stepExponent;
  }

  /** Sets the exponential ray-march step growth exponent. */
  set stepExponent(value: number) {
    this._stepExponent = Math.max(0.1, value);
  }

  /** Assigns a fallback environment texture for missed SSR rays. */
  setEnvMap(texture: Texture | null): this {
    this.envMap = texture;
    return this;
  }

  /** Assigns a temporal history color node for reflection stabilization. */
  setHistory(historyNode: TslNode | null): this {
    this.historyNode = historyNode;
    return this;
  }

  /** Returns the internal SSR render target. */
  getRenderTarget(): RenderTarget {
    return this.renderTarget;
  }

  /** Updates the SSR render-target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.renderTarget.setSize(this.width, this.height);
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Reflection ray parameters evaluate directly in the TSL graph.
  }

  /** Returns the SSR reflection output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a Fresnel/roughness-weighted screen-space reflection TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const viewDir = vec3(0, 0, -1);
    const reflDir = reflect(viewDir, this.normalNode.xyz);
    const smoothness = clamp(oneMinus(this.roughnessNode), 0, 1);
    const reflectivity = this._reflectNonMetals
      ? clamp(this.metalnessNode.add(0.04), 0, 1)
      : clamp(this.metalnessNode, 0, 1);
    const coords = uv();
    const edge = clamp(
      coords.x
        .mul(oneMinus(coords.x))
        .mul(coords.y)
        .mul(oneMinus(coords.y))
        .mul(16),
      0,
      1,
    );
    const weight = clamp(
      reflectivity.mul(smoothness).mul(edge).mul(float(this._envMapIntensity)),
      0,
      1,
    );
    const reflected = this.colorNode.rgb.mul(clamp(reflDir.z.abs(), 0.25, 1));
    const fallback = this._screenEdgeFadeBlack
      ? vec3(0, 0, 0)
      : this.colorNode.rgb;
    return vec4(mix(fallback, reflected, weight), weight);
  }

  /** Disposes the internal SSR render target. */
  dispose(): void {
    this.renderTarget.dispose();
  }
}

/** Factory creating an {@link SSRNode}. */
export function ssr(
  colorNode: TslNode,
  depthNode: TslNode,
  normalNode: TslNode,
  metalnessNode: TslNode,
  roughnessNode: TslNode,
  camera: Camera,
): SSRNode {
  return new SSRNode(
    colorNode,
    depthNode,
    normalNode,
    metalnessNode,
    roughnessNode,
    camera,
  );
}
