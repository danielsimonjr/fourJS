type Doc = Record<string, unknown>;
type Table = Record<string, Doc>;
const kinds = [
  "geometries",
  "materials",
  "textures",
  "images",
  "shapes",
  "animations",
  "skeletons",
] as const;
type Kind = (typeof kinds)[number];
/** Shared resource records indexed by kind and UUID. */
export type ResourceTables = Record<Kind, Table>;
/** Serialized arrays for the populated resource tables. */
export type JsonLibraries = Partial<Record<Kind, Doc[]>>;

/** A single cache follows the full hierarchy, including nested material maps. */
export function resourceTables(meta?: unknown): ResourceTables {
  const tables = (
    typeof meta === "object" && meta !== null ? meta : {}
  ) as ResourceTables;
  for (const kind of kinds) tables[kind] ??= Object.create(null) as Table;
  return tables;
}

/** Store a resource once and return its UUID for subsequent references. */
export function reference(
  tables: ResourceTables,
  kind: Kind,
  value: unknown,
): string {
  const resource = value as {
    uuid?: string;
    toJSON?: (meta: ResourceTables) => Doc;
  };
  if (
    typeof resource?.uuid !== "string" ||
    typeof resource.toJSON !== "function"
  )
    throw new TypeError("Cannot serialize unsupported " + kind + " resource.");
  const table = tables[kind];
  if (!Object.hasOwn(table, resource.uuid))
    table[resource.uuid] = resource.toJSON(tables);
  return resource.uuid;
}

/** Collect populated resource tables for a top-level JSON document. */
export function libraries(tables: ResourceTables): JsonLibraries {
  const result: JsonLibraries = {};
  for (const kind of kinds) {
    const records = Object.values(tables[kind]);
    if (records.length)
      result[kind] = records.map((value) => {
        const entry = { ...value };
        delete entry.metadata;
        return entry;
      });
  }
  return result;
}
