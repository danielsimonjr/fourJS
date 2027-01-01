/**
 * Interactive camera lens, projection, aspect preset, and view bookmark
 * controller widget for `@fourjs/ui`.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Camera projection type controlled by {@link CameraRigWidget}. */
export type CameraProjectionKind = "perspective" | "orthographic";

/** Named viewport aspect-ratio framing preset. */
export type CameraAspectPreset = "free" | "16:9" | "4:3" | "1:1" | "2.39:1";

/** Saved camera bookmark stored in {@link CameraRigWidget}. */
export interface CameraBookmark {
  readonly id: string;
  readonly name: string;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly projection: CameraProjectionKind;
  readonly fovDeg: number;
  readonly orthoHeight: number;
}

/** Input descriptor for {@link CameraRigWidget.saveBookmark}. */
export interface CameraBookmarkInput {
  readonly id: string;
  readonly name: string;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}

/** Change reason emitted by {@link CameraRigWidget}. */
export type CameraRigChangeReason =
  | "projection"
  | "lens"
  | "clip"
  | "aspect"
  | "bookmark-save"
  | "bookmark-recall"
  | "bookmark-remove";

/** Event payload emitted when {@link CameraRigWidget} state changes. */
export interface CameraRigChangeEvent {
  readonly reason: CameraRigChangeReason;
  readonly activeBookmarkId: string | null;
}

/** Configuration options for {@link CameraRigWidget}. */
export interface CameraRigOptions extends UIWidgetOptions {
  readonly projection?: CameraProjectionKind;
  readonly fovDeg?: number;
  readonly sensorHeightMm?: number;
  readonly orthoHeight?: number;
  readonly near?: number;
  readonly far?: number;
  readonly aspectPreset?: CameraAspectPreset;
  readonly onChange?: (event: CameraRigChangeEvent) => void;
}

