/**
 * The WGSL spellings of r187's three compute-dispatch node classes —
 * `ComputeBuiltinNode`, `ComputeNode` and `SubgroupFunctionNode` — as the
 * application-facing half of §82's compute tier (parity packet #1397b).
 *
 * Like {@link ShaderAtomicFunctionNode} and its siblings in
 * `shader-compute-class.ts`, these are host classes over *trusted WGSL text*
 * rather than graph nodes: `@fourjs/materials`' node graph is a bounded
 * expression DAG for drawing, so a compute kernel is authored as WGSL and
 * dispatched through `WebgpuRenderer.compute`. Each class here reproduces one
 * r187 class's constructor contract verbatim and emits the WGSL a kernel
 * splices in, refusing the inputs the language refuses (`RangeError`, never a
 * silently wrong snippet):
 *
 * - {@link ShaderComputeBuiltinNode} — one compute-stage builtin. r187's five
 *   exported builtins (`numWorkgroups`, `workgroupId`, `globalId`, `localId`
 *   as `uvec3`, `subgroupSize` as `uint`) all construct this one class; the
 *   three scalar index builtins come from its WGSL builder. The
 *   WGSL attribute names, parameter spellings and component accesses are the
 *   r187 WGSL builder's own (`@builtin(local_invocation_id) localId:
 *   vec3<u32>`), so a kernel built from the emitted text compiles and reads
 *   the real per-invocation value.
 * - {@link ShaderComputeNode} — the dispatch record. r187's constructor stores
 *   `workgroupSize` **verbatim** (no fill-up to three elements — that padding
 *   belongs to `computeKernel`), and `count`/`dispatchSize` are set afterwards
 *   by `compute()`. {@link ShaderComputeNode.workgroups} derives the dispatch
 *   grid the r187 WebGPU backend derives from a numeric count
 *   (`ceil(count / product(workgroupSize))`, clamped at the device's
 *   `maxComputeWorkgroupsPerDimension`).
 *   {@link ShaderComputeNode.workgroupSizeDirective} emits the
 *   `@compute @workgroup_size(...)` header, and
 *   {@link ShaderComputeNode.flowStatements} always linearizes
 *   `instanceIndex` the way r187's `_getWGSLComputeCode` does, then prepends
 *   the numeric-count guard (`if (instanceIndex >= count) return;` in
 *   `ComputeNode.js`) so padding lanes from the ceil rule do not write.
 * - {@link ShaderSubgroupFunctionNode} — one subgroup (wave) intrinsic call.
 *   The 25 method constants are r187's `SUBGROUP_*`/`QUAD_*` names verbatim,
 *   the argument order is r187's `(method, aNode, bNode)`, and the WGSL
 *   `enable subgroups;` directive the call requires ships with the node.
 */

import {
  COMPUTE_ENTRY_POINT,
  type ComputeDispatcher,
  type ComputePassDescriptor,
} from "@fourjs/render";

/** The compute builtin and index identifiers emitted by the r187 WGSL builder. */
export type ShaderComputeBuiltinName =
  | "numWorkgroups"
  | "workgroupId"
  | "globalId"
  | "localId"
  | "subgroupSize"
  | "invocationLocalIndex"
  | "invocationSubgroupIndex"
  | "subgroupIndex";

/** The node-type spellings of r187 compute builtin and index values. */
export type ShaderComputeBuiltinNodeType = "uvec3" | "uint";

/** One builtin's WGSL attribute name, declared node type and WGSL type. */
interface ShaderComputeBuiltinSpelling {
  /** The WGSL `@builtin(...)` attribute name. */
  readonly attribute: string;
  /** The r187 node-type spelling the builtin's export declares. */
  readonly nodeType: ShaderComputeBuiltinNodeType;
  /** The WGSL type the attribute is declared with. */
  readonly wgslType: string;
  /** Whether the builtin needs the `subgroups` language feature. */
  readonly requiresSubgroups: boolean;
}

/**
 * Compute builtins and scalar indices — r187's WGSL builder declares each
 * compute builtin as a `@builtin(...)` attribute whose parameter it names
 * after the TSL export (`localId`, not `local_invocation_id`), and requests
 * `subgroup_size` only on adapters that enable the `subgroups` feature.
 */
