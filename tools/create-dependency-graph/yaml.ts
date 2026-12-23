/**
 * The YAML that the generator needs: writing plain data, and reading the
 * `packages` list of a pnpm-workspace.yaml. The standalone build runs in Node,
 * so this file cannot use Bun's parser.
 */

/**
 * Text that a YAML 1.1 or 1.2 reader could take for a number, date, boolean,
 * null, merge key or document end.
 */
const AMBIGUOUS =
  /^(?:~|null|true|false|yes|no|on|off|y|n|<<|\.\.\.(?:\s.*)?|[-+]?(?:0[box][\da-f_]*|[\d_]*\.?[\d_]*(?:e[-+]?\d*)?|\.inf|\.nan|\d[\d_]*(?::\d+)+(?:\.\d*)?)|\d{4}-\d.*)$/i;

/** A first character that starts other syntax, or an edge that would be trimmed. */
const UNSAFE_EDGE = /^[\s\-?:,[\]{}#&*!|=>'"%@`]|[\s:]$/;

/** A mapping separator, a comment, or a character that needs an escape. */
const UNSAFE_INSIDE =
  /:\s|\s#|[^\x20-\x7e\xa1-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]|[\u2028\u2029\ufeff]/u;

function writeString(text: string): string {
  if (
    text !== "" &&
    !AMBIGUOUS.test(text) &&
    !UNSAFE_EDGE.test(text) &&
    !UNSAFE_INSIDE.test(text)
  )
    return text;
  // JSON escapes are valid in a double-quoted scalar. JSON leaves these raw.
  return JSON.stringify(text).replace(
    /[\x7f-\xa0\u2028\u2029\ufeff\ufffe\uffff]/g,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

function writeScalar(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return writeString(value);
  if (typeof value === "boolean" || Number.isFinite(value))
    return String(value);
  throw new TypeError(`Cannot write ${String(value)} as YAML`);
}

/** The lines of one value, indented relative to its own first line. */
function writeLines(value: unknown): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return ["[]"];
    return value.flatMap((item) =>
      writeLines(item).map((line, i) => (i === 0 ? "- " : "  ") + line),
    );
  }
  if (typeof value !== "object" || value === null) return [writeScalar(value)];
  const entries = Object.entries(value).filter(
    ([, item]) => item !== undefined,
  );
  if (entries.length === 0) return ["{}"];
  return entries.flatMap(([key, item]) => {
    const name = writeString(key);
    // A reader looks this far for the colon after a key.
    if (name.length > 1024)
      throw new RangeError("YAML keys are limited to 1024 characters");
    const lines = writeLines(item);
    const nested =
      typeof item === "object" && item !== null && Object.keys(item).length > 0;
    return nested
      ? [name + ":", ...lines.map((line) => "  " + line)]
      : [name + ": " + lines[0]];
  });
}

/**
 * Write JSON-like data as block YAML. Undefined properties are left out, as in
 * JSON.stringify; other values that JSON cannot hold throw.
 */
export function stringifyYaml(value: unknown): string {
  return writeLines(value).join("\n") + "\n";
}

/** Tokens of a list: dash, bracket or comma, double-quoted, single-quoted, plain. */
const LIST_START = String.raw`\s+|#.*|(-)(?=\s|$)|([[\],])|"((?:[^"\\\n]|\\.)*)"|'((?:[^'\n]|'')*)'|`;
const BLOCK_LIST = new RegExp(
  LIST_START +
    String.raw`((?![-?:](?:\s|$)|[,[\]{}#&*!|>%@${"`"}])\S(?:(?!:(?:\s|$)|\s+(?:#|$)).)*)`,
  "my",
);
const FLOW_LIST = new RegExp(
  LIST_START +
    String.raw`((?![-?:](?:\s|$)|[{}#&*!|>%@${"`"}])\S(?:(?!:(?:\s|$)|\s+(?:#|$)|\s*[,[\]{}]).)*)`,
  "my",
);

/**
 * Read the `packages` globs of a pnpm-workspace.yaml: a block or flow list of
 * plain or quoted strings. Any other form throws instead of losing a package.
 */
export function readPnpmPackages(text: string): string[] {
  const list =
    /^(?:packages|"packages"|'packages')[ \t]*:(?=\s|$)(.*(?:\r?\n(?:[\s#\]-].*)?)*)/m.exec(
      text,
    )?.[1];
  if (list === undefined) return [];
  const token = /^(?:\s|#.*$)*\[/m.test(list) ? FLOW_LIST : BLOCK_LIST;
  const found: string[] = [];
  let shape = "";
  token.lastIndex = 0;
  while (token.lastIndex < list.length) {
    const match = token.exec(list);
    if (!match) {
      shape = "?";
      break;
    }
    const [, dash, symbol, double, single, plain] = match;
    const value =
      double !== undefined
        ? (JSON.parse(`"${double}"`) as string)
        : (single?.replace(/''/g, "'") ?? plain);
    shape += dash ?? symbol ?? (value === undefined ? "" : "s");
    if (value !== undefined) found.push(value);
  }
  if (!/^(?:(?:-s)*|\[(?:s(?:,s)*,?)?\])$/.test(shape))
    throw new SyntaxError(
      "Cannot read the packages list of pnpm-workspace.yaml. Write one string per line.",
    );
  return found;
}
