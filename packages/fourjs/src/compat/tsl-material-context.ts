// Active NodeMaterial compilation context for live TSL material* accessors.
// Kept in a leaf module to avoid circular imports between NodeMaterial and TSL.
let activeMaterial: Record<string, unknown> | undefined;

/** Run a synchronous shader graph build with `material` bound as the active source. */
export function withMaterialContext<T>(material: object, build: () => T): T {
  const previous = activeMaterial;
  activeMaterial = material as Record<string, unknown>;
  try {
    return build();
  } finally {
    activeMaterial = previous;
  }
}

/** Return the NodeMaterial currently compiling its shader graph, if any. */
export function currentCompilingMaterial():
  Record<string, unknown> | undefined {
  return activeMaterial;
}
