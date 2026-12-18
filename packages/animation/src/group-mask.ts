/** Whether listed names select or suppress animation targets. */
export enum AnimationGroupMaskMode {
  Include = 0,
  Exclude = 1,
}

/**
 * Reusable exact-name filter for AnimationTargetGroup. After editing a shared
 * mask, call syncWithMask on each group that should see the change.
 */
export class AnimationGroupMask {
  readonly #names: Set<string>;
  /** Bypass filtering in the group without changing membership queries. */
  disabled = false;

  constructor(
    names: readonly string[] = [],
    public mode: AnimationGroupMaskMode = AnimationGroupMaskMode.Include,
  ) {
    this.#names = new Set(names);
  }

  /** Adds one name or several, ignoring duplicates. */
  addTargetName(name: string | readonly string[]): void {
    if (typeof name === "string") this.#names.add(name);
    else for (const item of name) this.#names.add(item);
  }

  /** Removes listed names, ignoring absent entries. */
  removeTargetName(name: string | readonly string[]): void {
    if (typeof name === "string") this.#names.delete(name);
    else for (const item of name) this.#names.delete(item);
  }

  /** Checks literal membership regardless of mode. */
  hasTarget(name: string): boolean {
    return this.#names.has(name);
  }

  /** Applies the mode. An unnamed target matches no list entry. */
  retainsTarget(name: string | undefined): boolean {
    const listed = name !== undefined && this.hasTarget(name);
    return this.mode === AnimationGroupMaskMode.Include ? listed : !listed;
  }
}
