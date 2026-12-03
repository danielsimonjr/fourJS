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

/** The multi-workgroup rows: one shape dispatched as a grid of workgroups. */
export interface BuiltinGrid {
  readonly shape: readonly number[];
  readonly grid: readonly number[];
}

/** The multi-workgroup rows the builtin comparison runs. */
export const BUILTIN_GRIDS: readonly BuiltinGrid[];
/** The lanes one multi-workgroup row covers. */
export function builtinGridLaneCount(
  shape: readonly number[],
  grid: readonly number[],
): number;
/** The words one multi-workgroup row leaves in storage. */
export function builtinGridWords(
  builtinName: string,
  shape: readonly number[],
  grid: readonly number[],
): number[];
/**
 * The x-strides a kernel multiplies `globalId` by to flatten the grid: the
 * whole-grid `x` extent and the `x`·`y` extent.
 */
export function builtinGridExtents(
  shape: readonly number[],
  grid: readonly number[],
): number[];

/** One count whose workgroup product does not divide it. */
export interface NonDividingCount {
  readonly count: number;
  readonly workgroupX: number;
  readonly scale: number;
  readonly offset: number;
}

/** The counts whose workgroup product does not divide them. */
export const NON_DIVIDING_COUNTS: readonly NonDividingCount[];
/** The lanes the ceil rule dispatches for one non-dividing count. */
export function overDispatchedLanes(count: number, workgroupX: number): number;
/** The words a count-bounded row leaves over the whole over-dispatched grid. */
export function countBoundedWords(
  count: number,
  workgroupX: number,
  scale: number,
  offset: number,
): number[];
