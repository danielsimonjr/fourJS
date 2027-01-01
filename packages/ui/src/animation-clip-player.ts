/**
 * Deterministic animation clip transport and blend-weight controller widget for
 * `@fourjs/ui`. Supports play/pause/stop, scrubbing, signed playback speed,
 * `"once" | "repeat" | "pingpong"` looping, and explicit `step(dt)` stepping.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import {
  registerTrackedLayoutPrototype,
  UIWidget,
  type UIWidgetOptions,
} from "./widget.js";

/** Playback loop mode for {@link AnimationClipPlayerWidget}. */
export type AnimationClipLoopMode = "once" | "repeat" | "pingpong";

/** Metadata describing one playable animation clip. */
export interface AnimationClipDescriptor {
  readonly id: string;
  readonly name: string;
  /** Clip duration in seconds (clamped to `>= 0`). */
  readonly duration: number;
}

/** Change reason emitted by {@link AnimationClipPlayerWidget}. */
export type AnimationClipPlayerChangeReason =
  | "clip"
  | "play"
  | "pause"
  | "stop"
  | "seek"
  | "step"
  | "speed"
  | "loop"
  | "weight"
  | "complete";

/** Event payload emitted when transport state or playhead changes. */
export interface AnimationClipPlayerChangeEvent {
  readonly reason: AnimationClipPlayerChangeReason;
  readonly activeClipId: string | null;
  readonly time: number;
  readonly playing: boolean;
}

/** Configuration options for {@link AnimationClipPlayerWidget}. */
export interface AnimationClipPlayerOptions extends UIWidgetOptions {
  readonly clips?: readonly AnimationClipDescriptor[];
  readonly activeClipId?: string;
  readonly loopMode?: AnimationClipLoopMode;
  readonly speed?: number;
  readonly weight?: number;
  readonly onChange?: (event: AnimationClipPlayerChangeEvent) => void;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function normalizeClip(clip: AnimationClipDescriptor): AnimationClipDescriptor {
  const id = clip.id.trim();
  if (id.length === 0) {
    throw new Error("Animation clip id must be a non-empty string.");
  }
  return Object.freeze({
    id,
    name: clip.name.trim() || id,
    duration: Math.max(0, Number.isFinite(clip.duration) ? clip.duration : 0),
  });
}

/** Retained-mode studio animation clip selector and playback transport widget. */
export class AnimationClipPlayerWidget extends UIWidget {
  readonly #clips = new Map<string, AnimationClipDescriptor>();
  readonly #listeners = new Set<
    (event: AnimationClipPlayerChangeEvent) => void
  >();
  #activeClipId: string | null = null;
  #playing = false;
  #restartOnPlay = true;
  #time = 0;
  #speed: number;
  #loopMode: AnimationClipLoopMode;
  #weight: number;
  #pingPongDir: 1 | -1 = 1;

