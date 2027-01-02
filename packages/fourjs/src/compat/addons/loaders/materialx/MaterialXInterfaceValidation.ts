import { MaterialXLog, MaterialXLogCodes } from "./MaterialXLog.js";
import MaterialXNodeInterfaceRegistry, {
  type MaterialXNodeInterfaceEntry,
} from "./MaterialXNodeInterfaceRegistry.js";
import {
  getNodeDefNames,
  resolveNodeDef,
  type MaterialXNodeDef,
} from "./MaterialXNodeDefs.js";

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
  const matchingPort = (
    category: string,
    name: string,
    type?: string,
  ): boolean => {
    const entry = Object.hasOwn(registry, category)
      ? registry[category]
      : undefined;
    const port =
      entry && Object.hasOwn(entry.inputs, name)
        ? entry.inputs[name]
        : undefined;
    if (!port) return false;
    if (!type || port.type === type) return true;
    if (entry !== MaterialXNodeInterfaceRegistry[category]) return false;
    return getNodeDefNames(category).some((definition) =>
      resolveNodeDef(definition)?.inputs.some(
        (input) => input.name === name && input.type === type,
      ),
    );
  };
  const validatePort = (
    category: string,
    portName: string,
    type?: string,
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
    if (!matchingPort(category, portName, type)) {
      log?.add(
        "warning",
        MaterialXLogCodes.INTERFACE_MISMATCH,
        `Incompatible input "${portName}" on MaterialX category "${category}".`,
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
      nodeDef ?? resolveNodeDef(node.nodedef ?? node.category, node.type);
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
    if (
      (node.nodedef && !resolved) ||
      (resolved &&
        (resolved.category !== node.category ||
          (node.type && resolved.type !== node.type)))
    ) {
      log?.add(
        "warning",
        MaterialXLogCodes.INTERFACE_MISMATCH,
        "No matching overload for MaterialX node " +
          (node.name ?? node.category) +
          ".",
      );
      return false;
    }
    let ok = true;
    for (const input of node.inputs ?? []) {
      const matches =
        resolved && (node.type || node.nodedef || nodeDef)
          ? resolved.inputs.some(
              (port) =>
                port.name === input.name &&
                (!input.type || port.type === input.type),
            )
          : matchingPort(node.category, input.name, input.type);
      if (!matches) {
        ok = false;
        log?.add(
          "warning",
          MaterialXLogCodes.INTERFACE_MISMATCH,
          `Incompatible input "${input.name}" on MaterialX node "${node.name ?? node.category}" (${node.category}).`,
          { name: node.name, category: node.category, input: input.name },
        );
      }
    }
    return ok;
  };

  return { validatePort, validateNode };
}
