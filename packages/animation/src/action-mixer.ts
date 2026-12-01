import { findClipByName } from "./clip-tools.js";
import { mixPropertySamples } from "./property-sample-mixer.js";
import {
  Node,
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  warnAuthorityConflict,
} from "@fourjs/scene";
import { AnimationAction, type AnimationActionEvent } from "./action.js";
import { bindClipTrack, type PropertyBinding } from "./binding.js";
import type { AnimationClip } from "./clip.js";
import type { AnimationTrackLike } from "./track.js";
import {
  claimProperty,
  releaseProperty,
  isTransformOwner,
  type PropertyClaim,
} from "./tween.js";
import type { ValueAdapter } from "./values.js";

type Channel = {
  binding: PropertyBinding;
  adapter: ValueAdapter<unknown>;
  baseline: unknown;
  sum: unknown;
  weight: number;
  selectedAdditive: unknown;
  users: number;
  claim: PropertyClaim;
  authority: Node | undefined;
};
type Entry = { channel: Channel; track: AnimationTrackLike; sample: unknown };
/** Inherit the available blend modes from the clip being played.
 * @inline
 */
type BlendMode = AnimationClip["blendMode"];
type MixerAction = AnimationAction<AnimationActionMixer>;
type ActionModes = Map<BlendMode, MixerAction[]>;