const ASPECT_VALUES: Readonly<Record<CameraAspectPreset, number | null>> = {
  free: null,
  "16:9": 16 / 9,
  "4:3": 4 / 3,
  "1:1": 1,
  "2.39:1": 2.39,
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/**
 * Converts a camera lens focal length (in millimeters) and vertical sensor
 * height (default 24 mm for 35 mm full-frame) to vertical field of view in
 * degrees.
 */
export function focalLengthToVerticalFovDeg(
  focalLengthMm: number,
  sensorHeightMm = 24,
): number {
  const fl = Math.max(1e-3, focalLengthMm);
  const sh = Math.max(1e-3, sensorHeightMm);
  const rad = 2 * Math.atan(sh / (2 * fl));
  return clamp((rad * 180) / Math.PI, 1, 175);
}

/**
 * Converts vertical field of view in degrees and vertical sensor height
 * (default 24 mm for 35 mm full-frame) to lens focal length in millimeters.
 */
export function verticalFovDegToFocalLength(
  fovDeg: number,
  sensorHeightMm = 24,
): number {
  const clamped = clamp(fovDeg, 1, 175);
  const sh = Math.max(1e-3, sensorHeightMm);
  const halfRad = (clamped * Math.PI) / 360;
  return sh / (2 * Math.tan(halfRad));
}

function requireClipPlanes(near: number, far: number): void {
  if (
    !Number.isFinite(near) ||
    !Number.isFinite(far) ||
    near <= 0 ||
    far <= near
  ) {
    throw new RangeError(
      "Camera clip planes require finite values with 0 < near < far.",
    );
  }
}

/** Copies a bookmark, so that a caller cannot change the stored one. */
function copyBookmark(bookmark: CameraBookmark): CameraBookmark {
  return {
    ...bookmark,
    position: [...bookmark.position],
    target: [...bookmark.target],
  };
}

/** Retained-mode studio camera lens and view-bookmark controller widget. */
export class CameraRigWidget extends UIWidget {
  readonly #listeners = new Set<(event: CameraRigChangeEvent) => void>();
  readonly #bookmarks = new Map<string, CameraBookmark>();
  #projection: CameraProjectionKind;
  #fovDeg: number;
  #sensorHeightMm: number;
  #orthoHeight: number;
  #near: number;
  #far: number;
  #aspectPreset: CameraAspectPreset;
  #activeBookmarkId: string | null = null;

  constructor(options: CameraRigOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Camera Rig Controls",
      },
    });
    this.#projection = options.projection ?? "perspective";
    this.#fovDeg = clamp(options.fovDeg ?? 50, 1, 175);
    this.#sensorHeightMm = clamp(options.sensorHeightMm ?? 24, 1, 200);
    this.#orthoHeight = clamp(options.orthoHeight ?? 10, 0.01, 100_000);
    this.#near = options.near ?? 0.1;
    this.#far = options.far ?? 1000;
    requireClipPlanes(this.#near, this.#far);
    this.#aspectPreset = options.aspectPreset ?? "16:9";
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** Active projection mode (`"perspective"` or `"orthographic"`). */
  get projection(): CameraProjectionKind {
    return this.#projection;
  }

  /** Vertical field of view in degrees (`[1, 175]`). */
  get fovDeg(): number {
    return this.#fovDeg;
  }

  /** Vertical sensor height in millimeters (default `24` for 35mm full-frame). */
  get sensorHeightMm(): number {
    return this.#sensorHeightMm;
  }

  /** Equivalent lens focal length in millimeters for the current FOV and sensor. */
  get focalLengthMm(): number {
    return verticalFovDegToFocalLength(this.#fovDeg, this.#sensorHeightMm);
  }

  /** Orthographic vertical frustum height in world units. */
  get orthoHeight(): number {
    return this.#orthoHeight;
  }

  /** Near clipping plane distance. */
  get near(): number {
    return this.#near;
  }

  /** Far clipping plane distance. */
  get far(): number {
    return this.#far;
  }

  /** Selected aspect ratio preset name. */
  get aspectPreset(): CameraAspectPreset {
    return this.#aspectPreset;
  }

  /** Numeric aspect ratio for the active preset, or `null` when `"free"`. */
  get aspectRatio(): number | null {
    return ASPECT_VALUES[this.#aspectPreset];
  }

  /** ID of the currently recalled bookmark, or `null`. */
  get activeBookmarkId(): string | null {
    return this.#activeBookmarkId;
  }

  /** Subscribes to camera lens, framing, and bookmark updates. */
  onChange(listener: (event: CameraRigChangeEvent) => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Switches between `"perspective"` and `"orthographic"` projections. */
  setProjection(projection: CameraProjectionKind): void {
    if (this.#projection === projection) return;
    this.#projection = projection;
    this.#emit("projection");
  }

  /** Sets vertical field of view in degrees, clamped to `[1, 175]`. */
  setFovDeg(fovDeg: number): void {
    const next = clamp(fovDeg, 1, 175);
    if (next === this.#fovDeg) return;
    this.#fovDeg = next;
    this.#emit("lens");
  }

  /** Sets lens focal length in millimeters, updating vertical FOV accordingly. */
  setFocalLengthMm(focalLengthMm: number): void {
    if (!Number.isFinite(focalLengthMm) || focalLengthMm <= 0) return;
    this.setFovDeg(
      focalLengthToVerticalFovDeg(focalLengthMm, this.#sensorHeightMm),
    );
  }

  /** Sets vertical sensor height in millimeters, keeping current FOV constant. */
  setSensorHeightMm(sensorHeightMm: number): void {
    const next = clamp(sensorHeightMm, 1, 200);
    if (next === this.#sensorHeightMm) return;
    this.#sensorHeightMm = next;
    this.#emit("lens");
  }

  /** Sets orthographic vertical frustum height in world units. */
  setOrthoHeight(height: number): void {
    const next = clamp(height, 0.01, 100_000);
    if (next === this.#orthoHeight) return;
    this.#orthoHeight = next;
    this.#emit("lens");
  }

  /** Sets near and far clipping planes, rejecting non-positive or inverted planes. */
  setClipPlanes(near: number, far: number): void {
    requireClipPlanes(near, far);
    this.#near = near;
    this.#far = far;
    this.#emit("clip");
  }

  /** Selects a viewport aspect ratio preset. */
  setAspectPreset(preset: CameraAspectPreset): void {
    if (this.#aspectPreset === preset) return;
    this.#aspectPreset = preset;
    this.#emit("aspect");
  }

  /** Saves or replaces a named view bookmark using the current projection and lens. */
  saveBookmark(input: CameraBookmarkInput): CameraBookmark {
    const id = input.id.trim();
    if (id.length === 0) {
      throw new Error("Camera bookmark id must be non-empty.");
    }
    const bookmark: CameraBookmark = {
      id,
      name: input.name.trim() || id,
      position: [input.position[0], input.position[1], input.position[2]],
      target: [input.target[0], input.target[1], input.target[2]],
      projection: this.#projection,
      fovDeg: this.#fovDeg,
      orthoHeight: this.#orthoHeight,
    };
    this.#bookmarks.set(id, bookmark);
    this.#activeBookmarkId = id;
    this.#emit("bookmark-save");
    return copyBookmark(bookmark);
  }

  /** Recalls a saved bookmark, restoring its projection, FOV, and ortho height. */
  recallBookmark(id: string): CameraBookmark | null {
    const bm = this.#bookmarks.get(id);
    if (!bm) return null;
    this.#projection = bm.projection;
    this.#fovDeg = bm.fovDeg;
    this.#orthoHeight = bm.orthoHeight;
    this.#activeBookmarkId = bm.id;
    this.#emit("bookmark-recall");
    return copyBookmark(bm);
  }

  /** Removes a saved bookmark by ID; returns `true` when deleted. */
  removeBookmark(id: string): boolean {
    const deleted = this.#bookmarks.delete(id);
    if (!deleted) return false;
    if (this.#activeBookmarkId === id) {
      this.#activeBookmarkId = null;
    }
    this.#emit("bookmark-remove");
    return true;
  }

  /** Lists copies of all saved view bookmarks in insertion order. */
  listBookmarks(): readonly CameraBookmark[] {
    return Array.from(this.#bookmarks.values(), copyBookmark);
  }

  public override measureIntrinsic(out: Vector2): void {
    out.set(280, 260);
  }

  #emit(reason: CameraRigChangeReason): void {
    this.notifyContentChange();
    const event: CameraRigChangeEvent = {
      reason,
      activeBookmarkId: this.#activeBookmarkId,
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
