/**
 * The WGSL spellings of r187's compute node classes —
 * `AtomicFunctionNode`, `BarrierNode`, `StorageBufferNode` and `WorkgroupInfoNode` — as the
 * application-facing half of §82's compute tier (parity packet #1397a).
 *
 * These are text emitters rather than graph nodes because `@fourjs/materials`'
 * node graph is a bounded expression DAG for *drawing* — no statement list, no
 * storage address-of operator, no workgroup address space — which is why §82's
 * compute path takes trusted WGSL plus a storage-buffer binding list instead
 * (`@fourjs/render`'s `ComputePassDescriptor`). Each emitter produces the
 * statement an application splices into its kernel and refuses the inputs the
 * language refuses (`RangeError`, never a silently wrong snippet).
 *
 * The emitters cover the following operations.
 *
 * - {@link ShaderAtomicFunctionNode} — one `atomicAdd`-family call against a
 *   storage or workgroup element, with the pointer spelled `&words[1u]` and
 *   the operand narrowed to the pointer's own type (`5u`, `-5`, `5.0`). The
 *   nine method names are r187's `AtomicFunctionNode.ATOMIC_*` constants
 *   verbatim, and the constructor order is r187's:
 *   `(method, pointerNode, valueNode)`.
 * - {@link ShaderBarrierNode} — one `workgroupBarrier()`, `storageBarrier()` or
 *   `textureBarrier()` statement. The scope is the argument, as in r187: the
 *   statement name is `${scope}Barrier`, so a scope the language does not have
 *   cannot reach a shader.
 * - {@link ShaderComputeStorageNode} — one storage declaration and its matching compute binding.
 * - {@link ShaderWorkgroupInfoNode} — the `var<workgroup>` declaration for a
 *   buffer shared by one workgroup's invocations, plus element addresses into
 *   it. r187's constructor is `(scope, bufferType, bufferCount = 0)` with the
 *   scope string `'Workgroup'`.
 *
 * Every statement is textually stable for a given input, so a kernel built
 * from these emitters compiles once and reuses its pipeline (§82's cache is
 * keyed on the source string).
 */

import type { ComputeBinding, ComputeBuffer } from "@fourjs/render";

/** The element types a compute buffer or workgroup array can hold here. */
export type ShaderComputeElementType = "u32" | "i32" | "f32";

/** The three barrier scopes r187's `BarrierNode` accepts. */
export type ShaderBarrierScope = "workgroup" | "storage" | "texture";

/** One element of a storage or workgroup array, with the type it reads and writes. */
export class ShaderComputeElement {
  /** Array (or buffer) identifier the element lives in, as written in the kernel. */
  readonly name: string;
  /**
   * Element index — a literal, or a WGSL expression such as `lane` for a
   * kernel that indexes by its own invocation index.
   */
  readonly index: number | string;
  /** The element's scalar type — what an atomic call narrows its operand to. */
  readonly type: ShaderComputeElementType;

  constructor(
    name: string,
    index: number | string,
    type: ShaderComputeElementType,
  ) {
    if (!isWgslIdentifier(name))
      throw new RangeError(
        `A compute element needs a WGSL identifier; got ${JSON.stringify(name)}.`,
      );
    if (typeof index === "number") {
      if (!Number.isInteger(index) || index < 0)
        throw new RangeError(
          `A compute element index must be a non-negative integer; got ${String(index)}.`,
        );
    } else if (!isWgslIdentifier(index)) {
      throw new RangeError(
        `A computed element index must be a WGSL identifier; got ${JSON.stringify(index)}.`,
      );
    }
    if (type !== "u32" && type !== "i32" && type !== "f32")
      throw new RangeError(
        `Unknown compute element type ${JSON.stringify(type)}.`,
      );
    this.name = name;
    this.index = index;
    this.type = type;
  }

  /** The element as a WGSL value, e.g. `words[1u]` or `shared[lane]`. */
  get wgsl(): string {
    const index =
      typeof this.index === "number" ? `${String(this.index)}u` : this.index;
    return `${this.name}[${index}]`;
  }

  /** The element's address, e.g. `&words[1u]` — an atomic call's first argument. */
  get pointer(): string {
    return `&${this.wgsl}`;
  }
}

/**
 * A WGSL identifier: a name a declaration and an address can both use
 * verbatim. WGSL §16.1 keywords and §16.2 reserved words are excluded — some
 * reserved names (notably `shared`) compile without error and read back zeros.
 */
