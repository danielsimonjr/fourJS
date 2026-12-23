import { FourError } from "@fourjs/core";
import { MAXIMUM_SCENE_DEPTH } from "@fourjs/scene";

/**
 * Levels of {@link MAXIMUM_SCENE_DEPTH} a loader leaves free: the instance's
 * own root, the mesh, light or camera a file node carries as a child, and a
 * few levels of the application's scene above the instance.
 */
const RESERVED_LEVELS = 8;

/**
 * The deepest node nesting a loader accepts from a file (§96); a root record
 * is level 1.
 *
 * The scene graph refuses a tree taller than {@link MAXIMUM_SCENE_DEPTH} at
 * attach time. A loader measures the file's nesting against this smaller
 * figure before it builds a node, so a hostile file is refused as a whole
 * with the loader's own error instead of part-way through assembly.
 */
export const MAXIMUM_HIERARCHY_DEPTH = MAXIMUM_SCENE_DEPTH - RESERVED_LEVELS;

/**
 * Refuses a nesting level past {@link MAXIMUM_HIERARCHY_DEPTH}.
 *
 * @param depth - Level of the record about to be built; a root is level 1.
 * @param subject - What is nested, for the refusal message, such as `"BVH joint"`.
 * @param url - URL of the document, for a loader that reports refusals as asset errors.
 * @throws FourError `ASSET_LOAD_FAILED` when `url` is given and `depth` exceeds the limit.
 * @throws RangeError when `url` is omitted and `depth` exceeds the limit.
 */
export function requireHierarchyDepth(
  depth: number,
  subject: string,
  url?: string,
): void {
  if (depth <= MAXIMUM_HIERARCHY_DEPTH) return;
  const limit = String(MAXIMUM_HIERARCHY_DEPTH);
  if (url === undefined)
    throw new RangeError(
      `${subject} hierarchy is deeper than ${limit} levels.`,
    );
  throw new FourError(
    "ASSET_LOAD_FAILED",
    `Cannot instantiate "${url}": the ${subject} hierarchy is deeper than ${limit} levels (§96).`,
    {
      context: {
        url,
        limitName: "MAXIMUM_HIERARCHY_DEPTH",
        limit: MAXIMUM_HIERARCHY_DEPTH,
      },
    },
  );
}
