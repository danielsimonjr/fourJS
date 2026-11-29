import { bindClipTrack, type PropertyBinding } from "./binding.js";
import type { AnimationClip } from "./clip.js";

/** Shares one clip evaluation across objects with matching property paths.
 * Supply a clip-local time from a timeline or simulation clock. Writes preserve
 * mutable property identities, including scene transform vectors and quaternions.
 */
export class AnimationClipGroup {
  readonly #scratch: unknown[];
  #members: readonly {
    target: object;
    bindings: readonly PropertyBinding[];
  }[] = [];
  #sampling = false;
  constructor(
    readonly clip: AnimationClip,
    ...targets: object[]
  ) {
    this.#scratch = clip.tracks.map((track) =>
      track.adapter.clone(track.values[0]),
    );
    this.add(...targets);
  }
  /** Number of distinct active targets. */
  get size(): number {
    return this.#members.length;
  }

  /** Binds new targets atomically. Adding an existing target is idempotent. */
  add(...targets: object[]): this {
    const known = new Set(this.#members.map((member) => member.target));
    const members = [...this.#members];
    for (const target of targets) {
      if (known.has(target)) continue;
      members.push({
        target,
        bindings: this.clip.tracks.map((track) =>
          bindClipTrack(target, this.clip, track),
        ),
      });
      known.add(target);
    }
    this.#members = members;
    return this;
  }

  /** Releases the specified targets and their bindings. Targets retain their last pose. */
  remove(...targets: object[]): this {
    const removed = new Set(targets);
    this.#members = this.#members.filter(
      (member) => !removed.has(member.target),
    );
    return this;
  }

  /** Samples each track once, writing the shared pose to every active member.
   * Membership changes during a write take effect on the next sample.
   */
  sample(timeSeconds: number): void {
    const members = this.#members;
    if (!members.length) return;
    if (this.#sampling)
      throw new Error("Cannot reenter animation group sampling.");
    this.#sampling = true;
    try {
      for (let i = 0; i < this.clip.tracks.length; i++) {
        const value = this.clip.tracks[i].sample(timeSeconds, this.#scratch[i]);
        for (const member of members) member.bindings[i].set(value);
      }
    } finally {
      this.#sampling = false;
    }
  }
}
