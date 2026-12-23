// Read YAML in repository tools and their tests with Bun's own parser. Node test
// files run the bun executable, so they need no YAML package.
import { execFileSync } from "node:child_process";

const blockScalar = /^(?:[&!]\S*\s+)*[|>][-+\d]*\s*(?:#.*)?$/;
const mappingKey =
  /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s"'#&*!|>%@`[\]{},].*?))\s*:(?:\s+(.*))?$/;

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
    const match = mappingKey.exec(rest);
    if (blockScalar.test(match ? (match[4] ?? "") : rest))
      scalar = match ? column : owner;
    if (!match) continue;
    while (open.at(-1)?.column > column) open.pop();
    if (open.at(-1)?.column !== column) open.push({ column, keys: new Set() });
    const { keys } = open.at(-1);
    const key = match[1] ?? match[2] ?? match[3];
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
