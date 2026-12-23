// Read YAML in repository tools and their tests with Bun's own parser. Node test
// files run the bun executable, so they need no YAML package.
import { execFileSync } from "node:child_process";

const blockScalar = /^(?:[&!]\S*\s+)*[|>][-+\d]*\s*(?:#.*)?$/;
const quotedKey = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)')\s*:(?:\s+(.*))?$/;
const plainKeyStart = /^[^\s"'#&*!|>%@`[\]{},]/;

/**
 * Split `key: value` at the first colon that ends the line or precedes white space.
 * Scans once, so a long line costs time in proportion to its length.
 * @param {string} rest One line without its indentation and list dashes.
 * @returns {{ key: string, value: string | undefined } | null}
 */
export function mappingEntry(rest) {
  const quoted = quotedKey.exec(rest);
  if (quoted) return { key: quoted[1] ?? quoted[2], value: quoted[3] };
  if (!plainKeyStart.test(rest) || /[\r\u2028\u2029]/.test(rest)) return null;
  for (
    let colon = rest.indexOf(":", 1);
    colon >= 0;
    colon = rest.indexOf(":", colon + 1)
  ) {
    const last = colon === rest.length - 1;
    if (!last && !/\s/.test(rest[colon + 1])) continue;
    return {
      key: rest.slice(0, colon).trimEnd(),
      value: last ? undefined : rest.slice(colon + 1).trimStart(),
    };
  }
  return null;
}

/** Bun keeps the last of two equal keys, but GitHub rejects the file. */
function rejectDuplicateKeys(text) {
  const open = [];
  let scalar = Infinity;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    let rest = line.trimStart();
    let column = line.length - rest.length;
    if (!rest || column > scalar) continue;
    scalar = Infinity;
    if (rest.startsWith("#")) continue;
    let owner = column;
    for (let dash; (dash = /^-\s+/.exec(rest)?.[0]);) {
      while (open.at(-1)?.column > column) open.pop();
      owner = column;
      column += dash.length;
      rest = rest.slice(dash.length);
    }
    const match = mappingEntry(rest);
    if (blockScalar.test(match ? (match.value ?? "") : rest))
      scalar = match ? column : owner;
    if (!match) continue;
    while (open.at(-1)?.column > column) open.pop();
    if (open.at(-1)?.column !== column) open.push({ column, keys: new Set() });
    const { keys } = open.at(-1);
    const { key } = match;
    if (keys.has(key))
      throw new SyntaxError(
        `Duplicate YAML key ${key} on line ${String(index + 1)}`,
      );
    keys.add(key);
  }
}

/**
 * Parse one YAML 1.2 document of plain data.
 * @param {string} text
 * @returns {any}
 */
export function parseYaml(text) {
  rejectDuplicateKeys(text);
  if (globalThis.Bun) return Bun.YAML.parse(text);
  const program =
    "process.stdout.write(JSON.stringify(Bun.YAML.parse(await Bun.stdin.text())))";
  return JSON.parse(
    execFileSync("bun", ["-e", program], {
      input: text,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
    }),
  );
}
