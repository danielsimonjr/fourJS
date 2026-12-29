/**
 * Shared checks for a `.four` package's `MANI` payload text — duplicate top-level
 * keys and key-shape rules the writer and reader must agree on (#1407c review).
 */

import { FourError } from "@fourjs/core";

/** A structural refusal — the bytes cannot describe a valid §79 package. */
function refuse(message: string, context?: Record<string, unknown>): FourError {
  return new FourError(
    "INVALID_SCENE_GRAPH",
    `${message} (§79: a .four package is a scene document and its assets).`,
    context === undefined ? undefined : { context },
  );
}

/** Skips JSON whitespace starting at `index`. */
function skipWhitespace(text: string, index: number): number {
  let i = index;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

/**
 * Reads one JSON string literal; `start` must point at `"`.
 *
 * @throws FourError `INVALID_SCENE_GRAPH` when the string is not closed or escaped
 */
function readJsonString(
  text: string,
  start: number,
): { readonly value: string; readonly end: number } {
  if (text.charCodeAt(start) !== 0x22) {
    throw refuse(
      "A MANI payload must be a JSON object whose keys are strings.",
    );
  }
  const len = text.length;
  let value = "";
  let chunkStart = start + 1;
  let i = chunkStart;
  while (i < len) {
    const unit = text.charCodeAt(i);
    if (unit === 0x22) {
      if (chunkStart === start + 1) {
        return { value: text.slice(chunkStart, i), end: i + 1 };
      }
      if (i > chunkStart) {
        value += text.slice(chunkStart, i);
      }
      return { value, end: i + 1 };
    }
    if (unit === 0x5c) {
      if (i > chunkStart) {
        value += text.slice(chunkStart, i);
      }
      i += 1;
      if (i >= len) {
        throw refuse("A MANI payload's JSON string literal is not closed.");
      }
      const esc = text.charCodeAt(i);
      if (esc === 0x22 || esc === 0x5c || esc === 0x2f) {
        value += String.fromCharCode(esc);
        i += 1;
        chunkStart = i;
        continue;
      }
      if (esc === 0x62) {
        value += "\b";
        i += 1;
        chunkStart = i;
        continue;
      }
      if (esc === 0x66) {
        value += "\f";
        i += 1;
        chunkStart = i;
        continue;
      }
      if (esc === 0x6e) {
        value += "\n";
        i += 1;
        chunkStart = i;
        continue;
      }
      if (esc === 0x72) {
        value += "\r";
        i += 1;
        chunkStart = i;
        continue;
      }
      if (esc === 0x74) {
        value += "\t";
        i += 1;
        chunkStart = i;
        continue;
      }
      if (esc === 0x75) {
        if (i + 4 >= len) {
          throw refuse("A MANI payload's \\u escape is truncated.");
        }
        const hex = text.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          throw refuse("A MANI payload's \\u escape is not four hex digits.");
        }
        value += String.fromCharCode(Number.parseInt(hex, 16));
        i += 5;
        chunkStart = i;
        continue;
      }
      throw refuse("A MANI payload's JSON string escape is not recognized.");
    }
    if (unit < 0x20) {
      throw refuse(
        "A MANI payload's JSON string contains a control character.",
      );
    }
    i += 1;
  }
  throw refuse("A MANI payload's JSON string literal is not closed.");
}

/**
 * Skips one manifest row value — a JSON object `{ url, hash? }` — starting at
 * `start`.
 */
function skipManifestRowValue(text: string, start: number): number {
  let i = skipWhitespace(text, start);
  if (text.charCodeAt(i) !== 0x7b) {
    throw refuse(
      "A MANI payload's manifest row must be a JSON object of { url, hash? }.",
    );
  }
  let depth = 0;
  let inString = false;
  let escape = false;
  for (; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (unit === 0x5c) {
        escape = true;
        continue;
      }
      if (unit === 0x22) {
        inString = false;
      }
      continue;
    }
    if (unit === 0x22) {
      inString = true;
      continue;
    }
    if (unit === 0x7b) {
      depth += 1;
      continue;
    }
    if (unit === 0x7d) {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
  throw refuse("A MANI payload's JSON object is not closed.");
}

/**
 * Refuses a `MANI` payload whose top-level JSON object repeats a key.
 *
 * `JSON.parse` last-wins on duplicates, which would silently drop manifest rows
 * on read and break byte-identical re-save — the guide names canonical manifest
 * text with one row per key.
 *
 * @param text strict UTF-8 decoded `MANI` payload
 * @throws FourError `INVALID_SCENE_GRAPH` when two top-level keys are the same
 */
export function assertManifestTextHasNoDuplicateKeys(text: string): void {
  let i = skipWhitespace(text, 0);
  if (text.charCodeAt(i) !== 0x7b) {
    throw refuse(
      "A MANI payload must be a JSON object of { url, hash? } manifest rows.",
    );
  }
  i += 1;
  const seen = new Set<string>();
  i = skipWhitespace(text, i);
  if (text.charCodeAt(i) === 0x7d) {
    return;
  }
  for (;;) {
    const key = readJsonString(text, i);
    if (seen.has(key.value)) {
      throw refuse(
        `A MANI payload repeats manifest key ${JSON.stringify(key.value)}; duplicate keys are refused rather than collapsed (§79 manifest text carries one row per key).`,
        { key: key.value },
      );
    }
    seen.add(key.value);
    i = skipWhitespace(text, key.end);
    if (text.charCodeAt(i) !== 0x3a) {
      throw refuse(
        "A MANI payload's JSON object must separate each key from its value with ':'.",
      );
    }
    i = skipManifestRowValue(text, i + 1);
    i = skipWhitespace(text, i);
    if (text.charCodeAt(i) === 0x7d) {
      return;
    }
    if (text.charCodeAt(i) !== 0x2c) {
      throw refuse("A MANI payload's JSON object must separate rows with ','.");
    }
    i = skipWhitespace(text, i + 1);
  }
}
