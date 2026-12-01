import type { BufferAttribute } from "./buffer-attribute.js";
import { MAX_MORPH_TARGETS, type BufferGeometry } from "./buffer-geometry.js";

/** Attach RGB or RGBA color poses in vertex order. Relative poses hold channel deltas. */
export function setMorphColorTargets(
  geometry: BufferGeometry,
  targets: readonly BufferAttribute[],
  relative = false,
): void {
  if (geometry.disposed || targets.length > MAX_MORPH_TARGETS)
    throw new RangeError(
      "Expected a live geometry and up to four color poses.",
    );
  const width = targets[0]?.itemSize;
  for (const target of targets)
    if (
      (width !== 3 && width !== 4) ||
      target.itemSize !== width ||
      target.rate !== "vertex" ||
      target.count !== geometry.vertexCount
    )
      throw new RangeError(
        "Color poses must use the same RGB or RGBA vertex layout as the geometry.",
      );

  for (const name of geometry.morphColors?.names ?? [])
    geometry.deleteAttribute(name);
  const names: string[] = [];
  let index = 0;
  for (const target of targets) {
    let name: string;
    do name = "fourMorphColor" + index++;
    while (geometry.getAttribute(name));
    geometry.setAttribute(name, target);
    names.push(name);
  }
  geometry.morphColors = names.length ? { names, relative } : undefined;
}
