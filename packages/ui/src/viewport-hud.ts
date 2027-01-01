/**
 * Retained-mode 3D viewport HUD widget for `@fourjs/ui`: camera view preset
 * cube, shading mode selector, gizmo tool/space toggles, grid/snap flags,
 * deterministic rolling render telemetry, and hit-testable overlay regions.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { SceneKeyEvent } from "@fourjs/input";
import type { Vector2 } from "@fourjs/math";
import { requireFinite } from "./numbers.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Standard 3D viewport camera preset views. */
export type ViewportCameraPreset =
  | "perspective"
  | "orthographic"
  | "front"
  | "back"
  | "left"
  | "right"
  | "top"
  | "bottom"
  | "iso";

/** Viewport rendering / visualization shading mode. */
export type ViewportShadingMode =
  "shaded" | "wireframe" | "normals" | "uv" | "clay" | "path-traced";

/** Active viewport transform gizmo tool. */
export type ViewportGizmoMode = "select" | "translate" | "rotate" | "scale";

/** Transform gizmo coordinate frame. */
export type ViewportGizmoSpace = "world" | "local";

/** Canonical camera direction and projection hint for a {@link ViewportCameraPreset}. */
export interface ViewportPresetOrientation {
  readonly positionDir: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly orthographic: boolean;
}

/** Deterministic render telemetry snapshot reported by {@link ViewportHudWidget}. */
export interface ViewportTelemetry {
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly textures: number;
  readonly geometries: number;
  readonly backend: string;
}

/** Partial frame statistics accepted by {@link ViewportHudWidget.recordFrame}. */
export interface ViewportFrameStatsInput {
  readonly drawCalls?: number;
  readonly triangles?: number;
  readonly textures?: number;
  readonly geometries?: number;
  readonly backend?: string;
}

/** Overlay visibility and snapping toggles. */
export interface ViewportOverlayFlags {
  readonly showGrid?: boolean;
  readonly showAxes?: boolean;
  readonly showStats?: boolean;
  readonly snapEnabled?: boolean;
}

