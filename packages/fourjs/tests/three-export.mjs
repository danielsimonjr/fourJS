import { expect } from "vitest";

/** Number the generated node and texture IDs by document order, not process order. */
export function stableIds(document) {
  const seen = new Map();
  return JSON.parse(
    JSON.stringify(document).replace(/\b(node|texture)-\d+/g, (id, kind) => {
      if (!seen.has(id)) seen.set(id, `${kind}-${seen.size}`);
      return seen.get(id);
    }),
  );
}

/** Match a document with 9-digit number tolerance, for math functions that vary by CPU. */
function near(data) {
  if (typeof data === "number") return expect.closeTo(data, 9);
  if (Array.isArray(data)) return data.map(near);
  if (data === null || typeof data !== "object") return data;
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, near(value)]),
  );
}

/**
 * Check an exported document against the recorded one that three r187 loaded,
 * then return what its ObjectLoader read from that document.
 */
export function readByThree(reference, name, written) {
  const document = stableIds(written);
  const recording = reference(name);
  expect(document).toEqual(near(recording.document));
  return recording.loaded;
}
