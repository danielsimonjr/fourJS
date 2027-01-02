/**
 * Workspace authoring widgets for `@fourjs/ui`:
 * - {@link TimelineWidget}: multi-track keyframe scrubber with playback, zoom/scroll, and keyboard navigation
 * - {@link CommandPalette}: fuzzy-searchable command launcher with category/keyword matching and keyboard execution
 * - {@link AccordionSection}: accessible collapsible inspector disclosure panel
 */

import type { SceneKeyEvent } from "@fourjs/input";
import type { Vector2 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";

import { isActivationKey } from "./button.js";
import { Panel } from "./panel.js";
import { requireFinite, requireNonNegative, resolveValue } from "./numbers.js";
import {
  UIWidget,
  focusedWidget,
  type UIWidgetOptions,
  type WidgetAccessibilityItem,
  type WidgetAccessibilityValue,
} from "./widget.js";

/** Keyframe descriptor stored inside a {@link TimelineTrack}. */
export interface TimelineKeyframe {
  /** Unique identifier within its track. */
  readonly id: string;
  /** Time position in seconds. */
  time: number;
  /** Optional display label. */
  readonly label?: string;
  /** Optional easing identifier. */
  readonly easing?: string;
}

/** Track definition managed by {@link TimelineWidget}. */
export interface TimelineTrack {
  /** Unique track identifier. */
  readonly id: string;
  /** Human-readable track name. */
  label: string;
  /** Ordered keyframe entries sorted ascending by `time`. */
  readonly keyframes: TimelineKeyframe[];
  /** Whether playback mutes this track. */
  muted: boolean;
  /** Whether editing keyframes on this track is disabled. */
  locked: boolean;
}

/** Input options for adding a track to {@link TimelineWidget}. */
export interface TimelineTrackInit {
  /** Unique track identifier. */
  readonly id: string;
  /** Human-readable track name. */
  readonly label: string;
  /** Optional initial keyframes. */
  readonly keyframes?: readonly TimelineKeyframe[];
  /** Initial muted flag. Default `false`. */
  readonly muted?: boolean;
  /** Initial locked flag. Default `false`. */
  readonly locked?: boolean;
}

/** Construction options for {@link TimelineWidget}. */
export interface TimelineWidgetOptions extends UIWidgetOptions {
  /** Total timeline duration in seconds. Default `10`. */
  duration?: number;
  /** Frames per second used for frame stepping. Default `30`. */
  fps?: number;
  /** Initial playhead time in seconds. Default `0`. */
  currentTime?: number;
  /** Optional snap interval in seconds (`0` disables snapping). Default `0`. */
  snapInterval?: number;
  /** Whether playback wraps at `duration`. Default `false`. */
  loop?: boolean;
  /** Horizontal viewport zoom factor (`>= 1`). Default `1`. */
  zoom?: number;
  /** Horizontal normalized scroll offset in `[0, 1]`. Default `0`. */
  scrollOffset?: number;
}

function requirePositive(owner: string, name: string, value: number): number {
  const n = requireFinite(owner, name, value);
  if (n <= 0) {
    throw new RangeError(
      `${owner}: ${name} must be > 0; got ${String(value)} (§85).`,
    );
  }
  return n;
}

function requireZoom(value: number): number {
  const zoom = requireFinite("TimelineWidget", "zoom", value);
  if (zoom < 1)
    throw new RangeError(
      `TimelineWidget: zoom must be >= 1; got ${String(value)} (§85).`,
    );
  return zoom;
}

/** Throws when two entries share an `id`. */
function requireUniqueIds(
  owner: string,
  entries: readonly { readonly id: string }[],
): void {
  const seen = new Set<string>();
  for (const { id } of entries) {
    if (seen.has(id)) throw new RangeError(`${owner} "${id}".`);
    seen.add(id);
  }
}

/**
 * Retained-mode animation timeline and keyframe scrubber for 3D scene editors.
 */
export class TimelineWidget extends UIWidget {
  readonly duration: number;
  readonly fps: number;
  readonly snapInterval: number;
  loop: boolean;
  readonly #tracks: TimelineTrack[] = [];
  #currentTime = 0;
  #playing = false;
  #zoom = 1;
  #scrollOffset = 0;
  #selectedTrackId: string | null = null;
  #selectedKeyframeId: string | null = null;

  constructor(options: TimelineWidgetOptions = {}) {
    super({ focusable: true, role: "slider", ...options });
    this.duration = requirePositive(
      "TimelineWidget",
      "duration",
      options.duration ?? 10,
    );
    this.fps = requirePositive("TimelineWidget", "fps", options.fps ?? 30);
    this.snapInterval = requireNonNegative(
      "TimelineWidget",
      "snapInterval",
      options.snapInterval ?? 0,
    );
    this.loop = options.loop ?? false;
    this.#zoom = requireZoom(options.zoom ?? 1);
    this.#scrollOffset = Math.min(
      1,
      requireNonNegative(
        "TimelineWidget",
        "scrollOffset",
        options.scrollOffset ?? 0,
      ),
    );
    this.#currentTime = this.#resolveTime(options.currentTime ?? 0);

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Current playhead position in seconds. */
  get currentTime(): number {
    return this.#currentTime;
  }

  /** The playhead position and range for the accessibility mirror. */
  override get accessibilityValue(): WidgetAccessibilityValue {
    return { min: 0, max: this.duration, now: this.#currentTime };
  }

  /** Current playhead position rounded to the nearest integer frame. */
  get currentFrame(): number {
    return Math.round(this.#currentTime * this.fps);
  }

  /** Whether playback is active. */
  get playing(): boolean {
    return this.#playing;
  }

  /** Current horizontal zoom multiplier. */
  get zoom(): number {
    return this.#zoom;
  }

  /** Current horizontal normalized scroll offset. */
  get scrollOffset(): number {
    return this.#scrollOffset;
  }

  /** Read-only snapshot of all tracks in insertion order. */
  get tracks(): readonly TimelineTrack[] {
    return this.#tracks.map((track) => this.#cloneTrack(track));
  }

  /** Currently selected keyframe identifier, or `null`. */
  get selectedKeyframeId(): string | null {
    return this.#selectedKeyframeId;
  }

  /** Sets the playhead position in seconds (clamped and snapped). */
  setTime(seconds: number): void {
    this.#moveTo(this.#resolveTime(seconds));
  }

  /** Moves the playhead without snapping, so that small steps add up. */
  #advanceTo(seconds: number): void {
    this.#moveTo(resolveValue(seconds, 0, this.duration, 0));
  }

  #moveTo(next: number): void {
    if (next === this.#currentTime) return;
    const previous = this.#currentTime;
    this.#currentTime = next;
    this.notifyContentChange();
    if (this.listenerCount("uivaluechange") > 0) {
      this.emit("uivaluechange", { widget: this, previous, current: next });
    }
  }

  /** Steps the playhead by `deltaFrames` frames at {@link TimelineWidget.fps}, without snapping. */
  stepFrame(deltaFrames: number): void {
    const frames = requireFinite("TimelineWidget", "deltaFrames", deltaFrames);
    this.#advanceTo(this.#currentTime + frames / this.fps);
  }

  /** Toggles play/pause state and emits `uiactivate`. */
  togglePlay(): void {
    this.#playing = !this.#playing;
    this.notifyContentChange();
    if (this.listenerCount("uiactivate") > 0) {
      this.emit("uiactivate", {
        widget: this,
        source: "programmatic",
        pointerEvent: null,
      });
    }
  }

  /** Advances the playhead by `deltaSeconds` while {@link playing} is true, without snapping. */
  tick(deltaSeconds: number): void {
    if (!this.#playing || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
      return;
    }
    const raw = this.#currentTime + deltaSeconds;
    if (raw >= this.duration) {
      if (this.loop) {
        this.#advanceTo(raw % this.duration);
      } else {
        this.#playing = false;
        if (this.#currentTime === this.duration) this.notifyContentChange();
        else this.#advanceTo(this.duration);
      }
      return;
    }
    this.#advanceTo(raw);
  }

  /** Sets the horizontal zoom factor (`>= 1`). */
  setZoom(zoom: number): void {
    this.#zoom = requireZoom(zoom);
    this.notifyContentChange();
  }

  /** Sets the normalized scroll offset (`>= 0`, clamped to `1`). */
  setScrollOffset(offset: number): void {
    this.#scrollOffset = Math.min(
      1,
      requireNonNegative("TimelineWidget", "scrollOffset", offset),
    );
    this.notifyContentChange();
  }

  /** First visible time. An offset of 1 shows the end of the timeline. */
  get #viewStart(): number {
    return this.#scrollOffset * (this.duration - this.duration / this.#zoom);
  }

  /** Maps a time value in seconds into a `[0, 1]` viewport coordinate. */
  timeToNormalized(time: number): number {
    const visibleSpan = this.duration / this.#zoom;
    return (time - this.#viewStart) / visibleSpan;
  }

  /** Maps a `[0, 1]` viewport coordinate into a time value in seconds. */
  normalizedToTime(fraction: number): number {
    const visibleSpan = this.duration / this.#zoom;
    return this.#viewStart + fraction * visibleSpan;
  }

  /** Scrubs the playhead to the time corresponding to a normalized viewport coordinate. */
  scrubNormalized(fraction: number): void {
    this.setTime(this.normalizedToTime(fraction));
  }

  /** Adds a new track with sorted keyframes. Throws on a duplicate track or keyframe ID. */
  addTrack(init: TimelineTrackInit): TimelineTrack {
    if (this.#tracks.some((t) => t.id === init.id)) {
      throw new RangeError(`TimelineWidget: duplicate track "${init.id}".`);
    }
    requireUniqueIds(
      `TimelineWidget: track "${init.id}" has duplicate keyframe`,
      init.keyframes ?? [],
    );
    const keyframes = (init.keyframes ?? []).map((kf) => ({
      ...kf,
      time: this.#resolveTime(kf.time),
    }));
    keyframes.sort((a, b) => a.time - b.time);
    const track: TimelineTrack = {
      id: init.id,
      label: init.label,
      keyframes,
      muted: init.muted ?? false,
      locked: init.locked ?? false,
    };
    this.#tracks.push(track);
    this.notifyContentChange();
    return this.#cloneTrack(track);
  }

  #cloneTrack(track: TimelineTrack): TimelineTrack {
    return {
      id: track.id,
      label: track.label,
      keyframes: track.keyframes.map((kf) => ({ ...kf })),
      muted: track.muted,
      locked: track.locked,
    };
  }

  /** Removes a track by ID, clearing selection if it belonged to the track. */
  removeTrack(trackId: string): boolean {
    const index = this.#tracks.findIndex((t) => t.id === trackId);
    if (index < 0) return false;
    this.#tracks.splice(index, 1);
    if (this.#selectedTrackId === trackId) {
      this.#selectedTrackId = null;
      this.#selectedKeyframeId = null;
    }
    this.notifyContentChange();
    return true;
  }

  /** Inserts a keyframe into an unlocked track, keeping keyframes sorted by time. */
  addKeyframe(trackId: string, keyframe: TimelineKeyframe): boolean {
    const track = this.#tracks.find((t) => t.id === trackId);
    if (!track || track.locked) return false;
    if (track.keyframes.some((k) => k.id === keyframe.id)) return false;
    track.keyframes.push({
      ...keyframe,
      time: this.#resolveTime(keyframe.time),
    });
    track.keyframes.sort((a, b) => a.time - b.time);
    this.notifyContentChange();
    return true;
  }

  /** Moves an existing keyframe on an unlocked track and re-sorts the track. */
  moveKeyframe(trackId: string, keyframeId: string, nextTime: number): boolean {
    const track = this.#tracks.find((t) => t.id === trackId);
    if (!track || track.locked) return false;
    const kf = track.keyframes.find((k) => k.id === keyframeId);
    if (!kf) return false;
    kf.time = this.#resolveTime(nextTime);
    track.keyframes.sort((a, b) => a.time - b.time);
    this.notifyContentChange();
    return true;
  }

  /** Deletes a keyframe from an unlocked track. */
  removeKeyframe(trackId: string, keyframeId: string): boolean {
    const track = this.#tracks.find((t) => t.id === trackId);
    if (!track || track.locked) return false;
    const index = track.keyframes.findIndex((k) => k.id === keyframeId);
    if (index < 0) return false;
    track.keyframes.splice(index, 1);
    if (
      this.#selectedTrackId === trackId &&
      this.#selectedKeyframeId === keyframeId
    ) {
      this.#selectedTrackId = null;
      this.#selectedKeyframeId = null;
    }
    this.notifyContentChange();
    return true;
  }

  /** Selects a keyframe, or clears selection when `trackId` is `null`. */
  selectKeyframe(trackId: string | null, keyframeId: string | null): boolean {
    if (trackId === null || keyframeId === null) {
      this.#selectedTrackId = null;
      this.#selectedKeyframeId = null;
      this.notifyContentChange();
      return true;
    }
    const track = this.#tracks.find((t) => t.id === trackId);
    if (!track || !track.keyframes.some((k) => k.id === keyframeId)) {
      return false;
    }
    this.#selectedTrackId = trackId;
    this.#selectedKeyframeId = keyframeId;
    this.notifyContentChange();
    return true;
  }

  #resolveTime(value: number): number {
    const time = requireFinite("TimelineWidget", "time", value);
    return resolveValue(time, 0, this.duration, this.snapInterval);
  }

  #handleKey(event: SceneKeyEvent): void {
    // A key of a child control bubbles up to this widget.
    if (event.target !== this || this.disabled || !this.enabled) return;
    if (event.modifiers.ctrl || event.modifiers.meta) return;
    const step = event.modifiers.shift ? 10 : 1;
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        this.stepFrame(step);
        return;
      case "ArrowLeft":
        event.preventDefault();
        this.stepFrame(-step);
        return;
      case "Home":
        event.preventDefault();
        this.setTime(0);
        return;
      case "End":
        event.preventDefault();
        this.#advanceTo(this.duration);
        return;
      case " ":
        if (!isActivationKey(event)) return;
        event.preventDefault();
        this.togglePlay();
        return;
      case "Delete":
      case "Backspace":
        if (this.#selectedTrackId && this.#selectedKeyframeId) {
          event.preventDefault();
          this.removeKeyframe(this.#selectedTrackId, this.#selectedKeyframeId);
        }
        return;
      default:
        return;
    }
  }
}

