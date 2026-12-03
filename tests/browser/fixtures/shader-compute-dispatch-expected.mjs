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

/**
 * The multi-workgroup rows. A single workgroup cannot tell the four vector
 * builtins apart, because every lane of the only workgroup has the same local
 * and global position — so each row spans several workgroups, at two different
 * grid counts (so a kernel writing a constant cannot pass `numWorkgroups`) and
 * at a non-cube, two-axis workgroup (so a kernel that only ever multiplies the
 * `x` axis cannot pass `localId`).
 */
export const BUILTIN_GRIDS = [
  { shape: [4, 1, 1], grid: [4, 1, 1] },
  { shape: [4, 1, 1], grid: [3, 1, 1] },
  { shape: [2, 2, 1], grid: [2, 2, 1] },
];

/** One builtin's value for one invocation of a {@link BUILTIN_GRIDS} row. */
function builtinAxisValue(builtinName, local, group, grid, workgroup) {
  switch (builtinName) {
    case "localId":
      return local;
    // `globalId.x` is `workgroup_id.x * workgroup_size.x + local_id.x` — the
    // stride is the workgroup's extent, not the grid's.
    case "globalId":
      return group * workgroup + local;
    case "workgroupId":
      return group;
    case "numWorkgroups":
      return grid;
    default:
      throw new Error(`no multi-workgroup oracle for ${builtinName}`);
  }
}

/**
 * The words one {@link BUILTIN_GRIDS} row leaves in storage.
 *
 * WGSL defines each builtin independently: `localId` restarts every workgroup,
 * `globalId` runs on, `workgroupId` repeats per workgroup, and `numWorkgroups`
 * is the grid size everywhere. Every axis of the workgroup and the grid is
 * modelled, and the word goes to the `x`-fastest global linear position the
 * kernel itself computes, so a two-axis workgroup cannot be flattened into one.
 */
export function builtinGridWords(builtinName, shape, grid) {
  const sx = shape[0];
  const sy = shape[1] ?? 1;
  const sz = shape[2] ?? 1;
  const gx = grid[0];
  const gy = grid[1] ?? 1;
  const gz = grid[2] ?? 1;
  const lanes = sx * sy * sz;
  const words = new Array(lanes * gx * gy * gz).fill(0);
  for (let g = 0; g < gx * gy * gz; g += 1) {
    const wgx = g % gx;
    const wgy = Math.floor(g / gx) % gy;
    const wgz = Math.floor(g / (gx * gy));
    for (let lane = 0; lane < lanes; lane += 1) {
      const lx = lane % sx;
      const ly = Math.floor(lane / sx) % sy;
      const lz = Math.floor(lane / (sx * sy));
      words[
        wgx * sx +
          lx +
          (wgy * sy + ly) * (sx * gx) +
          (wgz * sz + lz) * (sx * gx * sy * gy)
      ] = builtinAxisValue(builtinName, lx, wgx, gx, sx);
    }
  }
  return words;
}

/** The number of words a {@link BUILTIN_GRIDS} row writes. */
export function builtinGridLaneCount(shape, grid) {
  return (
    shape[0] *
    (shape[1] ?? 1) *
    (shape[2] ?? 1) *
    (grid[0] * (grid[1] ?? 1) * (grid[2] ?? 1))
  );
}

/** The grid extents in lanes, which the kernel multiplies its `globalId` by. */
export function builtinGridExtents(shape, grid) {
  return [
    shape[0] * grid[0],
    shape[0] * grid[0] * (shape[1] ?? 1) * (grid[1] ?? 1),
  ];
}

/**
 * The counts whose workgroup product does not divide them, with the word
 * formula `lane * scale + offset`.
 */
export const NON_DIVIDING_COUNTS = [
  { count: 9, workgroupX: 8, scale: 1, offset: 100 },
  { count: 10, workgroupX: 4, scale: 1, offset: 100 },
];

/** The number of lanes the ceil rule dispatches for one non-dividing count. */
export function overDispatchedLanes(count, workgroupX) {
  return Math.ceil(count / workgroupX) * workgroupX;
}

/**
 * The words a count-bounded row leaves in storage, over a buffer sized to the
 * whole over-dispatched grid.
 *
 * r187's `ComputeNode` inserts `if ( instanceIndex >= countNode ) return;` at
 * the head of a numeric-count kernel (`node_modules/three/src/nodes/gpgpu/
 * ComputeNode.js`, the `allowEarlyReturns` branch), so a lane at or past
 * `count` never writes and storage keeps the allocation's zero. Deriving only
 * the dispatch grid is not the same contract: it runs, and writes, every lane
 * the grid covers.
 */
export function countBoundedWords(count, workgroupX, scale, offset) {
  const words = [];
  const lanes = overDispatchedLanes(count, workgroupX);
  for (let lane = 0; lane < lanes; lane += 1)
    words.push(lane < count ? lane * scale + offset : 0);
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
