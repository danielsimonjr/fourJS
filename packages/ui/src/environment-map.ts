/**
 * Studio environment map, background, and scene fog controller widget for
 * `@fourjs/ui`.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import {
  registerTrackedLayoutPrototype,
  UIWidget,
  type UIWidgetOptions,
} from "./widget.js";

/** Environment lighting source mode. */
export type EnvironmentSourceKind = "none" | "color" | "equirect" | "room";

/** Scene distance fog mode. */
export type EnvironmentFogMode = "none" | "linear" | "exp2";

/** Immutable fog configuration snapshot. */
export interface EnvironmentFogConfig {
  readonly mode: EnvironmentFogMode;
  readonly color: readonly [number, number, number];
  readonly near: number;
  readonly far: number;
  readonly density: number;
}

/** Partial fog patch accepted by {@link EnvironmentMapWidget.setFog}. */
export type EnvironmentFogPatch = Partial<EnvironmentFogConfig>;

/** Change reason emitted by {@link EnvironmentMapWidget}. */
export type EnvironmentMapChangeReason =
  | "source"
  | "exposure"
  | "intensity"
  | "blurriness"
  | "background"
  | "rotation"
  | "fog"
  | "reset";

/** Event payload emitted when environment or fog controls change. */
export interface EnvironmentMapChangeEvent {
  readonly reason: EnvironmentMapChangeReason;
}

/** Configuration options for {@link EnvironmentMapWidget}. */
export interface EnvironmentMapOptions extends UIWidgetOptions {
  readonly source?: EnvironmentSourceKind;
  readonly assetUrl?: string | null;
  readonly exposureEv?: number;
  readonly intensity?: number;
  readonly backgroundBlurriness?: number;
  readonly onChange?: (event: EnvironmentMapChangeEvent) => void;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/** Retained-mode studio IBL environment, backdrop, and fog controller widget. */
export class EnvironmentMapWidget extends UIWidget {
  readonly #listeners = new Set<(event: EnvironmentMapChangeEvent) => void>();
  #source: EnvironmentSourceKind;
  #assetUrl: string | null;
  #exposureEv: number;
  #intensity: number;
  #backgroundBlurriness: number;
  #backgroundColor: [number, number, number] = [0.08, 0.09, 0.11];
  #rotationRad: [number, number, number] = [0, 0, 0];
  #fog: EnvironmentFogConfig = {
    mode: "none",
    color: [0.5, 0.55, 0.6],
    near: 10,
    far: 100,
    density: 0.015,
  };