/** Blends independently scheduled clip actions on one target, using mixer time in seconds. */
export class AnimationActionMixer {
  #time = 0;
  timeScale = 1;
  readonly #cache = new Map<object, Map<AnimationClip, ActionModes>>();
  readonly #active = new Map<AnimationAction, Entry[]>();
  readonly #channels = new Set<Channel>();
  readonly #paths = new WeakMap<object, Map<string, Channel>>();
  readonly #events: AnimationActionEvent[] = [];
  readonly #host: {
    now(): number;
    activate: (a: MixerAction) => void;
    deactivate: (a: MixerAction) => void;
    active: (a: AnimationAction) => boolean;
  };
  readonly #queue = (event: AnimationActionEvent) => {
    this.#events.push(event);
  };
  /** Creates a target mixer and optionally observes loop and completion events after pose evaluation. */
  constructor(
    readonly target: object,
    readonly onEvent?: (event: AnimationActionEvent) => void,
    readonly authority: Node | undefined = target instanceof Node
      ? target
      : undefined,
    readonly clipsForRoot?: (
      root: object,
    ) => readonly AnimationClip[] | undefined,
  ) {
    this.#host = {
      now: () => this.time,
      activate: (a) => this.#activate(a),
      deactivate: (a) => this.#deactivate(a),
      active: (a) => this.#active.has(a),
    };
  }
  /** Absolute mixer time in seconds. */
  get time(): number {
    return this.#time;
  }
  /** Idle mixers can activate more actions without being removed from an AnimationSystem. */
  get state(): "idle" | "running" {
    return this.#active.size ? "running" : "idle";
  }
  /** A reusable action mixer stays available when its current actions finish. */
  get finished(): boolean {
    return false;
  }
  /** Retrieves the cached action for a clip and blend mode, creating it on first use. */
  action(
    clip: AnimationClip,
    mode?: BlendMode,
    root?: object,
  ): AnimationAction<AnimationActionMixer>;
  action(
    clip: string,
    mode?: BlendMode,
    root?: object,
  ): AnimationAction<AnimationActionMixer> | undefined;
  action(
    selection: AnimationClip | string,
    mode?: BlendMode,
    root: object = this.target,
  ): AnimationAction<AnimationActionMixer> | undefined {
    const clip = this.#resolve(selection, root);
    if (!clip) return undefined;
    mode ??= clip.blendMode;
    const actions = this.#actionsFor(root, clip, mode);
    const existing = actions.at(-1);
    if (existing) return existing;
    const action = new AnimationAction(clip, mode, this, root, this.#host);
    actions.push(action);
    return action;
  }
  #actionsFor(
    root: object,
    clip: AnimationClip,
    mode: BlendMode,
  ): MixerAction[] {
    let clips = this.#cache.get(root);
    if (!clips)
      this.#cache.set(root, (clips = new Map<AnimationClip, ActionModes>()));
    let modes = clips.get(clip);
    if (!modes) clips.set(clip, (modes = new Map()));
    let actions = modes.get(mode);
    if (!actions) modes.set(mode, (actions = []));
    return actions;
  }
  /** Looks up an action without allocating or creating a binding. */
  existingAction(
    selection: AnimationClip | string,
    mode?: BlendMode,
    root: object = this.target,
  ): AnimationAction<AnimationActionMixer> | undefined {
    const clip = this.#resolve(selection, root);
    return (
      clip &&
      this.#cache
        .get(root)
        ?.get(clip)
        ?.get(mode ?? clip.blendMode)
        ?.at(-1)
    );
  }
  #resolve(
    selection: AnimationClip | string,
    root: object,
  ): AnimationClip | undefined {
    if (typeof selection !== "string") return selection;
    const names =
      this.clipsForRoot?.(root) ?? (root as { animations?: AnimationClip[] });
    const named = findClipByName(names, selection);
    if (named) return named;
    for (const clips of this.#cache.values())
      for (const clip of clips.keys())
        if ("uuid" in clip && clip.uuid === selection) return clip;
    return undefined;
  }
  /** Stops and evicts all action handles for a clip. */
  uncache(clip: AnimationClip): this {
    for (const [root, clips] of this.#cache) {
      const modes = clips.get(clip);
      if (!modes) continue;
      for (const actions of modes.values())
        for (const action of actions) action.stop();
      clips.delete(clip);
      if (!clips.size) this.#cache.delete(root);
    }
    return this;
  }
  /** Releases all actions bound to this root, restoring its original pose. */
  uncacheRoot(root: object = this.target): this {
    const clips = this.#cache.get(root);
    if (clips) {
      for (const modes of clips.values())
        for (const actions of modes.values())
          for (const action of actions) action.stop();
      this.#cache.delete(root);
    }
    return this;
  }
  /** Releases a single cached clip, blend mode and root combination. */
  uncacheAction(
    clip: AnimationClip,
    mode: BlendMode = clip.blendMode,
    root: object = this.target,
  ): this {
    const clips = this.#cache.get(root);
    const modes = clips?.get(clip);
    const actions = modes?.get(mode);
    if (actions && modes && clips) {
      for (const action of actions) action.stop();
      modes.delete(mode);
      if (!modes.size) clips.delete(clip);
      if (!clips.size) this.#cache.delete(root);
    }
    return this;
  }
  /** Stops every playing action and restores the original value of every channel still owned. */
  stopAll(): this {
    for (const action of this.#active.keys()) action.stop();
    return this;
  }
  /** Rewinds every cached action, then advances active actions from the mixer origin. */
  setTime(seconds: number): this {
    if (!Number.isFinite(seconds))
      throw new RangeError("Animation mixer time must be finite.");
    this.#time = 0;
    for (const clips of this.#cache.values())
      for (const modes of clips.values())
        for (const actions of modes.values())
          for (const action of actions) action.rewindClock();
    return this.advance(seconds);
  }
  /** Advances the global clock, samples actions and writes one blended pose. */
  advance(seconds: number): this {
    const delta = seconds * this.timeScale;
    if (!Number.isFinite(delta) || !Number.isFinite(this.#time + delta))
      throw new RangeError("Animation mixer time must be finite.");
    this.#time += delta;
    for (const channel of this.#channels.values()) {
      channel.weight = 0;
      channel.selectedAdditive = channel.baseline;
      channel.sum = channel.adapter.copy(channel.baseline, channel.sum);
    }
    for (const [action, entries] of this.#active) {
      action.update(this.#time, delta, this.onEvent ? this.#queue : undefined);
      const weight = action.effectiveWeight;
      if (!(weight > 0) || action.blendMode !== "normal") continue;
      for (const entry of entries) {
        const channel = entry.channel,
          value = entry.track.sample(action.sampleTime, entry.sample);
        channel.weight += weight;
        channel.sum =
          channel.weight === weight
            ? channel.adapter.copy(value, channel.sum)
            : mixPropertySamples(
                channel.adapter,
                channel.sum,
                value,
                weight / channel.weight,
              );
      }
    }
    for (const channel of this.#channels.values())
      if (channel.weight > 0 && channel.weight < 1)
        channel.sum = mixPropertySamples(
          channel.adapter,
          channel.sum,
          channel.baseline,
          1 - channel.weight,
        );
    for (const [action, entries] of this.#active) {
      const weight = action.effectiveWeight;
      if (!(weight > 0) || action.blendMode !== "additive") continue;
      for (const entry of entries) {
        const channel = entry.channel;
        const value = entry.track.sample(action.sampleTime, entry.sample);
        if (
          channel.adapter.kind === "boolean" ||
          channel.adapter.kind === "discrete"
        ) {
          channel.selectedAdditive = mixPropertySamples(
            channel.adapter,
            channel.selectedAdditive,
            value,
            weight,
          );
          channel.sum = channel.selectedAdditive;
        } else
          channel.sum = channel.adapter.add(
            channel.sum,
            value,
            weight,
            channel.sum,
          );
      }
    }
    beginOwnedTransformWrite();
    try {
      for (const channel of this.#channels.values())
        this.#write(channel, channel.sum);
    } finally {
      endOwnedTransformWrite();
    }
    if (this.#events.length) {
      const events = this.#events.splice(0);
      for (const event of events) this.onEvent?.(event);
    }
    return this;
  }
  #activate(action: MixerAction): void {
    if (this.#active.has(action)) return;
    // Bind every path before acquiring claims, so an invalid clip leaves other writers intact.
    const entries: Entry[] = [];
    const root = action.root;
    const authority =
      root === this.target
        ? this.authority
        : root instanceof Node
          ? root
          : undefined;
    const paths = this.#paths.get(root) ?? new Map<string, Channel>();
    const unique = new Map(
      action.clip.tracks.map((track) => [track.path, track]),
    );
    for (const [path, track] of unique) {
      let channel = paths.get(path);
      if (channel && channel.adapter.kind !== track.adapter.kind)
        throw new TypeError(
          "Animation actions cannot blend different value kinds at " + path,
        );
      if (!channel) {
        const binding = bindClipTrack(root, action.clip, track),
          adapter = track.adapter;
        const baseline = adapter.clone(binding.get());
        channel = {
          binding,
          adapter,
          baseline,
          sum: adapter.clone(baseline),
          weight: 0,
          selectedAdditive: baseline,
          users: 0,
          claim: { held: false, writerKind: "animation actions" },
          authority:
            authority && isTransformOwner(authority, binding.owner)
              ? authority
              : undefined,
        };
      }
      entries.push({
        track,
        channel,
        sample: track.adapter.clone(track.values[0]),
      });
    }
    this.#paths.set(root, paths);
    for (const { channel, track } of entries) {
      if (!channel.users) {
        this.#channels.add(channel);
        paths.set(track.path, channel);
        claimProperty(
          channel.binding.owner,
          channel.binding.key,
          track.path,
          channel.claim,
        );
      }
      channel.users++;
    }
    // A retained handle may be played after the clip, root or action was evicted.
    const actions = this.#actionsFor(root, action.clip, action.blendMode);
    if (!actions.includes(action)) actions.push(action);
    this.#active.set(action, entries);
  }
  #deactivate(action: AnimationAction): void {
    const entries = this.#active.get(action);
    if (!entries) return;
    this.#active.delete(action);
    beginOwnedTransformWrite();
    try {
      for (const { channel, track } of entries) {
        if (--channel.users === 0) {
          try {
            if (channel.claim.held && channel.binding.restore)
              channel.binding.restore();
            else this.#write(channel, channel.baseline);
          } finally {
            releaseProperty(
              channel.binding.owner,
              channel.binding.key,
              channel.claim,
            );
            this.#channels.delete(channel);
            this.#paths.get(action.root)?.delete(track.path);
          }
        }
      }
    } finally {
      endOwnedTransformWrite();
    }
  }
  #write(channel: Channel, value: unknown): void {
    if (!channel.claim.held) return;
    if (
      channel.authority &&
      channel.authority.transformAuthority !== "animation"
    ) {
      warnAuthorityConflict(channel.authority, "animation");
      return;
    }
    channel.binding.set(value);
    if (!channel.adapter.mutatesInPlace)
      (channel.binding.owner as { onChanged?: () => void }).onChanged?.();
  }
}
