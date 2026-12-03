/** The independent CPU oracle `shader-compute-dispatch-check.ts` compares against. */

/** One workgroup shape the `ComputeBuiltinNode` rows run, with its lane count. */
export interface BuiltinShape {
  readonly shape: readonly number[];
  readonly count: number;
}

/** The workgroup shapes the `ComputeBuiltinNode` rows run. */
export const BUILTIN_SHAPES: readonly BuiltinShape[];
/** The `localId` components lane `lane` of a workgroup shaped `shape` reads. */
export function localIdComponents(
  shape: readonly number[],
  lane: number,
): number[];
/** The words one `ComputeBuiltinNode` row leaves in storage. */
export function builtinLocalIdWords(
  shape: readonly number[],
  count: number,
): number[];

/** One count the `ComputeNode` rows dispatch, with its word formula. */
export interface ComputeNodeCount {
  readonly count: number;
  readonly scale: number;
  readonly offset: number;
}

/** The counts the `ComputeNode` rows dispatch. */
export const COMPUTE_NODE_COUNTS: readonly ComputeNodeCount[];
/** The words one `ComputeNode` row leaves in storage. */
export function computeNodeLocalIdWords(
  count: number,
  workgroupX: number,
  scale: number,
  offset: number,
): number[];

/** The lane pairs the `SubgroupFunctionNode` rows reduce. */
export const SUBGROUP_VALUES: readonly (readonly [number, number])[];
/** The word `subgroupAdd` broadcasts to every lane of the two-lane workgroup. */
export function subgroupSum(a: number, b: number): number;