  constructor(options: EnvironmentMapOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Environment & Fog",
      },
    });
    this.#source = options.source ?? "room";
    this.#assetUrl = options.assetUrl ?? null;
    this.#exposureEv = clamp(options.exposureEv ?? 0, -12, 12);
    this.#intensity = clamp(options.intensity ?? 1, 0, 20);
    this.#backgroundBlurriness = clamp(options.backgroundBlurriness ?? 0, 0, 1);
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** Active environment source kind. */
  get source(): EnvironmentSourceKind {
    return this.#source;
  }

  /** Associated HDR/EXR/equirectangular asset URL when applicable. */
  get assetUrl(): string | null {
    return this.#assetUrl;
  }

  /** Exposure bias in photographic EV stops (`[-12, 12]`). */
  get exposureEv(): number {
    return this.#exposureEv;
  }

  /** Linear exposure multiplier `2 ** exposureEv`. */
  get exposureGain(): number {
    return Math.pow(2, this.#exposureEv);
  }

  /** Environment radiance intensity multiplier (`[0, 20]`). */
  get intensity(): number {
    return this.#intensity;
  }

  /** Background cubemap/panorama blurriness in `[0, 1]`. */
  get backgroundBlurriness(): number {
    return this.#backgroundBlurriness;
  }

  /** Solid background linear RGB color. */
  get backgroundColor(): readonly [number, number, number] {
    return [
      this.#backgroundColor[0],
      this.#backgroundColor[1],
      this.#backgroundColor[2],
    ];
  }

  /** Three-axis environment/background Euler rotation `[rx, ry, rz]` in radians. */
  get rotationRad(): readonly [number, number, number] {
    return [this.#rotationRad[0], this.#rotationRad[1], this.#rotationRad[2]];
  }

  /** Immutable snapshot of the active fog configuration. */
  get fog(): EnvironmentFogConfig {
    return {
      mode: this.#fog.mode,
      color: [this.#fog.color[0], this.#fog.color[1], this.#fog.color[2]],
      near: this.#fog.near,
      far: this.#fog.far,
      density: this.#fog.density,
    };
  }

  /** Subscribes to environment and fog state changes. */
  onChange(listener: (event: EnvironmentMapChangeEvent) => void): Unsubscribe {
    if (this.disposed) return () => {};
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Selects the environment source mode and optional equirectangular asset URL. */
  setSource(source: EnvironmentSourceKind, assetUrl?: string | null): void {
    this.#source = source;
    if (assetUrl !== undefined) {
      this.#assetUrl = assetUrl;
    }
    this.#emit("source");
  }

  /** Sets exposure bias in EV stops (`[-12, 12]`). */
  setExposureEv(ev: number): void {
    const next = clamp(ev, -12, 12);
    if (next === this.#exposureEv) return;
    this.#exposureEv = next;
    this.#emit("exposure");
  }

  /** Sets environment radiance intensity (`[0, 20]`). */
  setIntensity(intensity: number): void {
    const next = clamp(intensity, 0, 20);
    if (next === this.#intensity) return;
    this.#intensity = next;
    this.#emit("intensity");
  }

  /** Sets background blurriness in `[0, 1]`. */
  setBackgroundBlurriness(blurriness: number): void {
    const next = clamp(blurriness, 0, 1);
    if (next === this.#backgroundBlurriness) return;
    this.#backgroundBlurriness = next;
    this.#emit("blurriness");
  }

  /** Sets solid background color channels clamped to `[0, 1]`. */
  setBackgroundColor(r: number, g: number, b: number): void {
    this.#backgroundColor = [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
    this.#emit("background");
  }

  /** Sets 3-axis environment & background Euler rotation in radians. */
  setRotationRad(rx: number, ry: number, rz: number): void {
    this.#rotationRad = [
      Number.isFinite(rx) ? rx : 0,
      Number.isFinite(ry) ? ry : 0,
      Number.isFinite(rz) ? rz : 0,
    ];
    this.#emit("rotation");
  }

  /** Merges fog configuration updates with safe bounds clamping. */
  setFog(patch: EnvironmentFogPatch): void {
    const color = patch.color ?? this.#fog.color;
    const near = clamp(patch.near ?? this.#fog.near, 0, 1_000_000 - 0.01);
    const far = Math.max(
      near + 0.01,
      clamp(patch.far ?? this.#fog.far, 0.01, 1_000_000),
    );
    this.#fog = {
      mode: patch.mode ?? this.#fog.mode,
      color: [
        clamp(color[0], 0, 1),
        clamp(color[1], 0, 1),
        clamp(color[2], 0, 1),
      ],
      near,
      far,
      density: clamp(patch.density ?? this.#fog.density, 0, 10),
    };
    this.#emit("fog");
  }

  /** Resets environment, rotation, exposure, and fog back to studio defaults. */
  reset(): void {
    this.#source = "room";
    this.#assetUrl = null;
    this.#exposureEv = 0;
    this.#intensity = 1;
    this.#backgroundBlurriness = 0;
    this.#backgroundColor = [0.08, 0.09, 0.11];
    this.#rotationRad = [0, 0, 0];
    this.#fog = {
      mode: "none",
      color: [0.5, 0.55, 0.6],
      near: 10,
      far: 100,
      density: 0.015,
    };
    this.#emit("reset");
  }

  public override measureIntrinsic(out: Vector2): void {
    out.set(280, 260);
  }

  #emit(reason: EnvironmentMapChangeReason): void {
    if (this.disposed) return;
    this.notifyContentChange();
    const event: EnvironmentMapChangeEvent = { reason };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}

registerTrackedLayoutPrototype(EnvironmentMapWidget.prototype);
