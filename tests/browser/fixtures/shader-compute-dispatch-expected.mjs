/**
 * CPU oracle for the three compute-dispatch comparisons of §1397b.
 *
 * This file imports neither fourJS nor three: every word below is derived
 * from WGSL's documented builtin semantics and the kernel's own source, so a
 * renderer that quietly stopped dispatching cannot agree with it.
 *
 * Every row is an unsigned-integer storage readback — builtins are `uvec3`
 * components and subgroup sums are integers, which would clip through a
 * normalized colour target — and every buffer starts at zeros, so a dispatch
 * that did nothing cannot match.
 */

/** The workgroup shapes the `ComputeBuiltinNode` rows run, with their counts. */
export const BUILTIN_SHAPES = [
  { shape: [2, 2, 2], count: 8 },
  { shape: [2, 2, 1], count: 4 },
];

/**
 * The `localId` components lane `lane` of a workgroup shaped `shape` reads.
 * WGSL's `local_invocation_id` is the position *within the workgroup*, not the
 * linearized invocation index — shape (2,2,2) gives lane 5 the components
 * (1, 0, 1), not the scalar series.
 */
export function localIdComponents(shape, lane) {
  const [sx, sy = 1, sz = 1] = shape;
  const within = lane % (sx * sy * sz);
  return [
    within % sx,
    Math.floor(within / sx) % sy,
    Math.floor(within / (sx * sy)),
  ];
}

/**
 * The words one `ComputeBuiltinNode` row leaves in storage: lane `i` writes its
 * three `localId` components in sequence, so the buffer is `count` triples.
 */
export function builtinLocalIdWords(shape, count) {
  const words = [];
  for (let lane = 0; lane < count; lane += 1)
    words.push(...localIdComponents(shape, lane));
  return words;
}

/** The counts the `ComputeNode` rows dispatch, with each row's word formula. */
export const COMPUTE_NODE_COUNTS = [
  { count: 8, scale: 1, offset: 0 },
  { count: 16, scale: 2, offset: 1 },
];

/**
 * The words one `ComputeNode` row leaves in storage: the dispatch grid is
 * ceil(count / workgroupX) workgroups of `workgroupX` lanes, and lane `i`
 * writes `localId.x * scale + offset` — so a dispatch that ran the wrong
 * number of workgroups leaves unwritten (zero) words where the oracle has a
 * nonzero one.
 */
export function computeNodeLocalIdWords(count, workgroupX, scale, offset) {
  const words = [];
  for (let lane = 0; lane < count; lane += 1)
    words.push((lane % workgroupX) * scale + offset);
  return words;
}

/** The lane pairs the `SubgroupFunctionNode` rows reduce. */
export const SUBGROUP_VALUES = [
  [3, 4],
  [5, 9],
];

/** The word `subgroupAdd` broadcasts to every lane of the two-lane workgroup. */
export function subgroupSum(a, b) {
  return a + b;
}
