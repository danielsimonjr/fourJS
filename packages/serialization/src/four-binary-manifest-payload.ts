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
  let value = "";
  let i = start + 1;
  while (i < text.length) {
    const unit = text.charCodeAt(i);
    if (unit === 0x22) {
      return { value, end: i + 1 };
    }
    if (unit === 0x5c) {
      i += 1;
      if (i >= text.length) {
        throw refuse("A MANI payload's JSON string literal is not closed.");
      }
      const esc = text.charCodeAt(i);
      if (esc === 0x22 || esc === 0x5c || esc === 0x2f) {
        value += String.fromCharCode(esc);
        i += 1;
        continue;
      }
      if (esc === 0x62) {
        value += "\b";
        i += 1;
        continue;
      }
      if (esc === 0x66) {
        value += "\f";
        i += 1;
        continue;
      }
      if (esc === 0x6e) {
        value += "\n";
        i += 1;
        continue;
      }
      if (esc === 0x72) {
        value += "\r";
        i += 1;
        continue;
      }
      if (esc === 0x74) {
        value += "\t";
        i += 1;
        continue;
      }
      if (esc === 0x75) {
        if (i + 4 >= text.length) {
          throw refuse("A MANI payload's \\u escape is truncated.");
        }
        const hex = text.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          throw refuse("A MANI payload's \\u escape is not four hex digits.");
        }
        value += String.fromCharCode(Number.parseInt(hex, 16));
        i += 5;
        continue;
      }
      throw refuse("A MANI payload's JSON string escape is not recognized.");
    }
    if (unit < 0x20) {
      throw refuse(
        "A MANI payload's JSON string contains a control character.",
      );
    }
    value += String.fromCharCode(unit);
    i += 1;
  }
  throw refuse("A MANI payload's JSON string literal is not closed.");
}

/**
 * Skips one JSON value starting at `start`; returns the index after it.
 *
 * @throws FourError `INVALID_SCENE_GRAPH` when the value is malformed
 */
function skipJsonValue(text: string, start: number): number {
  let i = skipWhitespace(text, start);
  if (i >= text.length) {
    throw refuse("A MANI payload's JSON value is truncated.");
  }
  const first = text.charCodeAt(i);
  if (first === 0x22) {
    return readJsonString(text, i).end;
  }
  if (first === 0x7b) {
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
  if (first === 0x5b) {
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
      if (unit === 0x5b) {
        depth += 1;
        continue;
      }
      if (unit === 0x5d) {
        depth -= 1;
        if (depth === 0) {
          return i + 1;
        }
      }
    }
    throw refuse("A MANI payload's JSON array is not closed.");
  }
  if (
    text.startsWith("true", i) ||
    text.startsWith("false", i) ||
    text.startsWith("null", i)
  ) {
    const literal = text.startsWith("true", i)
      ? "true"
      : text.startsWith("false", i)
        ? "false"
        : "null";
    return i + literal.length;
  }
  throw refuse("A MANI payload's JSON value is not recognized.");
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
    i = skipJsonValue(text, i + 1);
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