const BUILTIN_SPELLINGS: Readonly<
  Record<ShaderComputeBuiltinName, ShaderComputeBuiltinSpelling>
> = Object.freeze({
  numWorkgroups: {
    attribute: "num_workgroups",
    nodeType: "uvec3",
    wgslType: "vec3<u32>",
    requiresSubgroups: false,
  },
  workgroupId: {
    attribute: "workgroup_id",
    nodeType: "uvec3",
    wgslType: "vec3<u32>",
    requiresSubgroups: false,
  },
  globalId: {
    attribute: "global_invocation_id",
    nodeType: "uvec3",
    wgslType: "vec3<u32>",
    requiresSubgroups: false,
  },
  localId: {
    attribute: "local_invocation_id",
    nodeType: "uvec3",
    wgslType: "vec3<u32>",
    requiresSubgroups: false,
  },
  invocationLocalIndex: {
    attribute: "local_invocation_index",
    nodeType: "uint",
    wgslType: "u32",
    requiresSubgroups: false,
  },
  invocationSubgroupIndex: {
    attribute: "subgroup_invocation_id",
    nodeType: "uint",
    wgslType: "u32",
    requiresSubgroups: true,
  },
  subgroupIndex: {
    attribute: "subgroup_id",
    nodeType: "uint",
    wgslType: "u32",
    requiresSubgroups: true,
  },
  subgroupSize: {
    attribute: "subgroup_size",
    nodeType: "uint",
    wgslType: "u32",
    requiresSubgroups: true,
  },
});

/** The builtin names that carry an `x`/`y`/`z` component address. */
const VECTOR_BUILTIN_NAMES: readonly ShaderComputeBuiltinName[] = [
  "numWorkgroups",
  "workgroupId",
  "globalId",
  "localId",
];

/**
 * One compute-stage builtin value — r187 `ComputeBuiltinNode`.
 *
 * r187's constructor is `(builtinName, nodeType)` and its `generate` emits the
 * builtin's name as an identifier, which only resolves because the WGSL
 * builder declares every compute builtin as a `@builtin(...)` attribute named
 * after the export. The fourJS counterpart owns that declaration: the
 * {@link parameter} text is what a kernel's entry point takes, and the
 * {@link component} accesses are what its body reads, so a wrong spelling is a
 * module that fails to compile rather than a silent zero.
 */
export class ShaderComputeBuiltinNode {
  /** Preserve the r187 node sharing flag across document round trips. */
  global = false;
  /** The builtin's r187 name, e.g. `localId` — also the WGSL parameter name. */
  builtinName: ShaderComputeBuiltinName;
  /** The r187 node-type spelling (`'uvec3'`, or `'uint'` for scalar indices and subgroup size). */
  readonly nodeType: ShaderComputeBuiltinNodeType;

  constructor(builtinName: string, nodeType: string) {
    this.builtinName = ShaderComputeBuiltinNode.validate(builtinName, nodeType);
    this.nodeType = BUILTIN_SPELLINGS[this.builtinName].nodeType;
  }

  private static checkedName(builtinName: string): ShaderComputeBuiltinName {
    if (
      typeof builtinName !== "string" ||
      !Object.hasOwn(BUILTIN_SPELLINGS, builtinName)
    )
      throw new RangeError(
        `Unknown compute builtin ${JSON.stringify(builtinName)}; supported identifiers are ${Object.keys(BUILTIN_SPELLINGS).join(", ")}.`,
      );
    return builtinName as ShaderComputeBuiltinName;
  }

  /** Validates one (name, type) pair and returns the accepted builtin name. */
  private static validate(
    builtinName: string,
    nodeType: string,
  ): ShaderComputeBuiltinName {
    const name = ShaderComputeBuiltinNode.checkedName(builtinName);
    const spelling = BUILTIN_SPELLINGS[name];
    if (nodeType !== spelling.nodeType)
      throw new RangeError(
        `The ${builtinName} builtin is declared ${spelling.nodeType} in r187, not ${JSON.stringify(nodeType)}.`,
      );
    return name;
  }