/** Command entry registered inside {@link CommandPalette}. */
export interface CommandItem {
  /** Unique command identifier. */
  readonly id: string;
  /** Primary display title. */
  readonly label: string;
  /** Optional grouping category. */
  readonly category?: string;
  /** Optional keyboard shortcut hint (e.g. `"Shift+A"`). */
  readonly shortcut?: string;
  /** Additional search keywords matched by fuzzy filtering. */
  readonly keywords?: readonly string[];
  /** Whether the command cannot be executed. */
  readonly disabled?: boolean;
  /** Optional callback invoked when the command executes. */
  readonly run?: () => void;
}

/** Construction options for {@link CommandPalette}. */
export interface CommandPaletteOptions extends UIWidgetOptions {
  /** Initial command registry. */
  commands?: readonly CommandItem[];
  /** Initial visibility state. Default `true`. */
  open?: boolean;
}

function fuzzyScore(query: string, command: CommandItem): number {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return 1;
  const haystacks = [
    command.label.toLowerCase(),
    (command.category ?? "").toLowerCase(),
    ...(command.keywords ?? []).map((k) => k.toLowerCase()),
  ];
  let best = 0;
  for (const text of haystacks) {
    if (text.length === 0) continue;
    const idx = text.indexOf(q);
    if (idx === 0) return 100;
    if (idx > 0) {
      best = Math.max(best, 60 - Math.min(30, idx));
      continue;
    }
    let qi = 0;
    let streak = 0;
    let score = 0;
    for (let ti = 0; ti < text.length && qi < q.length; ti++) {
      if (text[ti] === q[qi]) {
        qi++;
        streak++;
        score += 2 + streak;
      } else {
        streak = 0;
      }
    }
    if (qi === q.length) {
      best = Math.max(best, (30 * score) / (30 + score));
    }
  }
  return best;
}

