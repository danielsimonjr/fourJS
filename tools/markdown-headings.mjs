/**
 * Computes a GitHub-style ID for an ATX heading in repository Markdown.
 * Pass the same set across a page, including headings inside block quotes.
 *
 * @param {string} title Heading content without the leading hash marks.
 * @param {Set<string>} usedIds Previously assigned IDs, updated in place.
 * @returns {string} The unique anchor for this heading.
 */
export function headingId(title, usedIds = new Set()) {
  const base = title
    .trim()
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "")
    .replaceAll(" ", "-");
  let id = base;
  let suffix = 0;
  while (usedIds.has(id)) id = `${base}-${++suffix}`;
  usedIds.add(id);
  return id;
}
