/**
 * The deepest node hierarchy a model assembler builds from a file (§96).
 *
 * Attaching a node walks to its root, and scene traversal and world-transform
 * resolution recurse once per level, so an unbounded chain in a small file
 * costs quadratic time to assemble and overflows the stack when the scene is
 * first traversed. Authored hierarchies are a few dozen levels deep.
 */
export const MAXIMUM_ASSEMBLY_DEPTH = 1024;

/**
 * Refuses a hierarchy level past {@link MAXIMUM_ASSEMBLY_DEPTH}.
 *
 * @param depth - Level of the node about to be built; a root is level 1.
 * @param format - Format name for the refusal message.
 * @throws RangeError when `depth` exceeds the limit.
 */
export function requireAssemblyDepth(depth: number, format: string): void {
  if (depth > MAXIMUM_ASSEMBLY_DEPTH)
    throw new RangeError(
      format +
        " hierarchy is deeper than " +
        MAXIMUM_ASSEMBLY_DEPTH +
        " levels.",
    );
}
