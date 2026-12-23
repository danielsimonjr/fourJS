/** Node selector, optional subobject and indexed property encoded by a Three.js animation channel name. */
export interface ThreeTrackPath {
  nodeName?: string;
  objectName?: string;
  objectIndex?: string;
  propertyName: string;
  propertyIndex?: string;
}

const trackPattern =
  /^(?:[^[\].:/]+[/:])*([^[\]:/]+)?(?:\.([^[\].:/]+)(?:\[(.+)\])?)?\.([^[\].:/]+)(?:\[(.+)\])?$/;

/**
 * Longest channel name {@link parseThreeTrackPath} reads. The name comes from
 * an animation file, and the grammar takes time quadratic in its length when a
 * name repeats bracketed indices and then fails to match.
 */
export const MAXIMUM_THREE_TRACK_PATH_LENGTH = 1024;

/** Splits a Three.js channel selector. Dotted node names and Unicode names are preserved. */
export function parseThreeTrackPath(name: string): ThreeTrackPath {
  if (name.length > MAXIMUM_THREE_TRACK_PATH_LENGTH)
    throw new TypeError(
      `Three animation track path is ${String(name.length)} characters long; the limit is ${String(MAXIMUM_THREE_TRACK_PATH_LENGTH)}.`,
    );
  const match = trackPattern.exec(name);
  if (!match)
    throw new TypeError("Invalid Three animation track path: " + name);
  let [, nodeName, objectName] = match;
  const [, , , objectIndex, propertyName, propertyIndex] = match;
  const dot = nodeName?.lastIndexOf(".");
  if (dot !== undefined && dot !== -1) {
    const suffix = nodeName.slice(dot + 1);
    if (["material", "materials", "bones", "map"].includes(suffix)) {
      objectName = suffix;
      nodeName = nodeName.slice(0, dot);
    }
  }
  return { nodeName, objectName, objectIndex, propertyName, propertyIndex };
}

/** Converts a display name to a node selector that is safe in the Three.js track grammar. */
export function sanitizeAnimationNodeName(name: string): string {
  return name.replace(/\s/g, "_").replace(/[[\].:/]/g, "");
}
