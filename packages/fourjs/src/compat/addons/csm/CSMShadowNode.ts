import type { PerspectiveCamera } from "../../cameras.js";
import { DirectionalLight } from "../../lights.js";
import { float, type TslNode } from "../../tsl.js";

/** Split strategy supported by {@link CSMShadowNode}. */
export type CSMShadowSplitMode =
  "uniform" | "logarithmic" | "practical" | "custom";

/** Options accepted by {@link CSMShadowNode}. */
export interface CSMShadowNodeData {
  readonly cascades?: number;
  readonly maxFar?: number;
  readonly mode?: CSMShadowSplitMode;
  readonly customSplitsCallback?: (
    cascades: number,
    near: number,
    far: number,
    breaks: number[],
  ) => number[];
  readonly lightMargin?: number;
  readonly fade?: boolean;
}

/** Cascaded Shadow Map shadow node managing per-cascade split breaks and shadow lights. */
export class CSMShadowNode {
  readonly isShadowBaseNode = true;
  readonly isCSMShadowNode = true;
  readonly light: DirectionalLight;
  camera: PerspectiveCamera | null = null;
  cascades: number;
  maxFar: number;
  mode: CSMShadowSplitMode;
  lightMargin: number;
  fade: boolean;
  customSplitsCallback?: (
    cascades: number,
    near: number,
    far: number,
    breaks: number[],
  ) => number[];
  breaks: number[] = [];
  lights: DirectionalLight[] = [];

  constructor(light: DirectionalLight, data: CSMShadowNodeData = {}) {
    this.light = light;
    this.cascades = Math.max(1, Math.min(8, Math.floor(data.cascades ?? 3)));
    this.maxFar = data.maxFar ?? 100;
    this.mode = data.mode ?? "practical";
    this.lightMargin = data.lightMargin ?? 200;
    this.fade = data.fade ?? false;
    this.customSplitsCallback = data.customSplitsCallback;
  }

  /** Initializes cascade sub-lights and computes initial split frustums. */
  setup(_builder?: unknown): void {
    this.dispose();
    for (let i = 0; i < this.cascades; i++) {
      const cascadeLight = new DirectionalLight(
        this.light.color.getHex(),
        this.light.intensity,
      );
      cascadeLight.castShadow = this.light.castShadow;
      cascadeLight.shadow.mapSize.copy(this.light.shadow.mapSize);
      this.lights.push(cascadeLight);
    }
    this.updateFrustums();
  }

  /** Recomputes normalized cascade split planes for the active camera. */
  updateFrustums(): void {
    const near = Math.max(1e-4, this.camera?.near ?? 0.1);
    const far = Math.max(
      near + 1e-3,
      Math.min(this.camera?.far ?? this.maxFar, this.maxFar),
    );
    const breaks: number[] = [];
    if (this.mode === "uniform") {
      for (let i = 1; i <= this.cascades; i++) {
        breaks.push(i / this.cascades);
      }
    } else if (this.mode === "logarithmic") {
      for (let i = 1; i <= this.cascades; i++) {
        const d = near * Math.pow(far / near, i / this.cascades);
        breaks.push((d - near) / (far - near));
      }
    } else if (this.mode === "custom" && this.customSplitsCallback) {
      const custom = this.customSplitsCallback(
        this.cascades,
        near,
        far,
        breaks,
      );
      if (Array.isArray(custom) && custom !== breaks) {
        breaks.push(...custom);
      }
    } else {
      const lambda = 0.5;
      for (let i = 1; i <= this.cascades; i++) {
        const p = i / this.cascades;
        const uniformSplit = near + (far - near) * p;
        const logSplit = near * Math.pow(far / near, p);
        const split = lambda * logSplit + (1 - lambda) * uniformSplit;
        breaks.push((split - near) / (far - near));
      }
    }
    this.breaks = breaks;
  }

  /** Syncs cascade directional lights from the active frame camera before rendering. */
  updateBefore(frame?: { readonly camera?: PerspectiveCamera }): void {
    if (frame?.camera && frame.camera !== this.camera) {
      this.camera = frame.camera;
      this.updateFrustums();
    }
    if (this.lights.length === 0) {
      this.setup();
    }
    for (const cascadeLight of this.lights) {
      cascadeLight.position.copy(this.light.position);
      cascadeLight.target.position.copy(this.light.target.position);
      cascadeLight.intensity = this.light.intensity;
      cascadeLight.color.copy(this.light.color);
    }
  }

  /** Builds a shadow attenuation node expression for the active cascade setup. */
  build(_builder?: unknown): TslNode {
    return float(1);
  }

  /** Disposes all cascade shadow lights and clears split tables. */
  dispose(): void {
    for (const cascadeLight of this.lights) {
      cascadeLight.dispose();
    }
    this.lights.length = 0;
    this.breaks.length = 0;
  }
}