  /** Look up the exact identifier in the active builder stage's registered keys.
   * A WGSL attribute such as local_invocation_id is distinct from its localId parameter.
   */
  hasBuiltin(registered: ReadonlySet<string>): boolean {
    return registered.has(this.builtinName);
  }

  /** Write r187's node-specific fields. The surrounding graph owns UUIDs. */
  serialize(): { global: boolean; _builtinName: ShaderComputeBuiltinName } {
    return { global: this.global, _builtinName: this.builtinName };
  }

  /** Restore a builtin from r187 node fields. Its type is implied by the identifier. */
  static deserialize(data: {
    global: boolean;
    _builtinName: string;
  }): ShaderComputeBuiltinNode {
    if (typeof data?.global !== "boolean")
      throw new TypeError("Expected a boolean compute builtin sharing flag.");
    const name = ShaderComputeBuiltinNode.checkedName(data._builtinName);
    const node = new ShaderComputeBuiltinNode(
      name,
      BUILTIN_SPELLINGS[name].nodeType,
    );
    node.global = data.global;
    return node;
  }

  /** Whether the builtin needs the `subgroups` language feature and device feature. */
  get requiresSubgroups(): boolean {
    return BUILTIN_SPELLINGS[this.builtinName].requiresSubgroups;
  }

  /** Only subgroup ordinals also require the subgroup_id language feature.
   * Check WebgpuRenderer.supportsSubgroupIndex before dispatching such kernels.
   */
  get requiresSubgroupIndex(): boolean {
    return this.builtinName === "subgroupIndex";
  }

  /** The builtin's WGSL attribute name, e.g. `local_invocation_id`. */
  get attribute(): string {
    return BUILTIN_SPELLINGS[this.builtinName].attribute;
  }

  /** The builtin's WGSL type, e.g. `vec3<u32>`. */
  get wgslType(): string {
    return BUILTIN_SPELLINGS[this.builtinName].wgslType;
  }

  /** The WGSL identifier the builtin reads as — r187 names it after the export. */
  get identifier(): string {
    return this.builtinName;
  }

  /** Renames the builtin (r187 `setBuiltinName`); the node type must stay the same. */
  setBuiltinName(builtinName: string): this {
    this.builtinName = ShaderComputeBuiltinNode.validate(
      builtinName,
      this.nodeType,
    );
    return this;
  }

  /**
   * The entry-point parameter declaration, e.g.
   * `@builtin(local_invocation_id) localId: vec3<u32>` — r187's WGSL builder
   * declares the builtin as a shader attribute with exactly this spelling.
   */
  parameter(): string {
    return `@builtin(${this.attribute}) ${this.identifier}: ${this.wgslType}`;
  }

  /** The component address for a vector builtin, e.g. `localId.y`. */
  component(axis: "x" | "y" | "z"): string {
    if (!VECTOR_BUILTIN_NAMES.includes(this.builtinName))
      throw new RangeError(
        `The ${this.builtinName} builtin is a scalar; it has no ${axis} component.`,
      );
    return `${this.identifier}.${axis}`;
  }

  /** The bare identifier a scalar builtin reads as (`subgroupSize`). */
  value(): string {
    if (VECTOR_BUILTIN_NAMES.includes(this.builtinName))
      throw new RangeError(
        `The ${this.builtinName} builtin is a vec3; read it through component().`,
      );
    return this.identifier;
  }
}

/** The WebGPU default `maxComputeWorkgroupsPerDimension` limit. */
export const MAX_COMPUTE_WORKGROUPS_PER_DIMENSION = 65535;

/** A compute grid axis count: a number, or the per-axis array `compute()` takes. */
export type ShaderComputeSize = number | readonly number[];

/** Inputs for a compute node's before-frame dispatch. */
export interface ShaderComputeFrame {
  readonly renderer: ComputeDispatcher;
  /** The active compute node, to avoid scheduling the node from itself. */
  readonly compute?: ShaderComputeNode | null;
  /** Omit for an immediate dispatch. Scheduled frames start at 1, as in r187. */
  readonly frameId?: number;
  /** Trusted WGSL module declarations for the entry point and its bindings. */
  readonly declarations?: string;
  readonly bindings?: ComputePassDescriptor["bindings"];
  readonly maxWorkgroupsPerDimension?: number;
}

