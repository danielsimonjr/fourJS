/**
 * Weak liveness tracking for cache entries that many short-lived objects share.
 *
 * A backend's structural shader cache maps emitted source to one compiled
 * program, and a `WeakMap` points each shader graph at its program. The source
 * map holds the program strongly, so without a way to ask "does any graph
 * still use this?" it can only grow. {@link WeakOwners} answers that question
 * without keeping the graphs alive, and {@link CacheSweepSchedule} decides
 * when asking is worth a pass over the cache.
 *
 * Nothing here runs from a finalizer: liveness is read only when a cache asks,
 * so a release happens at a point the cache chose (a compile), never in the
 * middle of a frame.
 */

/** Smallest owner count at which dead references are compacted. */
const MINIMUM_COMPACT_AT = 8;

/** The objects that currently point at one cache entry, held weakly. */
export class WeakOwners {
  #references: WeakRef<object>[] = [];

  #compactAt = MINIMUM_COMPACT_AT;

  /**
   * Whether the runtime can observe collection. Without `WeakRef` every entry
   * reports itself live, which keeps the cache's unbounded behaviour.
   */
  static readonly supported = typeof WeakRef !== "undefined";

  /** Records `owner` as pointing at the entry. */
  add(owner: object): void {
    if (!WeakOwners.supported) {
      return;
    }
    const references = this.#references;
    references.push(new WeakRef(owner));
    if (references.length >= this.#compactAt) {
      // Amortized: many graphs emitting the same source must not turn this
      // list into the leak it exists to prevent.
      this.#references = references.filter(
        (reference) => reference.deref() !== undefined,
      );
      this.#compactAt = Math.max(
        MINIMUM_COMPACT_AT,
        this.#references.length * 2,
      );
    }
  }

  /** Whether any recorded owner has not been collected. */
  get live(): boolean {
    if (!WeakOwners.supported) {
      return true;
    }
    for (const reference of this.#references) {
      if (reference.deref() !== undefined) {
        return true;
      }
    }
    return false;
  }
}

/**
 * When a cache should look for entries with no live owner.
 *
 * A sweep costs one pass over the cache, so it runs only once the cache has
 * grown `slack` entries past what the previous sweep left behind. The cache
 * therefore holds at most the entries live owners need plus `slack`.
 */
export class CacheSweepSchedule {
  readonly #slack: number;

  #sweepAbove: number;

  /**
   * Starts a schedule whose first sweep is due once the cache holds more than `slack` entries.
   *
   * @param slack ownerless entries tolerated before a sweep; at least `1`
   */
  constructor(slack: number) {
    this.#slack = Math.max(1, Math.floor(slack));
    this.#sweepAbove = this.#slack;
  }

  /** Whether a cache of `size` entries is due a sweep. */
  due(size: number): boolean {
    return size > this.#sweepAbove;
  }

  /** Records that a sweep left `size` entries. */
  swept(size: number): void {
    this.#sweepAbove = size + this.#slack;
  }
}