const WGSL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** WGSL §16.1 keywords (https://www.w3.org/TR/WGSL/#keyword-summary). */
const WGSL_KEYWORDS = new Set([
  "alias",
  "break",
  "case",
  "const",
  "const_assert",
  "continue",
  "continuing",
  "default",
  "diagnostic",
  "discard",
  "else",
  "enable",
  "false",
  "fn",
  "for",
  "if",
  "let",
  "loop",
  "override",
  "requires",
  "return",
  "struct",
  "switch",
  "true",
  "var",
  "while",
]);

/** WGSL §16.2 reserved words (https://www.w3.org/TR/WGSL/#reserved-words). */
const WGSL_RESERVED = new Set([
  "NULL",
  "Self",
  "abstract",
  "active",
  "alignas",
  "alignof",
  "as",
  "asm",
  "asm_fragment",
  "async",
  "attribute",
  "auto",
  "await",
  "become",
  "cast",
  "catch",
  "class",
  "co_await",
  "co_return",
  "co_yield",
  "coherent",
  "column_major",
  "common",
  "compile",
  "compile_fragment",
  "concept",
  "const_cast",
  "consteval",
  "constexpr",
  "constinit",
  "crate",
  "debugger",
  "decltype",
  "delete",
  "demote",
  "demote_to_helper",
  "do",
  "dynamic_cast",
  "enum",
  "explicit",
  "export",
  "extends",
  "extern",
  "external",
  "fallthrough",
  "filter",
  "final",
  "finally",
  "friend",
  "from",
  "fxgroup",
  "get",
  "goto",
  "groupshared",
  "highp",
  "impl",
  "implements",
  "import",
  "inline",
  "instanceof",
  "interface",
  "layout",
  "lowp",
  "macro",
  "macro_rules",
  "match",
  "mediump",
  "meta",
  "mod",
  "module",
  "move",
  "mut",
  "mutable",
  "namespace",
  "new",
  "nil",
  "noexcept",
  "noinline",
  "nointerpolation",
  "non_coherent",
  "noncoherent",
  "noperspective",
  "null",
  "nullptr",
  "of",
  "operator",
  "package",
  "packoffset",
  "partition",
  "pass",
  "patch",
  "pixelfragment",
  "precise",
  "precision",
  "premerge",
  "priv",
  "protected",
  "pub",
  "public",
  "readonly",
  "ref",
  "regardless",
  "register",
  "reinterpret_cast",
  "require",
  "resource",
  "restrict",
  "self",
  "set",
  "shared",
  "sizeof",
  "smooth",
  "snorm",
  "static",
  "static_assert",
  "static_cast",
  "std",
  "subroutine",
  "super",
  "target",
  "template",
  "this",
  "thread_local",
  "throw",
  "trait",
  "try",
  "type",
  "typedef",
  "typeid",
  "typename",
  "typeof",
  "union",
  "unless",
  "unorm",
  "unsafe",
  "unsized",
  "use",
  "using",
  "varying",
  "virtual",
  "volatile",
  "wgsl",
  "where",
  "with",
  "writeonly",
  "yield",
]);

/** Whether `name` is a WGSL identifier this module will emit. */
function isWgslIdentifier(name: string): boolean {
  return (
    WGSL_IDENTIFIER.test(name) &&
    name !== "_" &&
    !name.startsWith("__") &&
    !WGSL_KEYWORDS.has(name) &&
    !WGSL_RESERVED.has(name)
  );
}

/** Formats a number as a WGSL literal of `type`. */
export function shaderComputeLiteral(
  value: number,
  type: ShaderComputeElementType,
): string {
  if (!Number.isFinite(value))
    throw new RangeError(
      `A compute operand must be a finite number; got ${String(value)}.`,
    );
  if (type === "u32") {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff)
      throw new RangeError(
        `A u32 compute operand must be an integer in 0..4294967295; got ${String(value)}.`,
      );
    return `${String(value)}u`;
  }
  if (type === "i32") {
    if (!Number.isInteger(value) || value < -0x8000_0000 || value > 0x7fff_ffff)
      throw new RangeError(
        `An i32 compute operand must be an integer in -2147483648..2147483647; got ${String(value)}.`,
      );
    return String(value);
  }
  return Number.isInteger(value) ? `${String(value)}.0` : String(value);
}

/** r187's nine `AtomicFunctionNode.ATOMIC_*` method names, in source order. */
const ATOMIC_METHODS = Object.freeze([
  "atomicLoad",
  "atomicStore",
  "atomicAdd",
  "atomicSub",
  "atomicMax",
  "atomicMin",
  "atomicAnd",
  "atomicOr",
  "atomicXor",
]);

