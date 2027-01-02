/** Returns all supplied IDs, rejecting duplicates before batch allocation. */
export function suppliedIds(
  items: readonly { readonly id?: string }[],
): Set<string> {
  const ids = new Set<string>();
  for (const { id } of items) {
    if (id === undefined) continue;
    if (ids.has(id)) throw new RangeError("Duplicate ID: " + id);
    ids.add(id);
  }
  return ids;
}

/** Allocates generated IDs around preloaded or explicitly supplied IDs. */
export function idSequence(
  prefix: string,
): (occupied: (id: string) => boolean) => string {
  let next = 1;
  return (occupied) => {
    let id: string;
    do {
      id = prefix + next++;
    } while (occupied(id));
    return id;
  };
}
