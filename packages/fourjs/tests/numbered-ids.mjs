/**
 * Number the geometry, material and image source IDs of an exported document by
 * document order. The counters behind them run on across the tests in a file.
 */
export function numberIds(document) {
  const seen = new Map();
  return JSON.parse(
    JSON.stringify(document).replace(
      /"((?:[a-z]+-)*(?:geometry|material|source))-\d+"/g,
      (id, kind) => {
        if (!seen.has(id)) seen.set(id, `"${kind}-${seen.size}"`);
        return seen.get(id);
      },
    ),
  );
}
