/**
 * Multi-track animation dope sheet editor widget for `@fourjs/ui`.
 * All times are expressed strictly in seconds (§7a).
 */

import type { SceneKeyEvent } from "@fourjs/input";
import type { Vector2 } from "@fourjs/math";

import { idSequence, suppliedIds } from "./authoring-ids.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Interpolation easing mode for a {@link DopeSheetKeyframe}. */
export type DopeSheetEasing =
  "linear" | "step" | "ease-in" | "ease-out" | "ease-in-out" | "cubic";

/** Single keyframe on a {@link DopeSheetTrack}. */
export interface DopeSheetKeyframe {
  /** Unique keyframe identifier within its track. */
  readonly id: string;
  /** Time position in seconds (non-negative). */
  time: number;
  /** Authored numeric value at this keyframe. */
  value: number;
  /** Outgoing easing mode. */
  easing: DopeSheetEasing;
}

/** Initializer for {@link KeyframeDopeSheet.addKeyframe}. */
export interface DopeSheetKeyframeInit {
  /** Optional explicit keyframe identifier. */
  readonly id?: string;
  /** Time position in seconds. */
  readonly time: number;
  /** Numeric keyframe value. */
  readonly value: number;
  /** Outgoing easing mode. Default `"linear"`. */
  readonly easing?: DopeSheetEasing;
}

/** Animation property track inside a {@link KeyframeDopeSheet}. */
export interface DopeSheetTrack {
  /** Unique track identifier. */
  readonly id: string;
  /** Display name of the track. */
  name: string;
  /** Optional collapsible group name (`null` for ungrouped tracks). */
  group: string | null;
  /** Whether the track is muted. */
  muted: boolean;
  /** Whether the track is soloed. */
  solo: boolean;
  /** Whether the track rejects keyframe edits. */
  locked: boolean;
  /** Keyframes sorted ascending by `time` (seconds). */
  keyframes: DopeSheetKeyframe[];
}

/** Initializer for {@link KeyframeDopeSheet.addTrack}. */
export interface DopeSheetTrackInit {
  /** Optional explicit track identifier. */
  readonly id?: string;
  /** Display name of the track. */
  readonly name: string;
  /** Optional group name. */
  readonly group?: string | null;
  /** Initial muted flag. Default `false`. */
  readonly muted?: boolean;
  /** Initial solo flag. Default `false`. */
  readonly solo?: boolean;
  /** Initial locked flag. Default `false`. */
  readonly locked?: boolean;
  /** Initial keyframes on this track. */
  readonly keyframes?: readonly DopeSheetKeyframeInit[];
}

/** Reference identifying a keyframe inside a {@link KeyframeDopeSheet}. */
export interface DopeSheetKeyframeRef {
  /** Owning track identifier. */
  readonly trackId: string;
  /** Keyframe identifier within the track. */
  readonly keyframeId: string;
}

/** Serializable snapshot of a {@link KeyframeDopeSheet}. */
export interface DopeSheetSnapshot {
  /** Current playhead position in seconds. */
  readonly currentTime: number;
  /** Loop start in seconds. */
  readonly loopStart: number;
  /** Loop end in seconds. */
  readonly loopEnd: number;
  /** Cloned tracks and keyframes. */
  readonly tracks: readonly DopeSheetTrack[];
}

/** Event payload emitted when a {@link KeyframeDopeSheet} changes. */
export interface DopeSheetChangeEvent {
  /** Current playhead position in seconds. */
  readonly currentTime: number;
  /** Tracks in display order. */
  readonly tracks: readonly DopeSheetTrack[];
  /** Currently selected keyframe references. */
  readonly selected: readonly DopeSheetKeyframeRef[];
}

/** Configuration options for {@link KeyframeDopeSheet}. */
export interface KeyframeDopeSheetOptions extends UIWidgetOptions {
  /** Initial tracks. */
  readonly tracks?: readonly DopeSheetTrackInit[];
  /** Total clip duration in seconds. Default `10`. */
  readonly duration?: number;
  /** Frame rate used for frame snapping and arrow-key stepping. Default `30`. */
  readonly fps?: number;
  /** Whether time edits snap to `1 / fps` increments. Default `false`. */
  readonly snapToFrame?: boolean;
  /** Initial playhead time in seconds. Default `0`. */
  readonly currentTime?: number;
  /** Initial loop range start in seconds. Default `0`. */
  readonly loopStart?: number;
  /** Initial loop range end in seconds. Defaults to `duration`. */
  readonly loopEnd?: number;
  /** Maximum undo history depth. Default `100`. */
  readonly maxHistory?: number;
  /** Optional callback invoked after mutations. */
  readonly onChange?: (event: DopeSheetChangeEvent) => void;
}

