// Evaluate GitHub Actions expressions in tests of the workflow files.
// https://docs.github.com/actions/reference/workflows-and-actions/expressions
//
// Supported: null, booleans, decimal numbers, strings, ==, !=, <, <=, >, >=, !,
// &&, ||, parentheses, property and index access, contains() and startsWith().
// A test supplies other functions, such as always(), itself. Anything else
// throws, even in a branch that is not reached, so no expression is misread.

const tokenPattern =
  /\s+|(?<string>'(?:[^']|'')*')|(?<number>-?\d+(?:\.\d+)?(?![\w.]))|(?<name>[A-Za-z_][\w-]*)|(?<symbol>[=!<>]=|&&|\|\||[!<>()[\],.])/y;

function tokenize(source) {
  const tokens = [];
  tokenPattern.lastIndex = 0;
  while (tokenPattern.lastIndex < source.length) {
    const at = tokenPattern.lastIndex;
    const match = tokenPattern.exec(source);
    if (!match)
      throw new SyntaxError(
        `Unsupported expression syntax at ${at + 1}: ${source}`,
      );
    const [kind, text] =
      Object.entries(match.groups).find(([, value]) => value !== undefined) ??
      [];
    if (kind) tokens.push({ kind, text });
  }
  return tokens;
}

const isObject = (value) => typeof value === "object" && value !== null;

/** Objects and arrays have no number; null is 0 and unreadable text is NaN. */
const toNumber = (value) => (isObject(value) ? NaN : Number(value));

const toText = (value) =>
  value === null
    ? ""
    : typeof value === "number"
      ? String(Number(value.toFixed(15)))
      : String(value);

// GitHub ignores case but keeps the dotless i apart from i and I.
const foldCase = (text) => text.replace(/[^ı]+/g, (part) => part.toUpperCase());

function equals(left, right) {
  if (typeof left === "string" && typeof right === "string")
    return foldCase(left) === foldCase(right);
  if (isObject(left) || isObject(right)) return left === right;
  return toNumber(left) === toNumber(right);
}

function isLess(left, right) {
  if (typeof left === "string" && typeof right === "string")
    return foldCase(left) < foldCase(right);
  return toNumber(left) < toNumber(right);
}

const comparisons = {
  "==": equals,
  "!=": (left, right) => !equals(left, right),
  "<": isLess,
  "<=": (left, right) => equals(left, right) || isLess(left, right),
  ">": (left, right) => isLess(right, left),
  ">=": (left, right) => equals(left, right) || isLess(right, left),
};

function member(target, key) {
  if (!isObject(target) || isObject(key)) return null;
  if (Array.isArray(target)) {
    const index = toNumber(key);
    return (index >= 0 ? target[Math.floor(index)] : undefined) ?? null;
  }
  const name = toText(key).toLowerCase();
  const found = Object.keys(target).find((own) => own.toLowerCase() === name);
  return found === undefined ? null : (target[found] ?? null);
}

const builtIns = {
  contains(search, item) {
    if (Array.isArray(search))
      return search.some((entry) => equals(entry ?? null, item));
    if (isObject(search) || isObject(item)) return false;
    return toText(search).toLowerCase().includes(toText(item).toLowerCase());
  },
  startsWith(text, prefix) {
    if (isObject(text) || isObject(prefix)) return false;
    return foldCase(toText(text)).startsWith(foldCase(toText(prefix)));
  },
};

/** Look up a name without regard to case. */
function named(table, name) {
  return Object.entries(table).find(
    ([own]) => own.toLowerCase() === name.toLowerCase(),
  );
}

/**
 * Evaluate one expression, with or without its `${{ }}` wrapper.
 * @param {string} source
 * @param {Record<string, unknown>} [contexts] JSON data such as `{ github: {...} }`
 * @param {Record<string, (...args: unknown[]) => unknown>} [functions]
 *   Extra functions. Each takes exactly the arguments it declares.
 * @returns {unknown} A missing property is null.
 */
export function evaluateExpression(source, contexts = {}, functions = {}) {
  const text = source.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, "$1");
  const tokens = tokenize(text);
  let at = 0;

  const fail = () => {
    const found = tokens[at] ? `'${tokens[at].text}'` : "end";
    throw new SyntaxError(`Unexpected ${found} in expression: ${text}`);
  };
  const take = (...symbols) => {
    const token = tokens[at];
    if (token?.kind !== "symbol" || !symbols.includes(token.text)) return;
    at++;
    return token.text;
  };
  const expect = (symbol) => take(symbol) ?? fail();

  // Each parser returns a function, so && and || can skip their right side.
  function or() {
    let left = and();
    while (take("||")) {
      const [first, second] = [left, and()];
      left = () => first() || second();
    }
    return left;
  }
  function and() {
    let left = equality();
    while (take("&&")) {
      const [first, second] = [left, equality()];
      left = () => first() && second();
    }
    return left;
  }
  // <, <=, > and >= bind tighter than == and !=.
  const equality = () => compare(relation, "==", "!=");
  const relation = () => compare(unary, "<", "<=", ">", ">=");
  function compare(operand, ...operators) {
    let left = operand();
    for (let operator; (operator = take(...operators));) {
      const [first, second, test] = [left, operand(), comparisons[operator]];
      left = () => test(first(), second());
    }
    return left;
  }
  function unary() {
    if (!take("!")) return access();
    const operand = unary();
    return () => !operand();
  }
  function access() {
    const token = tokens[at++] ?? fail();
    if (token.kind === "string") {
      const value = token.text.slice(1, -1).replaceAll("''", "'");
      return () => value;
    }
    if (token.kind === "number") return () => Number(token.text);
    let target;
    if (token.text === "(") {
      target = or();
      expect(")");
    } else if (token.kind === "name") {
      const literals = { null: null, true: true, false: false };
      if (Object.hasOwn(literals, token.text))
        return () => literals[token.text];
      target = take("(") ? call(token.text) : context(token.text);
    } else {
      at--;
      fail();
    }
    for (;;) {
      const owner = target;
      if (take("[")) {
        const key = or();
        expect("]");
        target = () => member(owner(), key());
      } else if (take(".")) {
        const property = tokens[at++];
        if (property?.kind !== "name") {
          at--;
          fail();
        }
        target = () => member(owner(), property.text);
      } else return target;
    }
  }
  function context(name) {
    const entry = named(contexts, name);
    if (!entry) throw new ReferenceError(`Unknown context '${name}': ${text}`);
    return () => entry[1] ?? null;
  }
  function call(name) {
    const run = named({ ...builtIns, ...functions }, name)?.[1];
    if (!run) throw new ReferenceError(`Unknown function '${name}': ${text}`);
    const args = [];
    if (!take(")")) {
      do args.push(or());
      while (take(","));
      expect(")");
    }
    if (args.length !== run.length)
      throw new TypeError(
        `${name}() takes ${run.length} arguments, not ${args.length}: ${text}`,
      );
    return () => run(...args.map((argument) => argument())) ?? null;
  }

  const evaluate = or();
  if (at < tokens.length) fail();
  return evaluate();
}