  constructor(options: AnimationClipPlayerOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Animation Clip Player",
      },
    });
    for (const clip of options.clips ?? []) {
      const normalized = normalizeClip(clip);
      this.#clips.set(normalized.id, normalized);
    }
    if (options.activeClipId && this.#clips.has(options.activeClipId)) {
      this.#activeClipId = options.activeClipId;
    } else {
      const first = this.#clips.keys().next();
      this.#activeClipId = first.done ? null : first.value;
    }
    this.#loopMode = options.loopMode ?? "repeat";
    this.#speed =
      options.speed !== undefined && Number.isFinite(options.speed)
        ? options.speed
        : 1;
    this.#weight = clamp(options.weight ?? 1, 0, 1);
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#playing = false;
      this.#listeners.clear();
    });
  }

  /** All registered animation clips in insertion order. */
  get clips(): readonly AnimationClipDescriptor[] {
    return Array.from(this.#clips.values());
  }

  /** Currently selected animation clip, or `null` when empty. */
  get activeClip(): AnimationClipDescriptor | null {
    return this.#activeClipId
      ? (this.#clips.get(this.#activeClipId) ?? null)
      : null;
  }

  /** Whether playback is actively running. */
  get playing(): boolean {
    return this.#playing;
  }

  /** Current playhead time in seconds. */
  get time(): number {
    return this.#time;
  }

  /** Normalized playhead progress in `[0, 1]`. */
  get normalizedTime(): number {
    const dur = this.activeClip?.duration ?? 0;
    return dur > 0 ? clamp(this.#time / dur, 0, 1) : 0;
  }

  /** Signed playback rate multiplier (`1` = real-time, negative = reverse). */
  get speed(): number {
    return this.#speed;
  }

  /** Active loop behavior (`"once" | "repeat" | "pingpong"`). */
  get loopMode(): AnimationClipLoopMode {
    return this.#loopMode;
  }

  /** Blend weight in `[0, 1]`. */
  get weight(): number {
    return this.#weight;
  }

  /** Subscribes to playback, scrub, clip, and completion updates. */
  onChange(
    listener: (event: AnimationClipPlayerChangeEvent) => void,
  ): Unsubscribe {
    if (this.disposed) return () => {};
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Registers or replaces an animation clip descriptor. */
  addClip(clip: AnimationClipDescriptor): AnimationClipDescriptor {
    const normalized = normalizeClip(clip);
    this.#clips.set(normalized.id, normalized);
    if (this.#activeClipId === null) {
      this.#activeClipId = normalized.id;
      this.#restartOnPlay = true;
    } else if (this.#activeClipId === normalized.id) {
      this.#time = Math.min(this.#time, normalized.duration);
      this.#pingPongDir = 1;
    }
    this.#emit("clip");
    return normalized;
  }

  /** Removes a clip by ID, selecting the first remaining clip if active. */
  removeClip(id: string): boolean {
    if (!this.#clips.delete(id)) return false;
    if (this.#activeClipId === id) {
      const next = this.#clips.keys().next();
      this.#activeClipId = next.done ? null : next.value;
      this.#time = 0;
      this.#playing = false;
      this.#restartOnPlay = true;
      this.#pingPongDir = 1;
    }
    this.#emit("clip");
    return true;
  }

  /** Selects an existing clip by ID and resets playhead to `0`. */
  selectClip(id: string): boolean {
    if (!this.#clips.has(id)) return false;
    this.#activeClipId = id;
    this.#time = 0;
    this.#restartOnPlay = true;
    this.#pingPongDir = 1;
    this.#emit("clip");
    return true;
  }

  /** Starts playback if an active clip is selected. */
  play(): void {
    const clip = this.activeClip;
    if (this.disposed || !clip || this.#playing) return;
    this.#positionFreshOnce(clip.duration);
    this.#playing = true;
    this.#emit("play");
  }

  /** Pauses playback at the current playhead time. */
  pause(): void {
    if (!this.#playing) return;
    this.#playing = false;
    this.#emit("pause");
  }

  /** Stops playback and rewinds playhead to `0`. */
  stop(): void {
    this.#playing = false;
    this.#time = 0;
    this.#restartOnPlay = true;
    this.#pingPongDir = 1;
    this.#emit("stop");
  }

  /** Moves the playhead to `timeSeconds`, clamped to `[0, activeClip.duration]`. */
  seek(timeSeconds: number): void {
    const dur = this.activeClip?.duration ?? 0;
    this.#time = clamp(timeSeconds, 0, dur);
    this.#restartOnPlay = false;
    this.#emit("seek");
  }

  /** Sets signed playback speed multiplier. */
  setSpeed(speed: number): void {
    if (!Number.isFinite(speed) || speed === this.#speed) return;
    this.#speed = speed;
    this.#emit("speed");
  }

  /** Sets loop mode (`"once" | "repeat" | "pingpong"`). */
  setLoopMode(mode: AnimationClipLoopMode): void {
    if (this.#loopMode === mode) return;
    this.#loopMode = mode;
    this.#pingPongDir = 1;
    this.#emit("loop");
  }

  /** Sets blend weight clamped to `[0, 1]`. */
  setWeight(weight: number): void {
    const next = clamp(weight, 0, 1);
    if (next === this.#weight) return;
    this.#weight = next;
    this.#emit("weight");
  }

  /**
   * Deterministically advances the playhead by `deltaSeconds` (in seconds)
   * while playing. Handles wrapping, ping-pong reflection, and one-shot stop.
   */
  step(deltaSeconds: number): void {
    const clip = this.activeClip;
    if (
      !this.#playing ||
      !clip ||
      !Number.isFinite(deltaSeconds) ||
      deltaSeconds <= 0
    ) {
      return;
    }
    const dur = clip.duration;
    if (dur <= 0) {
      this.#finish(0);
      return;
    }

    // Saturate only when the elapsed time times the playback speed overflows.
    const limit = Number.MAX_VALUE;
    const delta = Math.max(-limit, Math.min(limit, deltaSeconds * this.#speed));
    if (delta === 0) return;
    this.#positionFreshOnce(dur);
    this.#restartOnPlay = false;

    if (this.#loopMode === "repeat") {
      const time = this.#time === dur ? 0 : this.#time;
      const remainder = delta % dur;
      const toEnd = dur - time;
      if (remainder >= toEnd) this.#time = remainder - toEnd;
      else if (remainder < -time) this.#time = dur + (time + remainder);
      else this.#time = time + remainder;
    } else if (this.#loopMode === "pingpong") {
      this.#reflect(delta, dur);
    } else {
      const next = this.#time + delta;
      if (next >= dur || next <= 0) {
        this.#finish(next >= dur ? dur : 0);
        return;
      }
      this.#time = next;
    }
    this.#emit("step");
  }

  #positionFreshOnce(duration: number): void {
    if (this.#loopMode !== "once" || !this.#restartOnPlay || this.#speed === 0)
      return;
    this.#time = this.#speed < 0 ? duration : 0;
    this.#restartOnPlay = false;
  }

  #finish(time: number): void {
    this.#time = time;
    this.#playing = false;
    this.#restartOnPlay = true;
    this.#emit("complete");
  }

  #reflect(delta: number, duration: number): void {
    const sign = delta < 0 ? -1 : 1;
    let direction = sign * this.#pingPongDir;
    const period = 2 * duration;
    let distance = Math.abs(delta);
    if (Number.isFinite(period)) distance %= period;
    // Less than one full period remains, even if the period overflowed.
    const toEdge = direction > 0 ? duration - this.#time : this.#time;
    if (distance < toEdge) {
      this.#time += direction * distance;
    } else {
      distance -= toEdge;
      direction = -direction;
      if (distance >= duration) {
        distance -= duration;
        direction = -direction;
      }
      this.#time = direction > 0 ? distance : duration - distance;
    }
    this.#pingPongDir =
      this.#time === 0 || this.#time === duration || direction === sign
        ? 1
        : -1;
  }

  public override measureIntrinsic(out: Vector2): void {
    out.set(320, 140);
  }

  #emit(reason: AnimationClipPlayerChangeReason): void {
    if (this.disposed) return;
    this.notifyContentChange();
    const event: AnimationClipPlayerChangeEvent = {
      reason,
      activeClipId: this.#activeClipId,
      time: this.#time,
      playing: this.#playing,
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}

registerTrackedLayoutPrototype(AnimationClipPlayerWidget.prototype);