interface ClipboardEntry {
  readonly trackId: string;
  readonly offset: number;
  readonly value: number;
  readonly easing: DopeSheetEasing;
}

const DEFAULT_WIDTH = 520;
const DEFAULT_HEIGHT = 240;

function refKey(trackId: string, keyframeId: string): string {
  return `${trackId.length}:${trackId}${keyframeId}`;
}

function parseRefKey(key: string): DopeSheetKeyframeRef {
  const start = key.indexOf(":") + 1;
  const end = start + Number(key.slice(0, start - 1));
  return { trackId: key.slice(start, end), keyframeId: key.slice(end) };
}

function requireFinite(...values: readonly number[]): void {
  if (!values.every(Number.isFinite))
    throw new RangeError("Keyframe data must be finite");
}

function cloneTrack(track: DopeSheetTrack): DopeSheetTrack {
  return {
    id: track.id,
    name: track.name,
    group: track.group,
    muted: track.muted,
    solo: track.solo,
    locked: track.locked,
    keyframes: track.keyframes.map((k) => ({ ...k })),
  };
}

/**
 * Multi-track animation dope sheet widget with track grouping, mute/solo/lock
 * controls, frame snapping, marquee time-range selection, batch shift/scale,
 * copy/paste across tracks, keyboard scrubbing, and undo/redo snapshots.
 */
export class KeyframeDopeSheet extends UIWidget {
  #tracks: DopeSheetTrack[] = [];
  readonly #collapsedGroups = new Set<string>();
  readonly #selected = new Set<string>();
  #clipboard: ClipboardEntry[] = [];
  #undoStack: DopeSheetSnapshot[] = [];
  #redoStack: DopeSheetSnapshot[] = [];

  #duration: number;
  #fps: number;
  #snapToFrame: boolean;
  #currentTime: number;
  #loopStart: number;
  #loopEnd: number;
  readonly #nextTrackId = idSequence("track-");
  readonly #nextKeyId = idSequence("kf-");

  readonly #maxHistory: number;
  readonly #onChange?: (event: DopeSheetChangeEvent) => void;

