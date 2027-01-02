/** Structured diagnostic codes emitted while parsing, validating, or compiling MaterialX graphs. */
export const MaterialXLogCodes = Object.freeze({
  UNKNOWN_NODE: "MTLX_UNKNOWN_NODE",
  UNSUPPORTED_CATEGORY: "MTLX_UNSUPPORTED_CATEGORY",
  UNSUPPORTED_FEATURE: "MTLX_UNSUPPORTED_FEATURE",
  CYCLIC_GRAPH: "MTLX_CYCLIC_GRAPH",
  MISSING_INPUT: "MTLX_MISSING_INPUT",
  INVALID_TYPE: "MTLX_INVALID_TYPE",
  DUPLICATE_NODE: "MTLX_DUPLICATE_NODE",
  MISSING_RESOURCE: "MTLX_MISSING_RESOURCE",
  INTERFACE_MISMATCH: "MTLX_INTERFACE_MISMATCH",
  COMPILE_FALLBACK: "MTLX_COMPILE_FALLBACK",
  PARSE_ERROR: "MTLX_PARSE_ERROR",
  ARCHIVE_ERROR: "MTLX_ARCHIVE_ERROR",
} as const);

/** Severity level for MaterialX diagnostic entries. */
export type MaterialXLogLevel = "info" | "warning" | "error";

/** Structured diagnostic record emitted by MaterialX loaders and compilers. */
export interface MaterialXLogEntry {
  readonly level: MaterialXLogLevel;
  readonly code: string;
  readonly message: string;
  readonly context?: Readonly<Record<string, unknown>>;
}

/** Collects structured MaterialX parse, interface, and compile diagnostics. */
export class MaterialXLog {
  readonly entries: MaterialXLogEntry[] = [];

  add(
    level: MaterialXLogLevel,
    code: string,
    message: string,
    context?: Readonly<Record<string, unknown>>,
  ): MaterialXLogEntry {
    const entry: MaterialXLogEntry = context
      ? { level, code, message, context }
      : { level, code, message };
    this.entries.push(entry);
    return entry;
  }

  get warnings(): readonly MaterialXLogEntry[] {
    return this.entries.filter((entry) => entry.level === "warning");
  }

  get errors(): readonly MaterialXLogEntry[] {
    return this.entries.filter((entry) => entry.level === "error");
  }
}
