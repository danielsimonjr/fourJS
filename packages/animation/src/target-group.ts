import {
  Node,
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  warnAuthorityConflict,
} from "@fourjs/scene";
import {
  animationBinding,
  createBinding,
  type PropertyBinding,
} from "./binding.js";
import {
  claimProperty,
  releaseProperty,
  compositeClaim,
  isTransformOwner,
  type PropertyClaim,
} from "./tween.js";
import type { AnimationGroupMask } from "./group-mask.js";
import { detectAdapter, type ValueAdapter } from "./values.js";

type Slot = {
  binding: PropertyBinding;
  claim: PropertyClaim;
  original: unknown;
  node?: Node;
};
type Member = { target: object; slots: Map<Channel, Slot> };
type Channel = {
  path: string;
  adapter: ValueAdapter<unknown>;
  outer?: PropertyClaim;
  binding: PropertyBinding;
};

/** Shares mixer/action evaluations across a mutable set of targets with matching property paths. */
export class AnimationTargetGroup {
  readonly #cached = new Map<object, Member>();
  readonly #channels = new Map<string, Channel>();
  #members: readonly Member[] = [];
  #active: readonly Member[] = [];
  #mask: AnimationGroupMask | null = null;
  /** Creates an animation root with the given initially active targets. */
  constructor(...targets: object[]) {
    this.add(...targets);
  }
  /** Assigning a filter immediately updates which targets receive writes. */
  get mask(): AnimationGroupMask | null {
    return this.#mask;
  }
  set mask(value: AnimationGroupMask | null) {
    if (this.#mask === value) return;
    this.#mask = value;
    this.syncWithMask();
  }

  #retained({ target }: Member): boolean {
    if (!this.#mask || this.#mask.disabled) return true;
    const name = "name" in target ? target.name : undefined;
    return this.#mask.retainsTarget(
      typeof name === "string" ? name : undefined,
    );
  }