/**
 * A dispatched compute kernel — r187 `ComputeNode`.
 *
 * r187's constructor is `(computeNode, workgroupSize)` and stores the
 * workgroup size **verbatim**: `new ComputeNode(node, [8])` leaves
 * `.workgroupSize` as `[8]`, because the fill-up to `[8, 1, 1]` belongs to
 * `computeKernel`, not to the class. `compute(node, count)` then sets `.count`
 * (number) or `.dispatchSize` (array) afterwards. The fourJS counterpart
 * stores the same fields the same way and adds the two outputs a dispatch
 * needs from them: {@link workgroups} derives the grid the r187 WebGPU backend
 * derives from a numeric count, and {@link workgroupSizeDirective} emits the
 * `@compute @workgroup_size(...)` header. The kernel body is the trusted WGSL
 * statement text `@fourjs/render`'s `ComputePassDescriptor` dispatches.
 */
export class ShaderComputeNode {
  /** The kernel body — the WGSL statements the entry point runs. */
  readonly computeNode: string;
  /**
   * The workgroup dimensions, stored verbatim (r187's class does not pad;
   * `[8]` stays `[8]`).
   */
  readonly workgroupSize: readonly number[];
  /**
   * The invocation count (number) or dispatch size (array) `compute()` sets.
   * `null` until it is set.
   */
  count: ShaderComputeSize | null = null;
  /** The explicit dispatch size `compute()` sets when its count is an array. */
  dispatchSize: ShaderComputeSize | null = null;

  /** Diagnostic pass label, independent of the WGSL entry point. */
  name = "";
  onInitFunction:
    | ((
        this: ShaderComputeNode,
        event: { renderer: ComputeDispatcher },
      ) => void)
    | null = null;
  #initialized = new WeakSet<ComputeDispatcher>();
  readonly #active = new WeakSet<ComputeDispatcher>();
  readonly #lastFrame = new WeakMap<ComputeDispatcher, number>();

  constructor(computeNode: string, workgroupSize: readonly number[]) {
    if (typeof computeNode !== "string")
      throw new RangeError(
        "A compute kernel body must be its WGSL statement text.",
      );
    if (!Array.isArray(workgroupSize))
      throw new RangeError(
        `A workgroup size must be an array of 1–3 positive integers; got ${typeof workgroupSize}. r187's ComputeNode stores a non-array verbatim, which cannot reach a @workgroup_size header.`,
      );
    if (workgroupSize.length === 0 || workgroupSize.length > 3)
      throw new RangeError(
        `A workgroup size must have 1, 2 or 3 elements; got ${String(workgroupSize.length)}.`,
      );
    const dimensions: readonly number[] = workgroupSize;
    for (let i = 0; i < dimensions.length; i += 1) {
      const value: number = dimensions[i];
      if (!Number.isInteger(value) || value <= 0)
        throw new RangeError(
          `Workgroup size element ${String(i)} must be a positive integer; got ${String(value)}.`,
        );
    }
    this.computeNode = computeNode;
    this.workgroupSize = workgroupSize;
  }

  setName(name: string): this {
    this.name = name;
    return this;
  }

  /**
   * Set the name used for this compute dispatch.
   * @deprecated Use {@link setName}.
   */
  label(name: string): this {
    return this.setName(name);
  }

  /** Called once per renderer before preparing the first dispatch. */
  onInit(callback: ShaderComputeNode["onInitFunction"]): this {
    this.onInitFunction = callback;
    return this;
  }

  /** Reinitialize on the next dispatch. The renderer owns its pipeline cache. */
  dispose(): void {
    this.#initialized = new WeakSet();
  }

  getUpdateBeforeType(
    frame: Pick<ShaderComputeFrame, "compute">,
  ): "frame" | "none" {
    return frame.compute === this ? "none" : "frame";
  }

