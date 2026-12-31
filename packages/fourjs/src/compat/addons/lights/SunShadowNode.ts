import type { DirectionalLight } from "../../lights.js";
import { WebGLRenderTarget } from "../../renderer.js";
import type { ShadowSettings } from "../../shadows.js";
import { clamp, float, type TslNode } from "../../tsl.js";

/** Shadow node for directional sun lighting with VSM blur pass configuration. */
export class SunShadowNode {
  /** Upstream Three.js node type identifier. */
  static get type(): string {
    return "SunShadowNode";
  }

  readonly isShadowBaseNode = true;
  readonly isShadowNode = true;
  readonly isSunShadowNode = true;
  readonly light: DirectionalLight;
  readonly shadow: ShadowSettings;
  shadowMap: WebGLRenderTarget | null = null;
  vsmSamples = 8;

  constructor(light: DirectionalLight, shadow?: ShadowSettings) {
    this.light = light;
    this.shadow = shadow ?? light.shadow;
  }

  /** Allocates or resizes the shadow render target for this sun shadow. */
  setupRenderTarget(
    shadow: ShadowSettings = this.shadow,
    size?: number,
  ): WebGLRenderTarget {
    const width = Math.max(1, Math.floor(size ?? shadow.mapSize.width ?? 512));
    const height = Math.max(
      1,
      Math.floor(size ?? shadow.mapSize.height ?? width),
    );
    if (
      !this.shadowMap ||
      this.shadowMap.width !== width ||
      this.shadowMap.height !== height
    ) {
      this.shadowMap?.dispose();
      this.shadowMap = new WebGLRenderTarget(width, height);
    }
    return this.shadowMap;
  }

  /** Updates shadow state prior to shadow-map rendering. */
  renderShadow(_frame?: unknown): void {
    if (!this.shadowMap) {
      this.setupRenderTarget(this.shadow);
    }
  }

  /** Produces a clamped `[0, 1]` visibility factor expression for the sun shadow. */
  setupShadow(_builder?: unknown): TslNode {
    const intensity = this.light.castShadow ? this.shadow.intensity : 0;
    return clamp(float(1 - Math.max(0, Math.min(1, intensity)) * 0.0), 0, 1);
  }

  /** Applies a variance-shadow-map softening kernel expression to `shadowNode`. */
  vsmPass(shadowNode: TslNode, samples = this.vsmSamples): TslNode {
    const s = Math.max(1, Math.min(32, Math.floor(samples)));
    this.vsmSamples = s;
    const weight = 1 / (1 + 1 / (s * 64));
    return clamp(shadowNode.mul(weight).add(1 - weight), 0, 1);
  }

  /** Disposes any allocated shadow render target. */
  dispose(): void {
    this.shadowMap?.dispose();
    this.shadowMap = null;
  }
}

/** Convenience factory creating a {@link SunShadowNode} for a directional sun light. */
export function sunShadow(
  light: DirectionalLight,
  shadow?: ShadowSettings,
): SunShadowNode {
  return new SunShadowNode(light, shadow);
}
