import type { NodeRenderItem } from "@fourjs/render";
type Geometry = NodeRenderItem["geometry"];

/** WebGL operations needed to validate a caller-owned attribute buffer. */
export interface WebglBufferAttributeContext {
  readonly ARRAY_BUFFER: number;
  readonly ARRAY_BUFFER_BINDING: number;
  readonly BUFFER_SIZE: number;
  isBuffer(buffer: object): boolean;
  getParameter(name: number): unknown;
  bindBuffer(target: number, buffer: object | null): void;
  getBufferParameter(target: number, name: number): number;
}
/** Layout of a borrowed WebGL vertex buffer. Type is a WebGL scalar type enum. */
export interface WebglBufferAttributeOptions {
  readonly buffer: object;
  readonly type: number;
  readonly itemSize: 1 | 2 | 3 | 4;
  readonly count: number;
  readonly normalized?: boolean;
  readonly rate?: "vertex" | "instance";
}
interface BorrowedField extends WebglBufferAttributeOptions {
  readonly context: WebglBufferAttributeContext;
  readonly rate: "vertex" | "instance";
}
const bindings = new WeakMap<
  Geometry,
  WeakMap<object, Map<string, BorrowedField>>
>();
const scalarBytes = new Map([
  [0x1400, 1],
  [0x1401, 1],
  [0x1402, 2],
  [0x1403, 2],
  [0x1404, 4],
  [0x1405, 4],
  [0x1406, 4],
  [0x140b, 2],
]);

/** Binds a context-owned packed buffer to a named geometry input. Returns a release function; ownership stays with the caller. */
export function bindWebglBufferAttribute(
  context: WebglBufferAttributeContext,
  geometry: Geometry,
  name: string,
  options: WebglBufferAttributeOptions,
): () => void {
  const {
      buffer,
      type,
      itemSize,
      count,
      normalized = false,
      rate = "vertex",
    } = options,
    bytes = scalarBytes.get(type);
  if (geometry.disposed || !context.isBuffer(buffer))
    throw new RangeError(
      "Expected live geometry and a buffer from this WebGL context.",
    );
  if (
    !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) ||
    name.includes("__") ||
    ["position", "normal", "uv", "color"].includes(name)
  )
    throw new RangeError("Expected a named custom vertex input.");
  if (
    !bytes ||
    !Number.isInteger(itemSize) ||
    itemSize < 1 ||
    itemSize > 4 ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    (rate !== "vertex" && rate !== "instance") ||
    (rate === "vertex" && count !== geometry.vertexCount)
  )
    throw new RangeError("Invalid borrowed buffer attribute layout.");
  const prior = context.getParameter(context.ARRAY_BUFFER_BINDING) as
    object | null;
  try {
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    if (
      context.getParameter(context.ARRAY_BUFFER_BINDING) !== buffer ||
      context.getBufferParameter(context.ARRAY_BUFFER, context.BUFFER_SIZE) <
        count * itemSize * bytes
    )
      throw new RangeError(
        "WebGL attribute buffer has insufficient vertex storage.",
      );
  } finally {
    context.bindBuffer(context.ARRAY_BUFFER, prior);
  }
  let contexts = bindings.get(geometry);
  if (!contexts) {
    contexts = new WeakMap();
    bindings.set(geometry, contexts);
  }
  let fields = contexts.get(context);
  if (!fields) {
    fields = new Map();
    contexts.set(context, fields);
  }
  const record = { buffer, type, itemSize, count, normalized, rate, context };
  fields.set(name, record);
  return () => {
    if (fields.get(name) === record) fields.delete(name);
  };
}
/**
 * Resolves a named field only for its owning GL context.
 * @internal
 */
export function borrowedWebglField(
  geometry: Geometry,
  context: object,
  name: string,
): BorrowedField | undefined {
  return bindings.get(geometry)?.get(context)?.get(name);
}
