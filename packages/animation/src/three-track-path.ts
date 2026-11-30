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

/** Splits a Three.js channel selector. Dotted node names and Unicode names are preserved. */
export function parseThreeTrackPath(name: string): ThreeTrackPath {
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