/**
 * Fuzzy-searchable command launcher widget with keyboard navigation and execution.
 */
export class CommandPalette extends UIWidget {
  readonly #commands: CommandItem[] = [];
  #filtered: CommandItem[] = [];
  #query = "";
  #open: boolean;
  #activeIndex = -1;

  constructor(options: CommandPaletteOptions = {}) {
    super({ focusable: true, role: "listbox", ...options });
    this.#open = options.open ?? true;
    this.visible = this.#open;
    requireUniqueIds(
      "CommandPalette: duplicate command",
      options.commands ?? [],
    );
    for (const cmd of options.commands ?? []) {
      this.#commands.push(cmd);
    }
    this.#refreshFilter();

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Whether the palette is currently open. */
  get open(): boolean {
    return this.#open;
  }

  /** Current search query string. */
  get query(): string {
    return this.#query;
  }

  /** Filtered commands ordered by fuzzy match score. */
  get filteredCommands(): readonly CommandItem[] {
    return this.#filtered;
  }

  /** Index of the highlighted enabled command in {@link filteredCommands}, or `-1`. */
  get activeIndex(): number {
    return this.#activeIndex;
  }

  /** The filtered options and active command for the accessibility mirror. */
  override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
    return this.#filtered.map((command, index) => ({
      key: command.id,
      role: "option",
      label: command.label,
      selected: index === this.#activeIndex,
      disabled: command.disabled,
    }));
  }

  /** Opens the palette and makes it visible. */
  show(): void {
    if (this.#open) return;
    this.#open = true;
    this.visible = true;
    this.notifyContentChange();
  }

  /** Closes the palette and hides it. */
  hide(): void {
    if (!this.#open) return;
    this.#open = false;
    this.visible = false;
    this.blur();
    this.notifyContentChange();
  }

  /** Toggles between open and hidden states. */
  toggle(): void {
    if (this.#open) this.hide();
    else this.show();
  }

  /** Updates the search query and recomputes filtered command ordering. */
  setQuery(query: string): void {
    this.#query = query;
    this.#refreshFilter();
    this.notifyContentChange();
  }

  /** Adds a command to the palette. Throws if `command.id` already exists. */
  registerCommand(command: CommandItem): void {
    if (this.#commands.some((c) => c.id === command.id)) {
      throw new RangeError(
        `CommandPalette: duplicate command "${command.id}".`,
      );
    }
    this.#commands.push(command);
    this.#refreshFilter();
    this.notifyContentChange();
  }

  /** Removes a command by ID. Returns `true` if removed. */
  unregisterCommand(id: string): boolean {
    const index = this.#commands.findIndex((c) => c.id === id);
    if (index < 0) return false;
    this.#commands.splice(index, 1);
    this.#refreshFilter();
    this.notifyContentChange();
    return true;
  }

  /** Executes the currently highlighted command, closes the palette, and emits `uiactivate`. */
  executeActive(): boolean {
    if (
      !this.#open ||
      this.#activeIndex < 0 ||
      this.#activeIndex >= this.#filtered.length
    ) {
      return false;
    }
    const cmd = this.#filtered[this.#activeIndex];
    return this.#runCommand(cmd, "keyboard");
  }

  /** Executes a registered enabled command by ID. */
  executeById(id: string): boolean {
    const cmd = this.#commands.find((c) => c.id === id);
    if (!cmd) return false;
    return this.#runCommand(cmd, "programmatic");
  }

  #runCommand(
    cmd: CommandItem,
    source: "keyboard" | "pointer" | "programmatic",
  ): boolean {
    if (this.disabled || !this.enabled || this.disposed || cmd.disabled)
      return false;
    this.hide();
    cmd.run?.();
    if (this.listenerCount("uiactivate") > 0) {
      this.emit("uiactivate", { widget: this, source, pointerEvent: null });
    }
    return true;
  }

  #refreshFilter(): void {
    const scored = this.#commands
      .map((cmd, order) => ({
        cmd,
        order,
        score: fuzzyScore(this.#query, cmd),
      }))
      .filter((entry) => entry.score > 0);
    scored.sort((a, b) => b.score - a.score || a.order - b.order);
    this.#filtered = scored.map((entry) => entry.cmd);
    this.#activeIndex = this.#filtered.findIndex((c) => !c.disabled);
  }

  #moveActive(delta: 1 | -1): void {
    const count = this.#filtered.length;
    if (count === 0) return;
    let cursor = this.#activeIndex;
    for (let step = 0; step < count; step++) {
      cursor = (cursor + delta + count) % count;
      if (!this.#filtered[cursor].disabled) {
        this.#activeIndex = cursor;
        this.notifyContentChange();
        return;
      }
    }
  }

  #handleKey(event: SceneKeyEvent): void {
    // A key of a child control bubbles up to this widget.
    if (event.target !== this || this.disabled || !this.enabled || !this.#open)
      return;
    if (event.modifiers.ctrl || event.modifiers.meta) return;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.#moveActive(1);
        return;
      case "ArrowUp":
        event.preventDefault();
        this.#moveActive(-1);
        return;
      case "Home":
        event.preventDefault();
        this.#activeIndex = this.#filtered.findIndex((c) => !c.disabled);
        this.notifyContentChange();
        return;
      case "End": {
        event.preventDefault();
        let last = -1;
        for (let i = this.#filtered.length - 1; i >= 0; i--) {
          if (!this.#filtered[i].disabled) {
            last = i;
            break;
          }
        }
        this.#activeIndex = last;
        this.notifyContentChange();
        return;
      }
      case "Enter":
        if (!isActivationKey(event)) return;
        event.preventDefault();
        this.executeActive();
        return;
      case "Escape":
        event.preventDefault();
        this.hide();
        return;
      default:
        return;
    }
  }
}