/** Hit-testable overlay region within the viewport HUD bounds. */
export interface ViewportOverlayRegion {
  readonly id: "gizmo-bar" | "camera-cube" | "stats-panel";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Serializable snapshot of {@link ViewportHudWidget} state. */
export interface ViewportHudSnapshot {
  readonly cameraPreset: ViewportCameraPreset;
  readonly shadingMode: ViewportShadingMode;
  readonly gizmoMode: ViewportGizmoMode;
  readonly gizmoSpace: ViewportGizmoSpace;
  readonly showGrid: boolean;
  readonly showAxes: boolean;
  readonly showStats: boolean;
  readonly snapEnabled: boolean;
  readonly snapGridSize: number;
  readonly snapAngleDegrees: number;
}

/** Change payload emitted by {@link ViewportHudWidget}. */
export interface ViewportHudChangeEvent {
  readonly widget: ViewportHudWidget;
  readonly reason:
    "camera" | "shading" | "gizmo" | "overlays" | "telemetry" | "snapshot";
  readonly snapshot: ViewportHudSnapshot;
}

/** Configuration options for {@link ViewportHudWidget}. */
export interface ViewportHudWidgetOptions extends UIWidgetOptions {
  readonly cameraPreset?: ViewportCameraPreset;
  readonly shadingMode?: ViewportShadingMode;
  readonly gizmoMode?: ViewportGizmoMode;
  readonly gizmoSpace?: ViewportGizmoSpace;
  readonly showGrid?: boolean;
  readonly showAxes?: boolean;
  readonly showStats?: boolean;
  readonly snapEnabled?: boolean;
  readonly snapGridSize?: number;
  readonly snapAngleDegrees?: number;
  readonly telemetryWindow?: number;
  readonly onChange?: (event: ViewportHudChangeEvent) => void;
}

const INV_SQRT3 = 1 / Math.sqrt(3);

const PRESET_ORIENTATIONS: Readonly<
  Record<ViewportCameraPreset, ViewportPresetOrientation>
> = {
  perspective: {
    positionDir: [INV_SQRT3, INV_SQRT3, INV_SQRT3],
    up: [0, 1, 0],
    orthographic: false,
  },
  orthographic: {
    positionDir: [INV_SQRT3, INV_SQRT3, INV_SQRT3],
    up: [0, 1, 0],
    orthographic: true,
  },
  iso: {
    positionDir: [INV_SQRT3, INV_SQRT3, INV_SQRT3],
    up: [0, 1, 0],
    orthographic: false,
  },
  front: { positionDir: [0, 0, 1], up: [0, 1, 0], orthographic: true },
  back: { positionDir: [0, 0, -1], up: [0, 1, 0], orthographic: true },
  left: { positionDir: [-1, 0, 0], up: [0, 1, 0], orthographic: true },
  right: { positionDir: [1, 0, 0], up: [0, 1, 0], orthographic: true },
  top: { positionDir: [0, 1, 0], up: [0, 0, -1], orthographic: true },
  bottom: { positionDir: [0, -1, 0], up: [0, 0, 1], orthographic: true },
};

/**
 * Returns the canonical unit camera direction, up vector, and projection hint
 * for a named {@link ViewportCameraPreset}.
 */
export function getViewportPresetOrientation(
  preset: ViewportCameraPreset,
): ViewportPresetOrientation {
  return PRESET_ORIENTATIONS[preset];
}

/**
 * Retained-mode 3D viewport HUD widget managing camera presets, shading modes,
 * gizmo state, snapping flags, and deterministic frame telemetry.
 */
export class ViewportHudWidget extends UIWidget {
  #cameraPreset: ViewportCameraPreset;
  #shadingMode: ViewportShadingMode;
  #gizmoMode: ViewportGizmoMode;
  #gizmoSpace: ViewportGizmoSpace;
  #showGrid: boolean;
  #showAxes: boolean;
  #showStats: boolean;
  #snapEnabled: boolean;
  #snapGridSize: number;
  #snapAngleDegrees: number;
  readonly #frameWindow: number[];
  readonly #windowSize: number;
  #drawCalls = 0;
  #triangles = 0;
  #textures = 0;
  #geometries = 0;
  #backend = "webgl2";
  readonly #listeners = new Set<(event: ViewportHudChangeEvent) => void>();

