/**
 * Copy r187 scene JSON with its random ids numbered in order of appearance.
 * `ids` maps each original id to its replacement, for later lookups.
 */
export function numberIds(json, ids = new Map()) {
  const text = JSON.stringify(json).replace(
    /[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/gi,
    (id) => {
      if (!ids.has(id))
        ids.set(
          id,
          `00000000-0000-4000-8000-${String(ids.size).padStart(12, "0")}`,
        );
      return ids.get(id);
    },
  );
  return JSON.parse(text);
}