  constructor(options: KeyframeDopeSheetOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "grid",
        label: "Keyframe dope sheet",
        ...options.accessibility,
      },
    });
    requireFinite(
      options.duration ?? 10,
      options.fps ?? 30,
      options.currentTime ?? 0,
      options.loopStart ?? 0,
      options.loopEnd ?? 0,
    );
    this.#duration = Math.max(0.001, options.duration ?? 10);
    this.#fps = Math.max(1, options.fps ?? 30);
    this.#snapToFrame = options.snapToFrame ?? false;
    this.#loopStart = Math.max(
      0,
      Math.min(this.#duration, options.loopStart ?? 0),
    );
    this.#loopEnd = Math.max(
      this.#loopStart,
      Math.min(this.#duration, options.loopEnd ?? this.#duration),
    );
    this.#currentTime = Math.max(
      0,
      Math.min(this.#duration, options.currentTime ?? 0),
    );
    this.#maxHistory = Math.max(1, options.maxHistory ?? 100);
    this.#onChange = options.onChange;

    const tracks = options.tracks ?? [];
    const ids = suppliedIds(tracks);
    this.#tracks = tracks.map((track) =>
      this.#buildTrack(
        track,
        track.id ?? this.#nextTrackId((value) => ids.has(value)),
      ),
    );

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKeyDown(event);
      }),
    );
  }

  /** All tracks in display order. */
  get tracks(): readonly DopeSheetTrack[] {
    return this.#tracks;
  }

  /** Total clip duration in seconds. */
  get duration(): number {
    return this.#duration;
  }

  /** Frame rate used for frame snapping and keyboard stepping. */
  get fps(): number {
    return this.#fps;
  }

  /** Whether edits snap keyframe times to `1 / fps`. */
  get snapToFrame(): boolean {
    return this.#snapToFrame;
  }

  set snapToFrame(value: boolean) {
    this.#snapToFrame = value;
  }

  /** Current playhead time in seconds. */
  get currentTime(): number {
    return this.#currentTime;
  }

  /** Loop start time in seconds. */
  get loopStart(): number {
    return this.#loopStart;
  }

  /** Loop end time in seconds. */
  get loopEnd(): number {
    return this.#loopEnd;
  }

  /** Currently selected keyframe references. */
  get selectedKeyframes(): readonly DopeSheetKeyframeRef[] {
    return [...this.#selected].map(parseRefKey);
  }

  /** Whether an undo snapshot is available. */
  get canUndo(): boolean {
    return this.#undoStack.length > 0;
  }

  /** Whether a redo snapshot is available. */
  get canRedo(): boolean {
    return this.#redoStack.length > 0;
  }

  /** Snaps `seconds` to the nearest `1 / fps` boundary when `snapToFrame` is enabled. */
  snapTime(seconds: number): number {
    requireFinite(seconds);
    const clamped = Math.max(0, seconds);
    if (!this.#snapToFrame) return clamped;
    const frame = clamped * this.#fps;
    return Number.isFinite(frame) ? Math.round(frame) / this.#fps : clamped;
  }

  /** Moves the playhead to `seconds`, clamped to `[0, duration]`. */
  setCurrentTime(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    const clamped = Math.max(0, Math.min(this.#duration, seconds));
    if (clamped === this.#currentTime) return;
    this.#currentTime = clamped;
    this.#emitChange();
  }

  /** Updates the playback loop range `[start, end]` in seconds. */
  setLoopRange(start: number, end: number): void {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const lo = Math.max(0, Math.min(this.#duration, Math.min(start, end)));
    const hi = Math.max(lo, Math.min(this.#duration, Math.max(start, end)));
    this.#loopStart = lo;
    this.#loopEnd = hi;
    this.#emitChange();
  }

  /** Adds a track and returns it. */
  addTrack(init: DopeSheetTrackInit): DopeSheetTrack {
    if (init.id !== undefined && this.getTrack(init.id))
      throw new RangeError("Duplicate track ID: " + init.id);
    const track = this.#buildTrack(
      init,
      init.id ?? this.#nextTrackId((id) => this.getTrack(id) !== undefined),
    );
    this.#pushUndo();
    this.#tracks.push(track);
    this.#emitChange();
    return track;
  }

  /** Returns the track with `trackId`, or `undefined`. */
  getTrack(trackId: string): DopeSheetTrack | undefined {
    return this.#tracks.find((t) => t.id === trackId);
  }

  /** Removes a track and clears any keyframe selections on it. */
  removeTrack(trackId: string): boolean {
    const index = this.#tracks.findIndex((t) => t.id === trackId);
    if (index === -1) return false;
    this.#pushUndo();
    this.#tracks.splice(index, 1);
    for (const key of [...this.#selected]) {
      if (parseRefKey(key).trackId === trackId) {
        this.#selected.delete(key);
      }
    }
    this.#emitChange();
    return true;
  }

  /** Sets a track's muted flag. */
  setTrackMuted(trackId: string, muted: boolean): boolean {
    const track = this.getTrack(trackId);
    if (!track) return false;
    track.muted = muted;
    this.#emitChange();
    return true;
  }

  /** Sets a track's solo flag. */
  setTrackSolo(trackId: string, solo: boolean): boolean {
    const track = this.getTrack(trackId);
    if (!track) return false;
    track.solo = solo;
    this.#emitChange();
    return true;
  }

  /** Sets a track's locked flag. */
  setTrackLocked(trackId: string, locked: boolean): boolean {
    const track = this.getTrack(trackId);
    if (!track) return false;
    track.locked = locked;
    this.#emitChange();
    return true;
  }

  /**
   * Returns whether `trackId` contributes to evaluation given mute/solo state:
   * if any track is soloed, only non-muted soloed tracks are active.
   */
  isTrackActive(trackId: string): boolean {
    const track = this.getTrack(trackId);
    if (!track || track.muted) return false;
    const anySolo = this.#tracks.some((t) => t.solo);
    return anySolo ? track.solo : true;
  }

  /** Toggles collapsed state for a named track group. */
  toggleGroupCollapsed(group: string): boolean {
    if (this.#collapsedGroups.has(group)) {
      this.#collapsedGroups.delete(group);
      this.#emitChange();
      return false;
    }
    this.#collapsedGroups.add(group);
    this.#emitChange();
    return true;
  }

  /** Returns whether `group` is currently collapsed. */
  isGroupCollapsed(group: string): boolean {
    return this.#collapsedGroups.has(group);
  }

  /** Returns tracks whose owning group is not collapsed. */
  visibleTracks(): readonly DopeSheetTrack[] {
    return this.#tracks.filter(
      (t) => t.group === null || !this.#collapsedGroups.has(t.group),
    );
  }

  /** Adds a keyframe to an unlocked track and keeps keyframes sorted by time. */
  addKeyframe(
    trackId: string,
    init: DopeSheetKeyframeInit,
  ): DopeSheetKeyframe | null {
    const track = this.getTrack(trackId);
    if (
      !track ||
      track.locked ||
      !Number.isFinite(init.time) ||
      !Number.isFinite(init.value)
    )
      return null;
    const occupied = (id: string) =>
      track.keyframes.some((key) => key.id === id);
    if (init.id !== undefined && occupied(init.id)) return null;
    const kf = this.#buildKey(init, init.id ?? this.#nextKeyId(occupied));
    this.#pushUndo();
    track.keyframes.push(kf);
    track.keyframes.sort((a, b) => a.time - b.time);
    this.#emitChange();
    return kf;
  }

  /** Removes a keyframe from an unlocked track. */
  removeKeyframe(trackId: string, keyframeId: string): boolean {
    const track = this.getTrack(trackId);
    if (!track || track.locked) return false;
    const index = track.keyframes.findIndex((k) => k.id === keyframeId);
    if (index === -1) return false;
    this.#pushUndo();
    track.keyframes.splice(index, 1);
    this.#selected.delete(refKey(trackId, keyframeId));
    this.#emitChange();
    return true;
  }

  /** Moves a keyframe to `newTime` (seconds) on an unlocked track. */
  moveKeyframe(trackId: string, keyframeId: string, newTime: number): boolean {
    if (!Number.isFinite(newTime)) return false;
    const track = this.getTrack(trackId);
    if (!track || track.locked) return false;
    const kf = track.keyframes.find((k) => k.id === keyframeId);
    if (!kf) return false;
    this.#pushUndo();
    kf.time = this.snapTime(newTime);
    track.keyframes.sort((a, b) => a.time - b.time);
    this.#emitChange();
    return true;
  }

  /** Updates a keyframe's numeric value on an unlocked track. */
  setKeyframeValue(
    trackId: string,
    keyframeId: string,
    value: number,
  ): boolean {
    if (!Number.isFinite(value)) return false;
    const track = this.getTrack(trackId);
    if (!track || track.locked) return false;
    const kf = track.keyframes.find((k) => k.id === keyframeId);
    if (!kf) return false;
    this.#pushUndo();
    kf.value = value;
    this.#emitChange();
    return true;
  }

  /** Updates a keyframe's easing mode on an unlocked track. */
  setKeyframeEasing(
    trackId: string,
    keyframeId: string,
    easing: DopeSheetEasing,
  ): boolean {
    const track = this.getTrack(trackId);
    if (!track || track.locked) return false;
    const kf = track.keyframes.find((k) => k.id === keyframeId);
    if (!kf) return false;
    this.#pushUndo();
    kf.easing = easing;
    this.#emitChange();
    return true;
  }

  /** Selects a single keyframe (toggling when `additive` is `true`). */
  selectKeyframe(trackId: string, keyframeId: string, additive = false): void {
    const track = this.getTrack(trackId);
    if (!track || !track.keyframes.some((k) => k.id === keyframeId)) return;
    const key = refKey(trackId, keyframeId);
    if (!additive) {
      this.#selected.clear();
      this.#selected.add(key);
    } else if (this.#selected.has(key)) {
      this.#selected.delete(key);
    } else {
      this.#selected.add(key);
    }
    this.#emitChange();
  }

  /** Selects all keyframes within `[minTime, maxTime]` across visible or specified tracks. */
  selectInTimeRange(
    minTime: number,
    maxTime: number,
    trackIds?: readonly string[],
    additive = false,
  ): readonly DopeSheetKeyframeRef[] {
    const lo = Math.min(minTime, maxTime);
    const hi = Math.max(minTime, maxTime);
    const filter = trackIds ? new Set(trackIds) : null;
    if (!additive) this.#selected.clear();
    for (const track of filter ? this.#tracks : this.visibleTracks()) {
      if (filter && !filter.has(track.id)) continue;
      for (const kf of track.keyframes) {
        if (kf.time >= lo && kf.time <= hi) {
          this.#selected.add(refKey(track.id, kf.id));
        }
      }
    }
    this.#emitChange();
    return this.selectedKeyframes;
  }

  /** Clears all keyframe selections. */
  clearSelection(): void {
    if (this.#selected.size === 0) return;
    this.#selected.clear();
    this.#emitChange();
  }

  /** Shifts all selected keyframes on unlocked tracks by `deltaSeconds`. */
  shiftSelected(deltaSeconds: number): number {
    if (!Number.isFinite(deltaSeconds)) return 0;
    return this.#retimeSelected((time) => time + deltaSeconds);
  }

  /** Scales selected keyframe times around the given pivot. */
  scaleSelected(pivotSeconds: number, factor: number): number {
    if (
      !Number.isFinite(pivotSeconds) ||
      !Number.isFinite(factor) ||
      factor <= 0
    )
      return 0;
    return this.#retimeSelected(
      (time) => pivotSeconds + (time - pivotSeconds) * factor,
    );
  }

  #retimeSelected(transform: (time: number) => number): number {
    if (this.#selected.size === 0) return 0;
    const updates: { key: DopeSheetKeyframe; time: number }[] = [];
    const touchedTracks = new Set<DopeSheetTrack>();
    for (const track of this.#tracks) {
      if (track.locked) continue;
      for (const key of track.keyframes) {
        if (!this.#selected.has(refKey(track.id, key.id))) continue;
        const proposed = transform(key.time);
        if (!Number.isFinite(proposed)) return 0;
        const time = this.snapTime(proposed);
        if (time === key.time) continue;
        updates.push({ key, time });
        touchedTracks.add(track);
      }
    }
    if (updates.length === 0) return 0;
    this.#pushUndo();
    for (const { key, time } of updates) key.time = time;
    for (const track of touchedTracks)
      track.keyframes.sort((a, b) => a.time - b.time);
    this.#emitChange();
    return updates.length;
  }

  /** Deletes all selected keyframes on unlocked tracks in one undoable step. */
  deleteSelected(): number {
    if (this.#selected.size === 0) return 0;
    const remaining = new Map<DopeSheetTrack, DopeSheetKeyframe[]>();
    const removed: string[] = [];
    for (const track of this.#tracks) {
      if (track.locked) continue;
      const kept = track.keyframes.filter((key) => {
        const ref = refKey(track.id, key.id);
        if (!this.#selected.has(ref)) return true;
        removed.push(ref);
        return false;
      });
      if (kept.length !== track.keyframes.length) remaining.set(track, kept);
    }
    if (removed.length === 0) return 0;
    this.#pushUndo();
    for (const [track, keys] of remaining) track.keyframes = keys;
    for (const ref of removed) this.#selected.delete(ref);
    this.#emitChange();
    return removed.length;
  }

  /** Copies selected keyframes into the internal clipboard preserving relative offsets. */
  copySelected(): number {
    const items: Array<{ trackId: string; kf: DopeSheetKeyframe }> = [];
    let minTime = Infinity;
    for (const track of this.#tracks) {
      for (const kf of track.keyframes) {
        if (this.#selected.has(refKey(track.id, kf.id))) {
          minTime = Math.min(minTime, kf.time);
          items.push({ trackId: track.id, kf });
        }
      }
    }
    if (items.length === 0) return 0;
    this.#clipboard = items.map((item) => ({
      trackId: item.trackId,
      offset: item.kf.time - minTime,
      value: item.kf.value,
      easing: item.kf.easing,
    }));
    return this.#clipboard.length;
  }

  /** Pastes clipboard keyframes starting at `targetTime` (seconds) into unlocked tracks. */
  pasteAt(targetTime: number): number {
    if (!Number.isFinite(targetTime) || this.#clipboard.length === 0) return 0;
    const tracks = new Map(this.#tracks.map((track) => [track.id, track]));
    const pending = new Map<DopeSheetTrack, DopeSheetKeyframeInit[]>();
    let count = 0;
    for (const entry of this.#clipboard) {
      const track = tracks.get(entry.trackId);
      if (!track || track.locked) continue;
      const time = targetTime + entry.offset;
      if (!Number.isFinite(time) || !Number.isFinite(entry.value)) return 0;
      let keys = pending.get(track);
      if (!keys) pending.set(track, (keys = []));
      keys.push({ time, value: entry.value, easing: entry.easing });
      count++;
    }
    if (count === 0) return 0;
    this.#pushUndo();
    for (const [track, keys] of pending) {
      const ids = new Set(track.keyframes.map((key) => key.id));
      for (const key of keys) {
        track.keyframes.push(
          this.#buildKey(
            key,
            this.#nextKeyId((value) => ids.has(value)),
          ),
        );
      }
      track.keyframes.sort((a, b) => a.time - b.time);
    }
    this.#emitChange();
    return count;
  }

  /** Reverts the last undoable edit. */
  undo(): boolean {
    const prev = this.#undoStack.pop();
    if (!prev) return false;
    this.#redoStack.push(this.toSnapshot());
    this.#applySnapshot(prev);
    this.#emitChange();
    return true;
  }

  /** Reapplies the last undone edit. */
  redo(): boolean {
    const next = this.#redoStack.pop();
    if (!next) return false;
    this.#undoStack.push(this.toSnapshot());
    this.#applySnapshot(next);
    this.#emitChange();
    return true;
  }

  /** Captures a serializable snapshot of the dope sheet. */
  toSnapshot(): DopeSheetSnapshot {
    return {
      currentTime: this.#currentTime,
      loopStart: this.#loopStart,
      loopEnd: this.#loopEnd,
      tracks: this.#tracks.map(cloneTrack),
    };
  }

  /** Restores dope sheet state from `snapshot`. */
  loadSnapshot(snapshot: DopeSheetSnapshot): void {
    requireFinite(snapshot.currentTime, snapshot.loopStart, snapshot.loopEnd);
    suppliedIds(snapshot.tracks);
    const tracks = snapshot.tracks.map((track) => {
      suppliedIds(track.keyframes);
      for (const key of track.keyframes) requireFinite(key.time, key.value);
      const copy = cloneTrack(track);
      copy.keyframes.sort((a, b) => a.time - b.time);
      return copy;
    });
    this.#pushUndo();
    this.#applySnapshot({ ...snapshot, tracks });
    this.#emitChange();
  }

  override measureIntrinsic(out: Vector2): void {
    out.set(this.width ?? DEFAULT_WIDTH, this.height ?? DEFAULT_HEIGHT);
  }

  #buildKey(init: DopeSheetKeyframeInit, id: string): DopeSheetKeyframe {
    requireFinite(init.value);
    return {
      id,
      time: this.snapTime(init.time),
      value: init.value,
      easing: init.easing ?? "linear",
    };
  }

  #buildTrack(init: DopeSheetTrackInit, id: string): DopeSheetTrack {
    const keys = init.keyframes ?? [];
    const ids = suppliedIds(keys);
    const keyframes = keys.map((key) =>
      this.#buildKey(key, key.id ?? this.#nextKeyId((value) => ids.has(value))),
    );
    keyframes.sort((a, b) => a.time - b.time);
    return {
      id,
      name: init.name,
      group: init.group ?? null,
      muted: init.muted ?? false,
      solo: init.solo ?? false,
      locked: init.locked ?? false,
      keyframes,
    };
  }

  #pushUndo(): void {
    this.#undoStack.push(this.toSnapshot());
    if (this.#undoStack.length > this.#maxHistory) {
      this.#undoStack.shift();
    }
    this.#redoStack = [];
  }

  #applySnapshot(snapshot: DopeSheetSnapshot): void {
    this.#currentTime = snapshot.currentTime;
    this.#loopStart = snapshot.loopStart;
    this.#loopEnd = snapshot.loopEnd;
    this.#tracks = [...snapshot.tracks];
    this.#selected.clear();
  }

  #handleKeyDown(event: SceneKeyEvent): void {
    const mod = event.modifiers.ctrl || event.modifiers.meta;
    if (mod && event.key.toLowerCase() === "z") {
      if (event.modifiers.shift) {
        this.redo();
      } else {
        this.undo();
      }
      return;
    }
    if (mod && event.key.toLowerCase() === "y") {
      this.redo();
      return;
    }
    const frameStep = (event.modifiers.shift ? 10 : 1) / this.#fps;
    switch (event.key) {
      case "ArrowRight":
        this.setCurrentTime(this.#currentTime + frameStep);
        break;
      case "ArrowLeft":
        this.setCurrentTime(this.#currentTime - frameStep);
        break;
      case "Home":
        this.setCurrentTime(this.#loopStart);
        break;
      case "End":
        this.setCurrentTime(this.#loopEnd);
        break;
      case "Delete":
      case "Backspace":
        this.deleteSelected();
        break;
      case "Escape":
        this.clearSelection();
        break;
    }
  }

  #emitChange(): void {
    this.notifyContentChange();
    this.#onChange?.({
      currentTime: this.#currentTime,
      tracks: this.#tracks,
      selected: this.selectedKeyframes,
    });
  }
}