  constructor(options: ViewportHudWidgetOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Viewport HUD",
      },
    });
    this.#cameraPreset = options.cameraPreset ?? "perspective";
    this.#shadingMode = options.shadingMode ?? "shaded";
    this.#gizmoMode = options.gizmoMode ?? "translate";
    this.#gizmoSpace = options.gizmoSpace ?? "world";
    this.#showGrid = options.showGrid ?? true;
    this.#showAxes = options.showAxes ?? true;
    this.#showStats = options.showStats ?? true;
    this.#snapEnabled = options.snapEnabled ?? false;
    this.#snapGridSize = Math.max(
      0.001,
      requireFinite(
        "ViewportHudWidget",
        "snapGridSize",
        options.snapGridSize ?? 1,
      ),
    );
    this.#snapAngleDegrees = Math.max(
      0.1,
      requireFinite(
        "ViewportHudWidget",
        "snapAngleDegrees",
        options.snapAngleDegrees ?? 15,
      ),
    );
    this.#windowSize = Math.max(1, Math.floor(options.telemetryWindow ?? 30));
    this.#frameWindow = [];

    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }

    this.addSubscription(() => {
      this.#listeners.clear();
    });
    this.on("keydown", (event: SceneKeyEvent) => {
      if (event.target !== this || !this.interactive) return;
      const k = event.key.toLowerCase();
      if (k === "q") this.setGizmoMode("select");
      else if (k === "w") this.setGizmoMode("translate");
      else if (k === "e") this.setGizmoMode("rotate");
      else if (k === "r") this.setGizmoMode("scale");
      else if (k === "x")
        this.setGizmoSpace(this.#gizmoSpace === "world" ? "local" : "world");
      else if (k === "g") this.setOverlayFlags({ showGrid: !this.#showGrid });
      else if (k === "1") this.setCameraPreset("front");
      else if (k === "3") this.setCameraPreset("right");
      else if (k === "7") this.setCameraPreset("top");
    });
  }

  /** Active camera preset view. */
  get cameraPreset(): ViewportCameraPreset {
    return this.#cameraPreset;
  }

  /** Active viewport shading mode. */
  get shadingMode(): ViewportShadingMode {
    return this.#shadingMode;
  }

  /** Active transform gizmo mode. */
  get gizmoMode(): ViewportGizmoMode {
    return this.#gizmoMode;
  }

  /** Active gizmo coordinate space. */
  get gizmoSpace(): ViewportGizmoSpace {
    return this.#gizmoSpace;
  }

  /** Whether the reference ground grid is visible. */
  get showGrid(): boolean {
    return this.#showGrid;
  }

  /** Whether the world axes indicator is visible. */
  get showAxes(): boolean {
    return this.#showAxes;
  }

  /** Whether the telemetry stats panel is visible. */
  get showStats(): boolean {
    return this.#showStats;
  }

  /** Whether transform snapping is enabled. */
  get snapEnabled(): boolean {
    return this.#snapEnabled;
  }

  /** Translation grid snap increment. */
  get snapGridSize(): number {
    return this.#snapGridSize;
  }

  /** Rotation snap increment in degrees. */
  get snapAngleDegrees(): number {
    return this.#snapAngleDegrees;
  }

  /** Rolling average render telemetry snapshot. */
  get telemetry(): ViewportTelemetry {
    let avgMs = 0;
    if (this.#frameWindow.length > 0) {
      let sum = 0;
      for (const sample of this.#frameWindow) sum += sample;
      avgMs = sum / this.#frameWindow.length;
    }
    const fps = avgMs > 0 ? 1000 / avgMs : 0;
    return {
      fps,
      frameTimeMs: avgMs,
      drawCalls: this.#drawCalls,
      triangles: this.#triangles,
      textures: this.#textures,
      geometries: this.#geometries,
      backend: this.#backend,
    };
  }

  /** Subscribes to HUD state and telemetry updates. */
  subscribe(listener: (event: ViewportHudChangeEvent) => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Selects the active camera view preset. */
  setCameraPreset(preset: ViewportCameraPreset): void {
    if (this.#cameraPreset === preset) return;
    this.#cameraPreset = preset;
    this.#emit("camera");
  }

  /** Selects the active shading mode. */
  setShadingMode(mode: ViewportShadingMode): void {
    if (this.#shadingMode === mode) return;
    this.#shadingMode = mode;
    this.#emit("shading");
  }

  /** Selects the active gizmo tool. */
  setGizmoMode(mode: ViewportGizmoMode): void {
    if (this.#gizmoMode === mode) return;
    this.#gizmoMode = mode;
    this.#emit("gizmo");
  }

  /** Selects the active gizmo space (`"world" | "local"`). */
  setGizmoSpace(space: ViewportGizmoSpace): void {
    if (this.#gizmoSpace === space) return;
    this.#gizmoSpace = space;
    this.#emit("gizmo");
  }

  /** Updates one or more overlay/snapping boolean flags. */
  setOverlayFlags(flags: ViewportOverlayFlags): void {
    let changed = false;
    if (flags.showGrid !== undefined && flags.showGrid !== this.#showGrid) {
      this.#showGrid = flags.showGrid;
      changed = true;
    }
    if (flags.showAxes !== undefined && flags.showAxes !== this.#showAxes) {
      this.#showAxes = flags.showAxes;
      changed = true;
    }
    if (flags.showStats !== undefined && flags.showStats !== this.#showStats) {
      this.#showStats = flags.showStats;
      changed = true;
    }
    if (
      flags.snapEnabled !== undefined &&
      flags.snapEnabled !== this.#snapEnabled
    ) {
      this.#snapEnabled = flags.snapEnabled;
      changed = true;
    }
    if (changed) this.#emit("overlays");
  }

  /** Configures grid translation snap size and angle snap degrees. */
  setSnapSettings(gridSize: number, angleDegrees: number): void {
    const g = requireFinite("ViewportHudWidget", "gridSize", gridSize);
    const a = requireFinite("ViewportHudWidget", "angleDegrees", angleDegrees);
    if (g <= 0 || a <= 0) {
      throw new RangeError(
        "ViewportHudWidget snap increments must be positive finite numbers",
      );
    }
    this.#snapGridSize = g;
    this.#snapAngleDegrees = a;
    this.#emit("overlays");
  }

  /** Records a deterministic frame duration (ms) and optional renderer counters. */
  recordFrame(frameTimeMs: number, stats: ViewportFrameStatsInput = {}): void {
    const ms = Math.max(
      0,
      requireFinite("ViewportHudWidget", "frameTimeMs", frameTimeMs),
    );
    this.#frameWindow.push(ms);
    if (this.#frameWindow.length > this.#windowSize) {
      this.#frameWindow.shift();
    }
    if (stats.drawCalls !== undefined) this.#drawCalls = stats.drawCalls;
    if (stats.triangles !== undefined) this.#triangles = stats.triangles;
    if (stats.textures !== undefined) this.#textures = stats.textures;
    if (stats.geometries !== undefined) this.#geometries = stats.geometries;
    if (stats.backend !== undefined) this.#backend = stats.backend;
    this.#emit("telemetry");
  }

  /**
   * Computes hit-testable HUD overlay regions, clipped to the laid-out viewport
   * box. A region with no visible area is left out.
   */
  getOverlayRegions(): readonly ViewportOverlayRegion[] {
    const w = this.measuredWidth;
    const h = this.measuredHeight;
    const pad = 12;
    const regions: ViewportOverlayRegion[] = [
      { id: "gizmo-bar", x: pad, y: pad, width: 168, height: 32 },
      {
        id: "camera-cube",
        x: Math.max(pad, w - 96 - pad),
        y: pad,
        width: 96,
        height: 96,
      },
    ];
    if (this.#showStats) {
      regions.push({
        id: "stats-panel",
        x: pad,
        y: Math.max(pad, h - 64 - pad),
        width: 180,
        height: 64,
      });
    }
    return regions
      .map((region) => ({
        ...region,
        width: Math.min(region.width, w - region.x),
        height: Math.min(region.height, h - region.y),
      }))
      .filter((region) => region.width > 0 && region.height > 0);
  }

  /** Captures an immutable snapshot of viewport HUD settings. */
  getSnapshot(): ViewportHudSnapshot {
    return {
      cameraPreset: this.#cameraPreset,
      shadingMode: this.#shadingMode,
      gizmoMode: this.#gizmoMode,
      gizmoSpace: this.#gizmoSpace,
      showGrid: this.#showGrid,
      showAxes: this.#showAxes,
      showStats: this.#showStats,
      snapEnabled: this.#snapEnabled,
      snapGridSize: this.#snapGridSize,
      snapAngleDegrees: this.#snapAngleDegrees,
    };
  }

  /** Restores viewport HUD settings from a snapshot. */
  loadSnapshot(snapshot: ViewportHudSnapshot): void {
    this.#cameraPreset = snapshot.cameraPreset;
    this.#shadingMode = snapshot.shadingMode;
    this.#gizmoMode = snapshot.gizmoMode;
    this.#gizmoSpace = snapshot.gizmoSpace;
    this.#showGrid = snapshot.showGrid;
    this.#showAxes = snapshot.showAxes;
    this.#showStats = snapshot.showStats;
    this.#snapEnabled = snapshot.snapEnabled;
    this.#snapGridSize = snapshot.snapGridSize;
    this.#snapAngleDegrees = snapshot.snapAngleDegrees;
    this.#emit("snapshot");
  }

  public override measureIntrinsic(out: Vector2): void {
    out.set(320, 180);
  }

  #emit(reason: ViewportHudChangeEvent["reason"]): void {
    this.notifyContentChange();
    const event: ViewportHudChangeEvent = {
      widget: this,
      reason,
      snapshot: this.getSnapshot(),
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
