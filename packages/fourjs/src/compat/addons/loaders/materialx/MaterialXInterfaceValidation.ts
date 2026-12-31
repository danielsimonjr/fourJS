import { MaterialXLog, MaterialXLogCodes } from "./MaterialXLog.js";
import MaterialXNodeInterfaceRegistry, {
  type MaterialXNodeInterfaceEntry,
} from "./MaterialXNodeInterfaceRegistry.js";
import { resolveNodeDef, type MaterialXNodeDef } from "./MaterialXNodeDefs.js";

/** Minimal port descriptor accepted by strict MaterialX interface validation. */
export interface MaterialXValidatablePort {
  readonly name: string;
  readonly type?: string;
}

/** Minimal node descriptor accepted by strict MaterialX interface validation. */
export interface MaterialXValidatableNode {
  readonly category: string;
  readonly name?: string;
  readonly type?: string;
  readonly nodedef?: string;
  readonly inputs?: readonly MaterialXValidatablePort[];
}

/** Strict validator checking MaterialX node inputs against standard interfaces. */
export interface MaterialXInterfaceValidator {
  validatePort(category: string, portName: string, type?: string): boolean;
  validateNode(
    node: MaterialXValidatableNode,
    nodeDef?: MaterialXNodeDef,
  ): boolean;
}

/**
 * Creates a strict validator checking MaterialX node inputs against the registered
 * standard interface definitions and recording mismatches into a {@link MaterialXLog}.
 */
export function createStrictInterfaceValidator(
  registry: Readonly<
    Record<string, MaterialXNodeInterfaceEntry>
  > = MaterialXNodeInterfaceRegistry,
  log?: MaterialXLog,
): MaterialXInterfaceValidator {
  const validatePort = (
    category: string,
    portName: string,
    _type?: string,
  ): boolean => {
    const entry = Object.hasOwn(registry, category)
      ? registry[category]
      : undefined;
    if (!entry) {
      log?.add(
        "warning",
        MaterialXLogCodes.UNSUPPORTED_CATEGORY,
        `Unknown MaterialX category "${category}".`,
        { category, portName },
      );
      return false;
    }
    if (!Object.hasOwn(entry.inputs, portName)) {
      log?.add(
        "warning",
        MaterialXLogCodes.INTERFACE_MISMATCH,
        `Unknown input "${portName}" on MaterialX category "${category}".`,
        { category, portName },
      );
      return false;
    }
    return true;
  };

  const validateNode = (
    node: MaterialXValidatableNode,
    nodeDef?: MaterialXNodeDef,
  ): boolean => {
    const resolved =
      nodeDef ??
      (node.nodedef ? resolveNodeDef(node.nodedef) : undefined) ??
      resolveNodeDef(node.category, node.type);
    const entry = Object.hasOwn(registry, node.category)
      ? registry[node.category]
      : undefined;
    if (!resolved && !entry) {
      log?.add(
        "warning",
        MaterialXLogCodes.UNSUPPORTED_CATEGORY,
        `Unknown MaterialX node category "${node.category}".`,
        { name: node.name, category: node.category },
      );
      return false;
    }
    const allowed = new Set<string>([
      ...(resolved ? resolved.inputs.map((i) => i.name) : []),
      ...(entry ? Object.keys(entry.inputs) : []),
    ]);
    let ok = true;
    for (const input of node.inputs ?? []) {
      if (!allowed.has(input.name)) {
        ok = false;
        log?.add(
          "warning",
          MaterialXLogCodes.INTERFACE_MISMATCH,
          `Unexpected input "${input.name}" on MaterialX node "${node.name ?? node.category}" (${node.category}).`,
          { name: node.name, category: node.category, input: input.name },
        );
      }
    }
    return ok;
  };

  return { validatePort, validateNode };
}
