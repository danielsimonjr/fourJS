/**
 * The deepest node hierarchy a loader builds from a file (§96).
 *
 * Scene traversal and world-transform resolution recurse once per level, and
 * attaching a node costs a walk to its root, so an unbounded chain in a small
 * file would cost quadratic time to assemble and overflow the stack when the
 * scene is first traversed. Authored hierarchies are a few dozen levels deep.
 */
export const MAXIMUM_HIERARCHY_DEPTH = 1024;
