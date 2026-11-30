import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { MAX_SHADER_GRAPH_NODES, ShaderGraphBuilder } from "@fourjs/materials";

const types = new Set(["float", "vec2", "vec3", "vec4"]);
const unary = new Set([
  "abs",
  "acos",
  "asin",
  "atan",
  "ceil",
  "cos",
  "degrees",
  "exp",
  "exp2",
  "floor",
  "fract",
  "length",
  "log",
  "log2",
  "normalize",
  "radians",
  "sign",
  "sin",
  "sqrt",
  "tan",
]);
const samplings = new Set([
  "texture",
  "texture2D",
  "textureLod",
  "textureGrad",
]);
const binary = new Set([
  "cross",
  "distance",
  "dot",
  "max",
  "min",
  "mod",
  "pow",
  "reflect",
  "step",
]);
const infix = new Map([
  ["+", ["add", 1]],
  ["-", ["subtract", 1]],
  ["*", ["multiply", 2]],
  ["/", ["divide", 2]],
]);
const comparisons = new Set(["<", ">", "<=", ">=", "==", "!="]);
const token =
  /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|<=|>=|==|!=|&&|\|\||[<>?:+*/=,;().{}-]/y;

/** Compile trusted GLSL authoring text to a closed, validated native screen-effect graph. */
export function transpileGlsl(source) {
  const lexer = new RegExp(token);
  const builder = new ShaderGraphBuilder("screen");
  const globals = new Map();
  let names = globals;
  const helpers = new Map();
  const active = new Set();
  let calls = 0,
    selections = 0,
    selectionDepth = 0;
  const samplers = new Set();
  let cursor = 0,
    start = 0,
    current;
  function fail(message) {
    const lines = source.slice(0, start).split("\n");
    throw new SyntaxError(
      `GLSL ${lines.length}:${lines.at(-1).length + 1}: ${message}`,
    );
  }
  function advance() {
    if (builder.nodeCount > MAX_SHADER_GRAPH_NODES)
      fail("shader graph expansion limit exceeded");
    while (cursor < source.length) {
      start = cursor;
      lexer.lastIndex = cursor;
      const match = lexer.exec(source);
      if (!match) fail("unsupported token");
      cursor = lexer.lastIndex;
      current = match[0];
      if (!/^\s|^\/\/|^\/\*/.test(current)) return;
    }
    start = cursor;
    current = "";
  }
  function take(value) {
    if (current !== value) return false;
    advance();
    return true;
  }
  function expect(value) {
    if (!take(value)) fail("expected " + value);
  }
  function identifier() {
    if (!/^[A-Za-z_]\w*$/.test(current)) fail("expected an identifier");
    const name = current;
    advance();
    return name;
  }
  function type() {
    if (!types.has(current)) fail("expected float or vector type");
    return identifier();
  }
  function bind(name, value) {
    if (names.has(name) || samplers.has(name))
      fail("duplicate variable " + name);
    names.set(name, value);
  }
  function invoke(name, args) {
    const signature = args.map((arg) => builder.typeOf(arg)).join(",");
    const helper = helpers.get(name).get(signature);
    if (!helper) fail("no matching helper " + name + "(" + signature + ")");
    if (active.has(helper)) fail("recursive helper call: " + name);
    if (++calls > MAX_SHADER_GRAPH_NODES || active.size >= 64)
      fail("helper expansion limit exceeded");
    const resume = start,
      outer = names;
    names = new Map();
    helper.params.forEach(({ name }, i) => names.set(name, args[i]));
    active.add(helper);
    cursor = helper.body;
    advance();
    const value = body();
    if (builder.typeOf(value) !== helper.type)
      fail("return type differs for " + name);
    active.delete(helper);
    names = outer;
    cursor = resume;
    advance();
    return value;
  }
  function call(name, args) {
    if (name === "shade" || name === "mainImage")
      fail("recursive call to shader entry point: " + name);
    if (helpers.has(name)) return invoke(name, args);
    if (types.has(name) && name !== "float") {
      if (args.length === 1 && builder.typeOf(args[0]) === "float")
        args = Array(Number(name[3])).fill(args[0]);
      return builder[name](...args);
    }
    if (unary.has(name) && args.length === 1)
      return builder.unary(name, args[0]);
    if (binary.has(name) && args.length === 2)
      return builder.binary(name, ...args);
    if (name === "mix" && args.length === 3) return builder.mix(...args);
    if (["clamp", "smoothstep"].includes(name) && args.length === 3)
      return builder.ternary(name, ...args);
    fail("unsupported function or argument count: " + name);
  }
  function sample(operation) {
    const name = identifier();
    if (names.has(name) || !samplers.has(name))
      fail("expected declared sampler2D: " + name);
    expect(",");
    const texture = builder.sampler(name, expression());
    let value = texture;
    if (operation === "textureLod") {
      expect(",");
      value = texture.level(expression());
    } else if (operation === "textureGrad") {
      expect(",");
      const dx = expression();
      expect(",");
      value = texture.grad(dx, expression());
    } else if (take(",")) value = texture.bias(expression());
    expect(")");
    return value;
  }
  function atom() {
    let result;
    if (take("-")) return builder.unary("negate", atom());
    if (take("+")) return atom();
    if (take("(")) {
      result = expression();
      expect(")");
    } else if (/^(?:\d|\.\d)/.test(current)) {
      result = builder.constant(Number(current));
      advance();
    } else {
      const name = identifier();
      if (samplings.has(name) && take("(")) result = sample(name);
      else if (take("(")) {
        const args = [];
        if (!take(")")) {
          do {
            args.push(expression());
          } while (take(","));
          expect(")");
        }
        result = call(name, args);
      } else {
        result = names.get(name) ?? globals.get(name);
        if (typeof result === "function") {
          result = result();
          names.set(name, result);
        }
        if (!result) fail("unknown variable " + name);
      }
    }
    while (take(".")) {
      const pattern = identifier();
      if (!/^(?:[xyzw]{1,4}|[rgba]{1,4}|[stpq]{1,4})$/.test(pattern))
        fail("invalid swizzle");
      result = result.swizzle(
        pattern.replace(
          /[rgbastpq]/g,
          (c) => "xyzw"[("rgba".includes(c) ? "rgba" : "stpq").indexOf(c)],
        ),
      );
    }
    return result;
  }
  function arithmetic(minimum = 0) {
    let result = atom();
    while (infix.has(current)) {
      const [op, precedence] = infix.get(current);
      if (precedence < minimum) break;
      advance();
      result = builder.binary(op, result, arithmetic(precedence + 1));
    }
    return result;
  }
  function comparison(left) {
    const op = current;
    if (!comparisons.has(op)) fail("expected scalar comparison");
    advance();
    const right = arithmetic();
    if (builder.typeOf(left) !== "float" || builder.typeOf(right) !== "float")
      fail("comparisons require scalar floats");
    const one = () => builder.constant(1);
    // step(edge,x) returns 1 when x >= edge. All masks are canonical 0 or 1.
    if (op === ">=") return right.step(left);
    if (op === "<=") return left.step(right);
    if (op === "<") return one().subtract(right.step(left));
    if (op === ">") return one().subtract(left.step(right));
    const equal = left.step(right).multiply(right.step(left));
    return op === "==" ? equal : one().subtract(equal);
  }
  function condition(left) {
    function conjunction(first) {
      let value = comparison(first);
      while (take("&&")) value = value.multiply(comparison(arithmetic()));
      return value;
    }
    let value = conjunction(left);
    while (take("||")) value = value.max(conjunction(arithmetic()));
    return value;
  }
  function selection(test, arms) {
    if (++selections > MAX_SHADER_GRAPH_NODES || ++selectionDepth > 64)
      fail("conditional expansion limit exceeded");
    const [yes, no] = arms();
    selectionDepth--;
    return test.choose(yes, no);
  }
  function expression() {
    const left = arithmetic();
    if (!comparisons.has(current)) return left;
    const test = condition(left);
    expect("?");
    return selection(test, () => {
      const yes = expression();
      expect(":");
      return [yes, expression()];
    });
  }
  advance();
  while (take("uniform")) {
    const declared = take("sampler2D") ? "sampler2D" : type();
    const name = identifier();
    expect(";");
    if (declared === "sampler2D") {
      if (names.has(name) || samplers.has(name))
        fail("duplicate variable " + name);
      samplers.add(name);
    } else bind(name, builder.uniform(name, declared));
  }
  // Index signatures before lowering calls so a helper may refer to a later definition.
  let entry;
  while (current) {
    const header = start;
    const resultType = take("void") ? "void" : type();
    const name = identifier();
    expect("(");
    if (name === "shade" || name === "mainImage") {
      if (entry !== undefined) fail("multiple shader entry points");
      entry = header;
      while (current && current !== ")") advance();
      expect(")");
    } else {
      if (resultType === "void") fail("helpers require a return value");
      const params = [];
      if (current !== ")")
        do {
          take("const");
          take("in");
          const declared = type(),
            param = identifier();
          if (params.some((p) => p.name === param))
            fail("duplicate helper parameter " + param);
          params.push({ type: declared, name: param });
        } while (take(","));
      const signature = params.map((p) => p.type).join(",");
      if (!helpers.has(name)) helpers.set(name, new Map());
      const overloads = helpers.get(name);
      if (overloads.has(signature)) fail("duplicate helper " + name);
      expect(")");
      overloads.set(signature, { type: resultType, params, body: start });
    }
    expect("{");
    let depth = 1;
    while (depth) {
      if (!current) fail("unterminated function " + name);
      if (current === "{") depth++;
      if (current === "}") depth--;
      advance();
    }
  }
  if (entry === undefined) fail("missing shader entry point");
  cursor = entry;
  advance();
  names = new Map(globals);
  let output;
  if (take("void")) {
    expect("mainImage");
    expect("(");
    expect("out");
    expect("vec4");
    output = identifier();
    expect(",");
    take("in");
    expect("vec2");
    const coordinate = identifier();
    let resolution;
    const screenSize = () =>
      (resolution ??= builder.uniform("iResolution", "vec2"));
    bind("iResolution", screenSize);
    globals.set("iResolution", screenSize);
    let time;
    const clock = () => (time ??= builder.time());
    bind("iTime", clock);
    globals.set("iTime", clock);
    bind(coordinate, () =>
      builder.binary("multiply", builder.uv(), screenSize()),
    );
    for (const channel of [
      "iChannel0",
      "iChannel1",
      "iChannel2",
      "iChannel3",
    ]) {
      if (names.has(channel)) fail("expected sampler2D for " + channel);
      samplers.add(channel);
    }
    if (names.has(output) || samplers.has(output))
      fail("duplicate variable " + output);
  } else {
    expect("vec4");
    expect("shade");
    expect("(");
    expect("vec2");
    bind(identifier(), builder.uv());
  }
  expect(")");
  builder.output.color = body(output);
  return builder.graph();

  function body(output) {
    const returns = [];
    let slots = new Map();
    let writes = new Map();
    function assign(slot, value) {
      if (!slot.mutable) fail("assignment to read-only variable " + slot.name);
      if (builder.typeOf(value) !== slot.type)
        fail("assignment type differs for " + slot.name);
      names.set(slot.name, value);
      writes.set(slot, value);
    }
    function scoped(test) {
      const outerNames = names,
        outerSlots = slots,
        outerWrites = writes;
      names = new Map(names);
      slots = new Map(slots);
      writes = new Map();
      const continues =
        current === "{" ? block(test, new Set()) : statement(test, new Set());
      const result = { continues, writes };
      names = outerNames;
      slots = outerSlots;
      writes = outerWrites;
      return result;
    }
    function conditional(guard) {
      expect("(");
      const test = condition(arithmetic());
      expect(")");
      if (++selections > MAX_SHADER_GRAPH_NODES || ++selectionDepth > 64)
        fail("conditional expansion limit exceeded");
      // Keep original statement order for early returns. Compute path masks only
      // when a branch actually returns a value.
      const guarded = (positive) => () => {
        const mask = positive ? test : test.choose(0, 1);
        return guard ? guard().multiply(mask) : mask;
      };
      const yes = scoped(guarded(true));
      const no = take("else")
        ? scoped(guarded(false))
        : { continues: true, writes: new Map() };
      selectionDepth--;
      // A path that has returned cannot affect variables used by later statements.
      for (const slot of new Set([...yes.writes.keys(), ...no.writes.keys()])) {
        if (slots.get(slot.name) !== slot || (!yes.continues && !no.continues))
          continue;
        const before = names.get(slot.name);
        const a = yes.writes.get(slot) ?? before,
          b = no.writes.get(slot) ?? before;
        const merged = !yes.continues
          ? b
          : !no.continues || a === b
            ? a
            : test.choose(a, b);
        assign(slot, merged);
      }
      return yes.continues || no.continues;
    }
    function statement(guard, declaredHere) {
      if (take("if")) return conditional(guard);
      const immutable = take("const");
      if (immutable || types.has(current)) {
        const declared = type(),
          name = identifier();
        expect("=");
        const value = expression();
        expect(";");
        if (builder.typeOf(value) !== declared)
          fail("initializer type differs for " + name);
        if (declaredHere.has(name) || samplers.has(name))
          fail("duplicate variable " + name);
        declaredHere.add(name);
        slots.set(name, { name, type: declared, mutable: !immutable });
        names.set(name, value);
        return true;
      }
      if (current === (output ?? "return")) {
        advance();
        if (output) expect("=");
        const value = expression();
        expect(";");
        if (output && take("return")) expect(";");
        returns.push({ mask: guard?.(), value });
        return false;
      }
      const name = identifier(),
        slot = slots.get(name);
      if (!slot) fail("assignment requires an initialized local: " + name);
      expect("=");
      const value = expression();
      expect(";");
      assign(slot, value);
      return true;
    }
    function block(guard, declaredHere) {
      expect("{");
      let continues = true;
      while (current !== "}") {
        if (!continues) fail("unreachable statement");
        continues = statement(guard, declaredHere);
      }
      expect("}");
      return continues;
    }
    if (block(undefined, new Set(names.keys())))
      fail("all paths must produce an output");
    let value = returns.pop().value;
    for (const entry of returns.reverse())
      value = entry.mask.choose(entry.value, value);
    return value;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv.length !== 3)
    throw new Error("Usage: node tools/transpile-glsl.mjs input.glsl");
  console.log(
    JSON.stringify(
      transpileGlsl(readFileSync(process.argv[2], "utf8")),
      null,
      2,
    ),
  );
}