/**
 * One atomic read-modify-write against a storage or workgroup element — r187
 * `AtomicFunctionNode`, as the statement it generates.
 *
 * `valueNode` is `null` only for `atomicLoad`, which is how r187's own
 * `atomicLoad` calls the class; every other method needs an operand. A numeric
 * operand is narrowed to the pointer element's type, and an element operand is
 * passed through as the value it addresses.
 */
export class ShaderAtomicFunctionNode {
  /** `atomicLoad` — reads the element without mutating it. */
  static readonly ATOMIC_LOAD = "atomicLoad";
  /** `atomicStore` — replaces the element. */
  static readonly ATOMIC_STORE = "atomicStore";
  /** `atomicAdd` — returns the pre-add value. */
  static readonly ATOMIC_ADD = "atomicAdd";
  /** `atomicSub`. */
  static readonly ATOMIC_SUB = "atomicSub";
  /** `atomicMax`. */
  static readonly ATOMIC_MAX = "atomicMax";
  /** `atomicMin`. */
  static readonly ATOMIC_MIN = "atomicMin";
  /** `atomicAnd`. */
  static readonly ATOMIC_AND = "atomicAnd";
  /** `atomicOr`. */
  static readonly ATOMIC_OR = "atomicOr";
  /** `atomicXor`. */
  static readonly ATOMIC_XOR = "atomicXor";

  /** The WGSL atomic function name, e.g. `atomicAdd`. */
  readonly method: string;
  /** The element the call mutates or reads. */
  readonly pointerNode: ShaderComputeElement;
  /** The operand, or `null` for a load. */
  readonly valueNode: number | ShaderComputeElement | null;

  constructor(
    method: string,
    pointerNode: ShaderComputeElement,
    valueNode: number | ShaderComputeElement | null = null,
  ) {
    if (!ATOMIC_METHODS.includes(method))
      throw new RangeError(
        `Unknown atomic method ${JSON.stringify(method)}; r187's nine names are ${ATOMIC_METHODS.join(", ")}.`,
      );
    if ((method === "atomicLoad") !== (valueNode === null))
      throw new RangeError(
        `${method} ${method === "atomicLoad" ? "takes no operand" : "needs an operand"} (§82).`,
      );
    if (pointerNode.type === "f32")
      throw new RangeError(
        "WGSL atomics are i32/u32 only; f32 storage or workgroup elements cannot be atomic operands.",
      );
    this.method = method;
    this.pointerNode = pointerNode;
    this.valueNode = valueNode;
  }

  /**
   * The element type an atomic call works in — r187's `getInputType`, which
   * reads the pointer node's type.
   */
  getInputType(): ShaderComputeElementType {
    return this.pointerNode.type;
  }

  /** The call as a WGSL expression, e.g. `atomicAdd(&words[1u], 5u)`. */
  get wgsl(): string {
    if (this.valueNode === null)
      return `${this.method}(${this.pointerNode.pointer})`;
    const operand =
      typeof this.valueNode === "number"
        ? shaderComputeLiteral(this.valueNode, this.getInputType())
        : this.valueNode.wgsl;
    return `${this.method}(${this.pointerNode.pointer}, ${operand})`;
  }

  /** The call as a statement — what a kernel body splices in (r187 `toStack()`). */
  toStack(): string {
    return `${this.wgsl};`;
  }
}

/** r187's three barrier scopes, in source order. */
const BARRIER_SCOPES = Object.freeze(["workgroup", "storage", "texture"]);

/**
 * One barrier statement — r187 `BarrierNode`. A barrier orders the invocations
 * of a workgroup, so it is a compute-stage statement with no draw equivalent.
 */
export class ShaderBarrierNode {
  /** The address space the barrier synchronizes. */
  readonly scope: ShaderBarrierScope;
  /** r187's brand property, kept so a comparison can assert it. */
  readonly isBarrierNode = true;

  constructor(scope: ShaderBarrierScope) {
    if (!BARRIER_SCOPES.includes(scope))
      throw new RangeError(
        `Unknown barrier scope ${JSON.stringify(scope)}; r187's are ${BARRIER_SCOPES.join(", ")}.`,
      );
    this.scope = scope;
  }

  /** The statement's WGSL name, `${scope}Barrier` — r187's spelling. */
  get method(): string {
    return `${this.scope}Barrier`;
  }

