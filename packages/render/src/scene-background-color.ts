import type { Node } from "@fourjs/scene";

type BackgroundColor = readonly [number, number, number, number];
let colors: WeakMap<Node, BackgroundColor> | undefined;

/** Assigns an opaque linear RGB background to a render root. Null restores viewport clears. */
export function setSceneBackgroundColor(
  root: Node,
  color: readonly [number, number, number] | null,
): void {
  if (color === null) {
    colors?.delete(root);
    return;
  }
  if (!color.every((channel) => Number.isFinite(channel) && channel >= 0))
    throw new RangeError(
      "Background color must contain finite nonnegative channels.",
    );
  (colors ??= new WeakMap()).set(
    root,
    Object.freeze([color[0], color[1], color[2], 1]),
  );
}

/** Returns the opaque linear RGBA clear assigned to this root. */
export function getSceneBackgroundColor(
  root: Node,
): BackgroundColor | undefined {
  return colors?.get(root);
}