  /**
   * Reapply an edited mask or renamed targets. Suppressed members keep their
   * pose and relinquish their claims. Resuming captures a new restoration pose.
   */
  syncWithMask(): void {
    const next = this.#members.filter((member) => this.#retained(member));
    const previous = new Set(this.#active);
    const retained = new Set(next);
    for (const member of previous)
      if (!retained.has(member))
        for (const slot of member.slots.values()) this.#release(slot);
    for (const member of next)
      if (!previous.has(member)) this.#activate(member);
    this.#active = next;
  }

  /** Permanently unbind masked-out members. Manually removed targets stay cached. */
  removeUnmaskedAnimations(): void {
    if (!this.#mask || this.#mask.disabled) return;
    this.syncWithMask();
    const retained = new Set(this.#active);
    for (const member of this.#members)
      if (!retained.has(member)) this.#cached.delete(member.target);
    this.#members = this.#active;
  }

  /** Number of targets receiving the shared pose. */
  get size(): number {
    return this.#active.length;
  }
  /** Number of bound active and temporarily removed targets. */
  get cachedSize(): number {
    return this.#cached.size;
  }
  /** Number of distinct channels requested from this group. */
  get bindingCount(): number {
    return this.#channels.size;
  }

  /** Adds new members or reactivates cached ones, resolving all required channels before changing membership. */
  add(...targets: object[]): this {
    const existing = new Set(this.#members.map((member) => member.target));
    const added: Member[] = [];
    for (const target of targets) {
      if (existing.has(target)) continue;
      if (target instanceof AnimationTargetGroup)
        throw new TypeError(
          "An animation group member must be an individual target.",
        );
      existing.add(target);
      const member = {
        target,
        slots: new Map(this.#cached.get(target)?.slots),
      };
      for (const channel of this.#channels.values())
        if (!member.slots.has(channel))
          member.slots.set(
            channel,
            this.#resolve(member, channel.path, channel.adapter),
          );
      added.push(member);
    }
    const active = added.filter((member) => this.#retained(member));
    for (const member of added) this.#cached.set(member.target, member);
    for (const member of active) this.#activate(member);
    this.#members = [...this.#members, ...added];
    this.#active = [...this.#active, ...active];
    return this;
  }
  /** Stops writes to members while retaining their existing bindings for reactivation. */
  remove(...targets: object[]): this {
    const dropped = new Set(targets);
    this.#members = this.#members.filter(
      (member) => !dropped.has(member.target),
    );
    this.#active = this.#active.filter((member) => {
      if (!dropped.has(member.target)) return true;
      for (const slot of member.slots.values()) this.#release(slot);
      return false;
    });
    return this;
  }
  /** Removes targets and discards their cached bindings, allowing replaced property owners to resolve on re-add. */
  uncache(...targets: object[]): this {
    this.remove(...targets);
    for (const target of targets) this.#cached.delete(target);
    return this;
  }

  /** Discards inactive channel subscriptions and their per-member bindings. Omit paths to clear all inactive channels. */
  uncacheBindings(...paths: string[]): this {
    const channels = paths.length
      ? paths.map((p) => this.#channels.get(p)).filter((c) => c !== undefined)
      : [...this.#channels.values()].filter((c) => !c.outer);
    if (channels.some((c) => c.outer))
      throw new Error("Cannot uncache an active animation group channel.");
    for (const channel of channels) {
      this.#channels.delete(channel.path);
      for (const member of this.#cached.values()) member.slots.delete(channel);
    }
    return this;
  }

  /** Binds a property once for every member, exposing one shared channel to the animation player. */
  [animationBinding](
    path: string,
    requested?: ValueAdapter<unknown>,
    initial?: unknown,
  ): PropertyBinding {
    let channel = this.#channels.get(path);
    if (channel) {
      if (requested && requested !== channel.adapter)
        throw new TypeError(
          "Animation group channel adapter mismatch: " + path,
        );
      return channel.binding;
    }
    const first = this.#active[0] ?? this.#members[0],
      adapter =
        requested ?? (first && createBinding(first.target, path).adapter);
    if (!adapter)
      throw new TypeError("An empty animation group requires a typed channel.");
    const slots = this.#members.map((member) =>
      this.#resolve(member, path, adapter),
    );
    const binding: PropertyBinding = {
      target: this,
      path,
      owner: this,
      key: path,
      adapter,
      get: () => {
        if (this.#channels.get(path) !== channel)
          return this[animationBinding](path, adapter, initial).get();
        const member = this.#active[0];
        return member ? member.slots.get(channel!)!.binding.get() : initial;
      },
      set: (value) => {
        if (this.#channels.get(path) !== channel)
          this[animationBinding](path, adapter, initial).set(value);
        else this.#write(channel!, value, false);
      },
      restore: () => {
        if (this.#channels.get(path) === channel)
          this.#write(channel!, undefined, true);
      },
    };
    channel = { path, adapter, binding };
    this.#channels.set(path, channel);
    this.#members.forEach((m, i) => m.slots.set(channel, slots[i]));
    return binding;
  }
  /** Propagates changes of writer ownership to each active member's concrete property. */
  [compositeClaim](path: string, outer: PropertyClaim | undefined): void {
    const channel = this.#channels.get(path);
    if (!channel) return;
    channel.outer = outer;
    for (const member of this.#active) {
      const slot = member.slots.get(channel)!;
      this.#release(slot);
      if (outer) this.#acquire(slot, channel);
    }
  }
  #resolve(member: Member, path: string, adapter: ValueAdapter<unknown>): Slot {
    const binding = createBinding(member.target, path, adapter);
    if (
      adapter.kind !== "discrete" &&
      detectAdapter(binding.get())?.kind !== adapter.kind
    )
      throw new TypeError(
        "Animation group member has an incompatible property: " + path,
      );
    const node =
      member.target instanceof Node &&
      isTransformOwner(member.target, binding.owner)
        ? member.target
        : undefined;
    return {
      binding,
      claim: { writerKind: "animation group", held: false },
      original: undefined,
      node,
    };
  }
  #activate(member: Member): void {
    for (const [channel, slot] of member.slots)
      if (channel.outer) this.#acquire(slot, channel);
  }
  #acquire(slot: Slot, channel: Channel): void {
    slot.original = channel.adapter.clone(slot.binding.get());
    claimProperty(
      slot.binding.owner,
      slot.binding.key,
      channel.path,
      slot.claim,
    );
  }
  #release(slot: Slot): void {
    if (slot.claim.held)
      releaseProperty(slot.binding.owner, slot.binding.key, slot.claim);
    slot.claim.held = false;
    slot.original = undefined;
  }
  #write(channel: Channel, value: unknown, restore: boolean): void {
    if (restore && !channel.outer) return;
    beginOwnedTransformWrite();
    try {
      for (const member of this.#active) {
        const slot = member.slots.get(channel)!;
        if (channel.outer && !slot.claim.held) continue;
        if (slot.node && slot.node.transformAuthority !== "animation") {
          warnAuthorityConflict(slot.node, "animation");
          continue;
        }
        slot.binding.set(restore ? slot.original : value);
        if (!channel.adapter.mutatesInPlace)
          (slot.binding.owner as { onChanged?: () => void }).onChanged?.();
      }
    } finally {
      endOwnedTransformWrite();
    }
  }
}
