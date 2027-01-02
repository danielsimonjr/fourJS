import { float, vec2, vec3, vec4, type TslNode } from "../../../../tsl.js";
import { MaterialXLog, MaterialXLogCodes } from "../MaterialXLog.js";
import {
  MtlXLibrary,
  type MaterialXLibraryHandler,
  type MaterialXImageInput,
} from "../MaterialXNodeLibrary.js";
import { toBooleanNode } from "../MaterialXUtils.js";
import type { MaterialXParsedPort } from "../parse/MaterialXParser.js";

/** Mutable map from MaterialX node category to TSL compiler handler. */
export type MaterialXCompileRegistry = Map<string, MaterialXLibraryHandler>;

/** Minimal parsed MaterialX node accepted by {@link compileNodeFromRegistry}. */
export interface MaterialXCompileNode {
  readonly category: string;
  readonly name?: string;
  readonly type?: string;
  readonly inputs?: readonly Partial<MaterialXParsedPort>[];
  readonly attributes?: Readonly<Record<string, string>>;
}

/** Optional compilation callbacks and diagnostic log passed to node compilers. */
export interface MaterialXCompileContext {
  readonly resolveInput?: (
    port: Partial<MaterialXParsedPort>,
  ) => TslNode | undefined;
  readonly log?: MaterialXLog;
  readonly resolveImage?: (input: MaterialXImageInput) => TslNode;
}

function parseLiteralValue(
  value: string | undefined,
  type: string | undefined,
): TslNode {
  if (type === "boolean")
    return toBooleanNode(value === "true" || value === "1");
  const nums = (value ?? "0")
    .split(",")
    .map((part) => Number(part.trim()))
    .map((n) => (Number.isFinite(n) ? n : 0));
  if (type === "vector2" || nums.length === 2)
    return vec2(nums[0] ?? 0, nums[1] ?? nums[0] ?? 0);
  if (type === "vector3" || type === "color3" || nums.length === 3)
    return vec3(nums[0] ?? 0, nums[1] ?? nums[0] ?? 0, nums[2] ?? nums[0] ?? 0);
  if (type === "vector4" || type === "color4" || nums.length >= 4)
    return vec4(
      nums[0] ?? 0,
      nums[1] ?? nums[0] ?? 0,
      nums[2] ?? nums[0] ?? 0,
      nums[3] ?? 1,
    );
  return float(nums[0] ?? 0);
}

/** Creates a mutable MaterialX node compile registry pre-seeded with {@link MtlXLibrary}. */
export function createMaterialXCompileRegistry(
  overrides?: Readonly<Record<string, MaterialXLibraryHandler>>,
): MaterialXCompileRegistry {
  const registry = new Map<string, MaterialXLibraryHandler>(
    Object.entries(MtlXLibrary),
  );
  if (overrides) {
    for (const [category, handler] of Object.entries(overrides)) {
      registry.set(category, handler);
    }
  }
  return registry;
}

/** Compiles a single MaterialX node into a TSL node using the provided compile registry. */
export function compileNodeFromRegistry(
  registry: MaterialXCompileRegistry,
  node: MaterialXCompileNode,
  context: MaterialXCompileContext = {},
): TslNode {
  const handler = registry.get(node.category);
  if (!handler) {
    context.log?.add(
      "warning",
      MaterialXLogCodes.COMPILE_FALLBACK,
      `No compiler handler registered for MaterialX category "${node.category}".`,
      { category: node.category, name: node.name },
    );
    return parseLiteralValue(undefined, node.type);
  }
  const resolved: Record<string, TslNode> = Object.create(null) as Record<
    string,
    TslNode
  >;
  for (const port of node.inputs ?? []) {
    if (!port.name) continue;
    const fromContext = context.resolveInput?.(port);
    resolved[port.name] =
      fromContext ?? parseLiteralValue(port.value, port.type);
  }
  return handler(resolved, node, context.resolveImage);
}