  /**
   * Submit this kernel to a compute dispatcher. Providing a frame id enables
   * r187 NodeFrame's once-per-frame scheduling across multiple draws.
   */
  updateBefore(frame: ShaderComputeFrame): void {
    const { renderer, frameId } = frame;
    if (
      this.getUpdateBeforeType(frame) === "none" ||
      this.#active.has(renderer) ||
      (frameId !== undefined &&
        frameId === (this.#lastFrame.get(renderer) ?? 0))
    )
      return;

    this.#active.add(renderer);
    try {
      if (!this.#initialized.has(renderer)) this.onInitFunction?.({ renderer });
      const limit =
        frame.maxWorkgroupsPerDimension ?? MAX_COMPUTE_WORKGROUPS_PER_DIMENSION;
      const workgroups = this.workgroups(limit);
      if (
        typeof this.count === "number" &&
        (!Number.isInteger(this.count) ||
          this.count < 0 ||
          this.count > 0xffffffff)
      )
        throw new RangeError("A numeric compute count must fit a WGSL u32.");
      if (workgroups.some((n) => !Number.isInteger(n) || n < 0 || n > limit))
        throw new RangeError(
          "Compute workgroup counts must be integers between zero and the per-dimension limit.",
        );
      renderer.compute({
        ...(this.name && { label: this.name }),
        workgroups,
        bindings: frame.bindings ?? [],
        shader: [
          frame.declarations ?? "",
          this.workgroupSizeDirective(),
          `fn ${COMPUTE_ENTRY_POINT}(${this.countGuardBuiltinParameters().join(", ")}) {`,
          this.flowStatements(),
          "}",
        ].join("\n"),
      });
      this.#initialized.add(renderer);
      if (frameId !== undefined) this.#lastFrame.set(renderer, frameId);
    } finally {
      this.#active.delete(renderer);
    }
  }

  /**
   * The dispatch grid the r187 WebGPU backend derives: an array
   * `dispatchSize` dispatches verbatim (missing axes dispatch 1), and a
   * numeric `count` divides by the workgroup's total lane count and clamps at
   * the device's per-dimension workgroup limit.
   *
   * @param maxWorkgroupsPerDimension - The device's
   *   `maxComputeWorkgroupsPerDimension` limit; the WebGPU default.
   */
  workgroups(
    maxWorkgroupsPerDimension: number = MAX_COMPUTE_WORKGROUPS_PER_DIMENSION,
  ): readonly [number, number, number] {
    if (
      !Number.isInteger(maxWorkgroupsPerDimension) ||
      maxWorkgroupsPerDimension < 1
    )
      throw new RangeError(
        `The workgroup-per-dimension limit must be a positive integer; got ${String(maxWorkgroupsPerDimension)}.`,
      );
    // r187: `dispatchSize = computeNode.dispatchSize || computeNode.count`.
    const direct = this.dispatchSize || this.count;
    if (direct === null || direct === undefined)
      throw new RangeError(
        "A compute dispatch needs a count or a dispatch size; set .count first.",
      );
    if (typeof direct === "number") {
      let lanes = 1;
      for (const dimension of this.workgroupSize) lanes *= dimension;
      const dispatchCount = Math.ceil(direct / lanes);
      if (dispatchCount > maxWorkgroupsPerDimension)
        return [
          maxWorkgroupsPerDimension,
          Math.ceil(dispatchCount / maxWorkgroupsPerDimension),
          1,
        ];
      return [dispatchCount, 1, 1];
    }
    if (!Array.isArray(direct))
      throw new RangeError(
        `A dispatch size must be a number or an array; got ${typeof direct}.`,
      );
    if (direct.length === 0 || direct.length > 3)
      throw new RangeError(
        `A dispatch size must have 1, 2 or 3 elements; got ${String(direct.length)}.`,
      );
    const axes: readonly number[] = direct;
    return [axes[0], axes[1] || 1, axes[2] || 1];
  }

  /**
   * The `@compute @workgroup_size(...)` entry-point header. The stored
   * dimensions are emitted verbatim — WGSL accepts one to three components,
   * so `[8]` stays `@workgroup_size( 8 )` instead of r187's padded
   * `@workgroup_size( 8, 1, 1 )` (that padding belongs to `computeKernel`).
   */
  workgroupSizeDirective(): string {
    return `@compute @workgroup_size( ${this.workgroupSize.join(", ")} )`;
  }

  /**
   * Whether r187's `ComputeNode.generate` would prepend
   * `if (instanceIndex >= count) return`.
   *
   * r187 keys that branch on `this.count !== null` and then builds
   * `countNode` as `uniform(this.count, 'uint')`. `compute()` only stores a
   * JavaScript number in `.count` (arrays and TSL nodes go to
   * `.dispatchSize`), so the fourJS emitter inlines that number. A
   * non-number `.count` is not a numeric count: it does not emit
   * `>= [object Object]u`, and this trusted-WGSL helper has no TSL uniform
   * to bind a node-valued count through.
   */
  usesNumericCountGuard(): boolean {
    return typeof this.count === "number";
  }

  /** The workgroup dimensions r187's template fills out to three axes. */
  private expandedWorkgroupSize(): readonly [number, number, number] {
    const size = this.workgroupSize;
    return [size[0], size[1] ?? 1, size[2] ?? 1];
  }

  /**
   * The `globalId`/`numWorkgroups` parameters r187's compute template
   * (`WGSLNodeBuilder._getWGSLComputeCode`) always declares so it can
   * assign `instanceIndex`, including kernels with no count.
   */
  countGuardBuiltinParameters(): readonly string[] {
    const globalId = new ShaderComputeBuiltinNode("globalId", "uvec3");
    const numWorkgroups = new ShaderComputeBuiltinNode(
      "numWorkgroups",
      "uvec3",
    );
    return [globalId.parameter(), numWorkgroups.parameter()];
  }

  /**
   * WGSL statements for the compute entry point. Matches r187's
   * `_getWGSLComputeCode` on every kernel: assign a module-local
   * `instanceIndex` from `globalId` and `numWorkgroups` with the
   * workgroup-size product (Y and Z axes included, so a 2-D or 3-D grid
   * is not flattened to `globalId.x`). Then, only for a numeric `.count`,
   * prepend `ComputeNode.js`'s `if (instanceIndex >= count) return`.
   * Kernels with no count, or with an array `.dispatchSize` only, still
   * get the linearization and do not get the early return.
   */
  flowStatements(): string {
    const [sx, sy] = this.expandedWorkgroupSize();
    const instance = [
      "var instanceIndex : u32;",
      `instanceIndex = globalId.x + globalId.y * ( ${String(sx)}u * numWorkgroups.x ) + globalId.z * ( ${String(sx)}u * numWorkgroups.x ) * ( ${String(sy)}u * numWorkgroups.y );`,
    ];
    if (this.usesNumericCountGuard())
      instance.push(`if (instanceIndex >= ${String(this.count)}u) { return; }`);
    return `${instance.join("\n  ")}\n  ${this.computeNode}`;
  }
}

/** r187's 25 `SubgroupFunctionNode` method names, in source order. */
const SUBGROUP_METHODS = Object.freeze([
  "subgroupElect",
  "subgroupBallot",
  "subgroupAdd",
  "subgroupInclusiveAdd",
  "subgroupExclusiveAdd",
  "subgroupMul",
  "subgroupInclusiveMul",
  "subgroupExclusiveMul",
  "subgroupAnd",
  "subgroupOr",
  "subgroupXor",
  "subgroupMin",
  "subgroupMax",
  "subgroupAll",
  "subgroupAny",
  "subgroupBroadcastFirst",
  "quadSwapX",
  "quadSwapY",
  "quadSwapDiagonal",
  "subgroupBroadcast",
  "subgroupShuffle",
  "subgroupShuffleXor",
  "subgroupShuffleUp",
  "subgroupShuffleDown",
  "quadBroadcast",
]);

type SubgroupInputs = { aNode?: string; bNode?: string };
type SubgroupRecord = { method: string; inputNodes?: SubgroupInputs };

// Serialized operands are graph IDs. Only the caller's trusted bindings can
// supply WGSL expressions, even when the input document contains arbitrary text.
function subgroupInputs(method: string, inputs: SubgroupInputs): void {
  const binary =
    method === "subgroupBroadcast" ||
    method === "quadBroadcast" ||
    method.startsWith("subgroupShuffle");
  if (
    typeof inputs !== "object" ||
    inputs === null ||
    Array.isArray(inputs) ||
    (inputs.aNode !== undefined) !== (method !== "subgroupElect") ||
    Object.keys(inputs).length !==
      (binary ? 2 : method === "subgroupElect" ? 0 : 1) ||
    (inputs.bNode !== undefined) !== binary ||
    Object.entries(inputs).some(
      ([key, id]) =>
        (key !== "aNode" && key !== "bNode") ||
        typeof id !== "string" ||
        !id.length,
    )
  )
    throw new RangeError("Invalid subgroup operand references.");
}

/**
 * One subgroup (wave) intrinsic call — r187 `SubgroupFunctionNode`.
 *
 * r187's constructor is `(method, aNode = null, bNode = null)` and its 25
 * `SUBGROUP_*`/`QUAD_*` constants are the WGSL subgroup function names
 * verbatim. The fourJS counterpart stores the same method string and operand
 * text, emits the call (and the `enable subgroups;` directive WGSL requires
 * before it), and refuses a method the language does not have — r187 stores
 * any string, which produces a module that cannot compile.
 */
export class ShaderSubgroupFunctionNode {
  /** `subgroupElect` — true for the invocation with the lowest subgroup id. */
  static readonly SUBGROUP_ELECT = "subgroupElect";
  /** `subgroupBallot` — the per-invocation predicate bitfield. */
  static readonly SUBGROUP_BALLOT = "subgroupBallot";
  /** `subgroupAdd` — the reduction over all active invocations. */
  static readonly SUBGROUP_ADD = "subgroupAdd";
  /** `subgroupInclusiveAdd` — the inclusive prefix scan. */
  static readonly SUBGROUP_INCLUSIVE_ADD = "subgroupInclusiveAdd";
  /** `subgroupExclusiveAdd` — the exclusive prefix scan. */
  static readonly SUBGROUP_EXCLUSIVE_ADD = "subgroupExclusiveAdd";
  /** `subgroupMul` — the multiplicative reduction. */
  static readonly SUBGROUP_MUL = "subgroupMul";
  /** `subgroupInclusiveMul` — the inclusive product scan. */
  static readonly SUBGROUP_INCLUSIVE_MUL = "subgroupInclusiveMul";
  /** `subgroupExclusiveMul` — the exclusive product scan. */
  static readonly SUBGROUP_EXCLUSIVE_MUL = "subgroupExclusiveMul";
  /** `subgroupAnd` — the bitwise-and reduction. */
  static readonly SUBGROUP_AND = "subgroupAnd";
  /** `subgroupOr` — the bitwise-or reduction. */
  static readonly SUBGROUP_OR = "subgroupOr";
  /** `subgroupXor` — the bitwise-xor reduction. */
  static readonly SUBGROUP_XOR = "subgroupXor";
  /** `subgroupMin` — the minimum reduction. */
  static readonly SUBGROUP_MIN = "subgroupMin";
  /** `subgroupMax` — the maximum reduction. */
  static readonly SUBGROUP_MAX = "subgroupMax";
  /** `subgroupAll` — true when the predicate holds for every active invocation. */
  static readonly SUBGROUP_ALL = "subgroupAll";
  /** `subgroupAny` — true when the predicate holds for any active invocation. */
  static readonly SUBGROUP_ANY = "subgroupAny";
  /** `subgroupBroadcastFirst` — the lowest subgroup invocation's value. */
  static readonly SUBGROUP_BROADCAST_FIRST = "subgroupBroadcastFirst";
  /** `quadSwapX` — the value from the quad neighbour on the X axis. */
  static readonly QUAD_SWAP_X = "quadSwapX";
  /** `quadSwapY` — the value from the quad neighbour on the Y axis. */
  static readonly QUAD_SWAP_Y = "quadSwapY";
  /** `quadSwapDiagonal` — the value from the quad's diagonal neighbour. */
  static readonly QUAD_SWAP_DIAGONAL = "quadSwapDiagonal";
  /** `subgroupBroadcast` — the value from the named subgroup invocation. */
  static readonly SUBGROUP_BROADCAST = "subgroupBroadcast";
  /** `subgroupShuffle` — the value from the named subgroup invocation. */
  static readonly SUBGROUP_SHUFFLE = "subgroupShuffle";
  /** `subgroupShuffleXor` — the value from subgroup id XOR the mask. */
  static readonly SUBGROUP_SHUFFLE_XOR = "subgroupShuffleXor";
  /** `subgroupShuffleUp` — the value from subgroup id minus the delta. */
  static readonly SUBGROUP_SHUFFLE_UP = "subgroupShuffleUp";
  /** `subgroupShuffleDown` — the value from subgroup id plus the delta. */
  static readonly SUBGROUP_SHUFFLE_DOWN = "subgroupShuffleDown";
  /** `quadBroadcast` — the value from the named quad invocation. */
  static readonly QUAD_BROADCAST = "quadBroadcast";

  /** The WGSL subgroup function name, e.g. `subgroupAdd`. */
  readonly method: string;
  /** The call's first operand as WGSL text, or `null`. */
  readonly aNode: string | null;
  /** The call's second operand as WGSL text, or `null`. */
  readonly bNode: string | null;

  constructor(
    method: string,
    aNode: string | null = null,
    bNode: string | null = null,
  ) {
    if (!SUBGROUP_METHODS.includes(method))
      throw new RangeError(
        `Unknown subgroup method ${JSON.stringify(method)}; r187's 25 names are ${SUBGROUP_METHODS.join(", ")}.`,
      );
    if (
      (aNode !== null && typeof aNode !== "string") ||
      (bNode !== null && typeof bNode !== "string")
    )
      throw new RangeError(
        "A subgroup operand must be its WGSL expression text or null.",
      );
    this.method = method;
    this.aNode = aNode;
    this.bNode = bNode;
  }

  /** Write r187 fields using the containing graph's UUID for each operand slot.
   * No WGSL expression text is embedded in the record.
   */
  serialize(inputNodes: SubgroupInputs = {}): SubgroupRecord {
    subgroupInputs(this.method, inputNodes);
    if (
      (this.aNode !== null) !== (inputNodes.aNode !== undefined) ||
      (this.bNode !== null) !== (inputNodes.bNode !== undefined)
    )
      throw new RangeError(
        "Expected references matching the supplied subgroup operands.",
      );
    return this.aNode === null
      ? { method: this.method }
      : { method: this.method, inputNodes: { ...inputNodes } };
  }

  /** Resolve an r187 call's UUIDs against trusted, already-lowered operand expressions. */
  static deserialize(
    data: SubgroupRecord,
    operands: ReadonlyMap<string, string>,
  ): ShaderSubgroupFunctionNode {
    if (
      typeof data?.method !== "string" ||
      !SUBGROUP_METHODS.includes(data.method)
    )
      throw new RangeError("Unknown subgroup method.");
    const { inputNodes: inputs = {} } = data;
    subgroupInputs(data.method, inputs);
    const resolve = (id?: string) => {
      if (id === undefined) return null;
      const expression = operands.get(id);
      if (!expression) throw new RangeError("Unresolved subgroup operand.");
      return expression;
    };
    return new ShaderSubgroupFunctionNode(
      data.method,
      resolve(inputs.aNode),
      resolve(inputs.bNode),
    );
  }

  /** The `enable subgroups;` directive the call's module must carry. */
  get directive(): string {
    return "enable subgroups;";
  }

  /** The call as a WGSL expression, e.g. `subgroupAdd( v )` — r187's spacing. */
  wgsl(): string {
    const operands = [this.aNode, this.bNode].filter(
      (operand): operand is string => operand !== null,
    );
    return operands.length === 0
      ? `${this.method}()`
      : `${this.method}( ${operands.join(", ")} )`;
  }
}