/** Construction options for {@link AccordionSection}. */
export interface AccordionSectionOptions extends UIWidgetOptions {
  /** Header title text. */
  title: string;
  /** Optional summary badge shown alongside the title. */
  badge?: string;
  /** Whether the section starts expanded. Default `true`. */
  expanded?: boolean;
  /** Header bar height in UI units (`> 0`). Default `28`. */
  headerHeight?: number;
  /** Content body height in UI units (`>= 0`). Default `0`. */
  bodyHeight?: number;
}

/**
 * Collapsible inspector disclosure section that toggles child visibility and
 * exposes its effective height to layout skins.
 */
export class AccordionSection extends UIWidget {
  readonly headerHeight: number;
  readonly bodyHeight: number;
  #title: string;
  #badge: string;
  #expanded: boolean;
  readonly #body: Panel;

  constructor(options: AccordionSectionOptions) {
    super({
      focusable: true,
      role: "button",
      label: options.title,
      ...options,
    });
    this.headerHeight = requirePositive(
      "AccordionSection",
      "headerHeight",
      options.headerHeight ?? 28,
    );
    this.bodyHeight = requireNonNegative(
      "AccordionSection",
      "bodyHeight",
      options.bodyHeight ?? 0,
    );
    this.#title = options.title;
    this.#badge = options.badge ?? "";
    this.#expanded = options.expanded ?? true;

    this.#body = new Panel({
      focusable: false,
      minHeight: this.bodyHeight,
      layout: { type: "stack", direction: "column" },
    });
    this.#body.visible = this.#expanded;
    super.add(this.#body);
    this.accessibility = { ...this.accessibility, expanded: this.#expanded };
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Measures the header and the expanded body. */
  override measureIntrinsic(out: Vector2): void {
    out.set(
      this.#body.measuredWidth + this.padding.left + this.padding.right,
      this.headerHeight +
        (this.#expanded ? this.#body.measuredHeight : 0) +
        this.padding.top +
        this.padding.bottom,
    );
  }

  /** Places the body below the header. */
  override arrange(): void {
    if (!this.#expanded) return;
    this.#body.applyLayout(
      this.padding.left,
      this.padding.top + this.headerHeight,
    );
  }

  /** Adds nodes to the section body. */
  override add(...nodes: Node[]): this {
    this.#body.add(...nodes);
    return this;
  }

  /** Removes nodes from the section body. */
  override remove(...nodes: Node[]): this {
    this.#body.remove(...nodes);
    return this;
  }

  /** Section title shown in the disclosure header. */
  get title(): string {
    return this.#title;
  }

  /** Optional summary badge text. */
  get badge(): string {
    return this.#badge;
  }

  /** Whether child controls are expanded and visible. */
  get expanded(): boolean {
    return this.#expanded;
  }

  /** Current height including body content only when expanded. */
  get effectiveHeight(): number {
    return this.#expanded
      ? this.headerHeight + this.bodyHeight
      : this.headerHeight;
  }

  /** Shows the section body using each child's own visibility. */
  expand(): void {
    this.#setExpanded(true);
  }

  /** Hides the section body, including any children added later. */
  collapse(): void {
    this.#setExpanded(false);
  }

  /** Toggles between expanded and collapsed states unless disabled. */
  toggle(): void {
    if (this.disabled || !this.enabled) return;
    this.#setExpanded(!this.#expanded);
  }

  /** Updates the section title and accessibility label. */
  setTitle(title: string): void {
    this.#title = title;
    this.label = title;
    this.notifyContentChange();
  }

  /** Updates the optional header badge text. */
  setBadge(badge: string): void {
    this.#badge = badge;
    this.notifyContentChange();
  }

  #setExpanded(next: boolean): void {
    if (next === this.#expanded) return;
    const previous = this.#expanded ? 1 : 0;
    this.#expanded = next;
    this.#body.visible = next;
    if (!next) {
      const focused = focusedWidget(this);
      for (let node = focused?.parent; node; node = node.parent) {
        if (node === this.#body) {
          focused?.blur();
          break;
        }
      }
    }
    this.markUiDirty(true);
    this.accessibility = { ...this.accessibility, expanded: next };
    this.notifyContentChange();
    if (this.listenerCount("uivaluechange") > 0) {
      this.emit("uivaluechange", {
        widget: this,
        previous,
        current: next ? 1 : 0,
      });
    }
  }

  #handleKey(event: SceneKeyEvent): void {
    // A key of a child control bubbles up to this widget.
    if (event.target !== this || this.disabled || !this.enabled) return;
    if (event.modifiers.ctrl || event.modifiers.meta) return;
    switch (event.key) {
      case "Enter":
      case " ":
        if (!isActivationKey(event)) return;
        event.preventDefault();
        this.toggle();
        return;
      case "ArrowRight":
        event.preventDefault();
        this.expand();
        return;
      case "ArrowLeft":
        event.preventDefault();
        this.collapse();
        return;
      default:
        return;
    }
  }
}
