import { expect, it } from "vitest";
import {
  logicalIndicesInVisualOrder,
  resolveParagraphLevels,
} from "../src/bidi.js";

const LENGTH = 200_000;
/** Far above the linear cost, far below the quadratic cost on a loaded machine. */
const BUDGET_MILLISECONDS = 3000;

const hostile: Record<string, string> = {
  "paragraph separators": "\n".repeat(LENGTH),
  "segment separators": "\t".repeat(LENGTH),
  "first-strong isolates": "\u2068".repeat(LENGTH),
  "closed first-strong isolates":
    "\u2068".repeat(LENGTH / 2) + "\u2069".repeat(LENGTH / 2),
  digits: "1".repeat(LENGTH),
  "isolate pairs": "\u2067a\u2069".repeat(LENGTH / 4),
  "combining marks": "a" + "\u0301".repeat(LENGTH),
  "nested embeddings": "\u202B".repeat(LENGTH),
  "nested isolates": "\u2067".repeat(LENGTH),
  "open brackets": "(".repeat(LENGTH),
};

for (const [name, text] of Object.entries(hostile)) {
  for (const direction of ["ltr", "rtl", "auto"] as const) {
    it(`resolves ${LENGTH} ${name} in linear time (${direction})`, () => {
      const start = performance.now();
      const levels = resolveParagraphLevels(text, direction);
      logicalIndicesInVisualOrder(levels);
      expect(performance.now() - start).toBeLessThan(BUDGET_MILLISECONDS);
      expect(levels).toHaveLength(text.length);
      expect(Math.max(...new Set(levels))).toBeLessThanOrEqual(126);
    });
  }
}

it("keeps levels below the UAX #9 depth limit for deep isolates and embeddings", () => {
  for (const control of ["\u2067", "\u2066", "\u202B", "\u202A", "\u202E"]) {
    const levels = resolveParagraphLevels(control.repeat(500) + "a\u05D01");
    expect(Math.max(...levels)).toBeLessThanOrEqual(126);
  }
});

it("starts each paragraph from its own level, not the one before it", () => {
  // The second paragraph is left-to-right, so its number stays at level 0.
  const levels = resolveParagraphLevels("\u05D0\n1 a", "auto");
  expect([...levels]).toEqual([1, 1, 0, 0, 0]);
});

it("resets trailing spaces to the level of their own paragraph", () => {
  // The space after the Hebrew letter belongs to the right-to-left paragraph.
  const levels = resolveParagraphLevels("\u05D0 \n ", "auto");
  expect([...levels]).toEqual([1, 1, 1, 0]);
});

it("gives digits after an Arabic letter the Arabic number level", () => {
  expect([...resolveParagraphLevels("\u0627 12 a 34")]).toEqual([
    1, 1, 2, 2, 0, 0, 0, 0, 0,
  ]);
});

it("resolves a first-strong isolate from its own content", () => {
  // The isolate holds a Hebrew letter. The nested isolate with a Latin letter is skipped.
  const levels = resolveParagraphLevels("\u2068\u2066a\u2069\u05D0\u2069");
  expect([...levels]).toEqual([0, 1, 2, 1, 1, 0]);
});

it("gives a formatting character that opens a paragraph that paragraph's level", () => {
  // The embedding opens a right-to-left paragraph after a left-to-right one.
  const levels = resolveParagraphLevels("\u2029\u202A\u05D0", "auto");
  expect([...levels]).toEqual([0, 1, 3]);
});

it("resolves every paragraph as if it stood alone", () => {
  // One character of each bidi class, brackets included.
  const alphabet = [
    ..."A\u05D0\u06281\u0660-$,\u0300\t \u2010\u200B()[]",
    ..."\u202A\u202B\u202D\u202E\u202C\u2066\u2067\u2068\u2069",
  ];
  let seed = 0x9e3779b9;
  const random = (below: number): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed % below;
  };
  const paragraph = (): string => {
    let text = "";
    for (let length = random(14); length > 0; length -= 1) {
      text += alphabet[random(alphabet.length)];
    }
    return text + "\u2029";
  };
  for (let round = 0; round < 3000; round += 1) {
    const parts = Array.from({ length: 2 + random(4) }, paragraph);
    for (const direction of ["ltr", "rtl", "auto"] as const) {
      const alone = parts.flatMap((part) => [
        ...resolveParagraphLevels(part, direction),
      ]);
      expect(
        [...resolveParagraphLevels(parts.join(""), direction)],
        JSON.stringify(parts),
      ).toEqual(alone);
    }
  }
});