  /** The barrier as a statement (r187 `toStack()`). */
  toStack(): string {
    return `${this.method}();`;
  }
}

/** r187's `bufferType` spellings, mapped to the WGSL element type they declare. */
const WGSL_ELEMENT_TYPES: Readonly<Record<string, ShaderComputeElementType>> =
  Object.freeze({ uint: "u32", int: "i32", float: "f32" });

/** The WGSL spelling of an atomic element type. */
const ATOMIC_WGSL_TYPES: Readonly<Record<ShaderComputeElementType, string>> =
  Object.freeze({ u32: "atomic<u32>", i32: "atomic<i32>", f32: "atomic<f32>" });

/**
 * A statically sized WGSL array — r187 `WorkgroupInfoNode`.
 * In `Workgroup` scope the lanes share the array and synchronize access using
 * barriers. In `Private` scope each invocation gets its own array.
 */
export class ShaderWorkgroupInfoNode {
  #scope: "Workgroup" | "Private" = "Workgroup";
  /** The buffer's element type, in r187's spelling (`'uint'`, `'int'`, `'float'`). */
  readonly bufferType: string;
  /** The number of elements. */
  readonly bufferCount: number;
  /** r187's `elementType` — the same spelling as `bufferType` (`'uint'`). */
  readonly elementType: string;
  /** The WGSL element type the declaration and element addresses use. */
  readonly wgslElementType: ShaderComputeElementType;
  /** r187's brand property, kept so a comparison can assert it. */
  readonly isWorkgroupInfoNode = true;
  /** The declaration's identifier; set through {@link ShaderWorkgroupInfoNode.setName}. */
  name = "";
  #atomic = false;

  constructor(scope: string, bufferType: string, bufferCount = 0) {
    this.setScope(scope);
    const elementType = WGSL_ELEMENT_TYPES[bufferType];
    if (!Object.hasOwn(WGSL_ELEMENT_TYPES, bufferType))
      throw new RangeError(
        `Unknown workgroup buffer type ${JSON.stringify(bufferType)}; use uint, int or float.`,
      );
    if (!Number.isInteger(bufferCount) || bufferCount < 0)
      throw new RangeError(
        `A workgroup buffer count must be a non-negative integer; got ${String(bufferCount)}.`,
      );
    this.bufferType = bufferType;
    this.bufferCount = bufferCount;
    this.elementType = bufferType;
    this.wgslElementType = elementType;
  }

  /** The address space used for this array's declaration. */
  get scope(): "Workgroup" | "Private" {
    return this.#scope;
  }

  /** Change address space without invalidating existing element references. */
  setScope(scope: string): this {
    if (scope !== "Workgroup" && scope !== "Private")
      throw new RangeError(
        `An array needs scope 'Workgroup' or 'Private'; got ${JSON.stringify(scope)}.`,
      );
    if (scope === "Private" && this.#atomic)
      throw new RangeError("WGSL private arrays cannot contain atomics.");
    this.#scope = scope;
    return this;
  }

  /** Whether the buffer's declaration is atomic. */
  get isAtomic(): boolean {
    return this.#atomic;
  }

  /** Names the declaration's identifier (r187 `setName`). */
  setName(name: string): this {
    if (!isWgslIdentifier(name))
      throw new RangeError(
        `A workgroup buffer name must be a WGSL identifier; got ${JSON.stringify(name)}.`,
      );
    this.name = name;
    return this;
  }

  /**
   * Name the private or shared array in the generated kernel.
   * @deprecated Use {@link setName}.
   */
  label(name: string): this {
    return this.setName(name);
  }

  /** Marks the buffer atomic (r187 `toAtomic`). WGSL has no `atomic<f32>`. */
  toAtomic(): this {
    return this.setAtomic(true);
  }

  /** Sets or clears atomic element declarations without changing the buffer's identity. */
  setAtomic(value: boolean): this {
    if (typeof value !== "boolean")
      throw new RangeError("A workgroup buffer atomic flag must be boolean.");
    if (value && this.scope === "Private")
      throw new RangeError("WGSL private arrays cannot contain atomics.");
    if (value && this.wgslElementType === "f32")
      throw new RangeError(
        "WGSL has no atomic<f32>; only u32 and i32 workgroup buffers can be atomic.",
      );
    this.#atomic = value;
    return this;
  }

  /** The element type, in r187's spelling (`'uint'`). */
  getElementType(): string {
    return this.bufferType;
  }

  /** r187's input type for this node: `${scope}Array`. */
  getInputType(): string {
    return `${this.scope}Array`;
  }

  /** The scoped array declaration, e.g. `var<workgroup> shared: array<u32, 4>;`. */
  declaration(): string {
    this.#requireName("declared");
    const element = this.#atomic
      ? ATOMIC_WGSL_TYPES[this.wgslElementType]
      : this.wgslElementType;
    return `var<${this.scope.toLowerCase()}> ${this.name}: array<${element}, ${String(this.bufferCount)}>;`;
  }

  /**
   * Addresses one slot: a literal index — which must be inside the declared
   * count — or a WGSL identifier such as `lane` for a kernel that indexes by
   * its own invocation index.
   */
  element(index: number | string): ShaderComputeElement {
    this.#requireName("addressed");
    if (typeof index === "number" && (index < 0 || index >= this.bufferCount))
      throw new RangeError(
        `Workgroup buffer ${this.name} has ${String(this.bufferCount)} elements; index ${String(index)} is outside it.`,
      );
    return new ShaderComputeElement(this.name, index, this.wgslElementType);
  }

  #requireName(action: string): void {
    if (this.name === "")
      throw new RangeError(
        `A workgroup buffer needs a name before it can be ${action}; call setName().`,
      );
  }
}

/**
 * A scalar storage array for group zero of a compute pass. The declaration
 * and binding capture the same access mode, even if the node is later reused.
 */
export class ShaderComputeStorageNode {
  readonly #name: string;
  readonly #type: ShaderComputeElementType;
  #access: "readOnly" | "readWrite" = "readWrite";
  #atomic = false;

  constructor(name: string, type: "uint" | "int" | "float") {
    if (!isWgslIdentifier(name))
      throw new RangeError("Storage arrays require a WGSL identifier.");
    if (!Object.hasOwn(WGSL_ELEMENT_TYPES, type))
      throw new RangeError("Storage elements must be uint, int or float.");
    this.#name = name;
    this.#type = WGSL_ELEMENT_TYPES[type];
  }

  /** Access requested for the next binding, in r187 spelling. */
  get access(): "readOnly" | "readWrite" {
    return this.#access;
  }

  /** Select a storage access supported by WGSL. An atomic array always requires write access. */
  setAccess(value: "readOnly" | "readWrite"): this {
    if (value !== "readOnly" && value !== "readWrite")
      throw new RangeError("Storage access must be readOnly or readWrite.");
    if (this.#atomic && value === "readOnly")
      throw new RangeError("Atomic storage requires readWrite access.");
    this.#access = value;
    return this;
  }

  /** Make subsequent declarations and layout entries read-only. */
  toReadOnly(): this {
    return this.setAccess("readOnly");
  }

  /** Whether each scalar is declared as a WGSL atomic. */
  get isAtomic(): boolean {
    return this.#atomic;
  }

  /** Enable or disable atomic integer storage. */
  setAtomic(value: boolean): this {
    if (typeof value !== "boolean")
      throw new RangeError("The storage atomic flag must be boolean.");
    if (value && (this.#type === "f32" || this.#access === "readOnly"))
      throw new RangeError(
        "Atomic storage requires a readWrite integer array.",
      );
    this.#atomic = value;
    return this;
  }

  /** Enable atomic integer storage. */
  toAtomic(): this {
    return this.setAtomic(true);
  }

  /** Address an element using a literal index or a scalar index variable. */
  element(index: number | string): ShaderComputeElement {
    if (typeof index === "number" && index > 0xffffffff)
      throw new RangeError("Storage index exceeds the u32 range.");
    return new ShaderComputeElement(this.#name, index, this.#type);
  }

  /** Bind a live allocation at the given compute pass slot. The caller retains ownership. */
  bind(
    slot: number,
    buffer: ComputeBuffer,
  ): {
    readonly declaration: string;
    readonly binding: ComputeBinding;
  } {
    if (!Number.isInteger(slot) || slot < 0 || slot > 0xffffffff)
      throw new RangeError("Storage binding slot must be a u32.");
    if (buffer.isComputeBuffer !== true || buffer.disposed)
      throw new RangeError("Storage binding requires a live compute buffer.");
    const read = this.#access === "readOnly";
    const type = this.#atomic ? ATOMIC_WGSL_TYPES[this.#type] : this.#type;
    return {
      declaration: `@binding(${slot}) @group(0) var<storage, ${read ? "read" : "read_write"}> ${this.#name}: array<${type}>;`,
      binding: { buffer, access: read ? "read-only" : "read-write" },
    };
  }
}
