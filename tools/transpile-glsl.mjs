import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { emitTslModule } from "./glsl-tsl-module.mjs";
import { MAX_SHADER_GRAPH_NODES, ShaderGraphBuilder } from "@fourjs/materials";

const types = new Set(["float", "vec2", "vec3", "vec4"]);
const unary = new Set([
  "abs",
  "acos",
  "asin",
  "atan",
  "sinh",
  "cosh",
  "tanh",
  "asinh",
  "acosh",
  "atanh",
  "ceil",
  "cos",
  "degrees",
  "dFdx",
  "dFdy",
  "fwidth",
  "exp",
  "exp2",
  "floor",
  "fract",
  "length",
  "log",
  "log2",
  "normalize",
  "radians",
  "round",
  "trunc",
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
  /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|\+\+|--|[+*/-]=|<=|>=|==|!=|&&|\|\||[<>?:+*/=,;().{}-]/y;

/** Compile trusted GLSL authoring text to a closed, validated native screen-effect graph. */
export function transpileGlsl(source) {
  const lexer = new RegExp(token);
  const builder = new ShaderGraphBuilder("screen");
  const globals = new Map();
  const integers = new Map();
  let iterations = 0,
    loopDepth = 0;
  let names = globals;
  const helpers = new Map();
  const active = new Set();
  const assignments = [];
  let calls = 0,
    selections = 0,
    selectionDepth = 0;
  /** Lanes that may commit side effects while parsing the current subexpression. */
  let effectMask;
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
    if (names.has(name) || samplers.has(name) || integers.has(name))
      fail("duplicate variable " + name);
    names.set(name, value);
  }
  function readValue(name) {
    const value = names.has(name) ? names.get(name) : globals.get(name);
    if (typeof value !== "function") return value;
    const resolved = value();
    names.set(name, resolved);
    return resolved;
  }
  function zeroOf(declared) {
    return declared === "float"
      ? builder.constant(0)
      : builder[declared](
          ...Array.from({ length: Number(declared[3]) }, () =>
            builder.constant(0),
          ),
        );
  }
  function invoke(name, args, targets = [], statement = false) {
    const signature = args
      .map((arg, i) =>
        arg === undefined && targets[i] ? targets[i].type : builder.typeOf(arg),
      )
      .join(",");
    const helper = helpers.get(name).get(signature);
    if (!helper) fail("no matching helper " + name + "(" + signature + ")");
    if (active.has(helper)) fail("recursive helper call: " + name);
    if (++calls > MAX_SHADER_GRAPH_NODES || active.size >= 64)
      fail("helper expansion limit exceeded");
    const resume = start,
      outer = names;
    names = new Map();
    helper.params.forEach((param, i) => {
      if (param.out !== "out" && args[i] === undefined)
        fail(
          "argument for " +
            (param.out ?? "in") +
            " parameter " +
            param.name +
            " must be initialized",
        );
      // An out parameter starts at zero of its type; the body must write it.
      names.set(param.name, param.out === "out" ? zeroOf(param.type) : args[i]);
    });
    active.add(helper);
    cursor = helper.body;
    advance();
    const lowered = body(undefined, helper.params, helper.type === "void");
    if (helper.type !== "void" && builder.typeOf(lowered.value) !== helper.type)
      fail("return type differs for " + name);
    if (helper.type === "void" && !statement)
      fail("void helper " + name + " cannot be used as a value");
    active.delete(helper);
    names = outer;
    // Output parameters become writes to the caller's variables after the body.
    helper.params.forEach((param, i) => {
      if (!param.out) return;
      const target = targets[i];
      if (!target)
        fail(
          "output parameter " +
            param.name +
            " of " +
            name +
            " requires an assignable variable",
        );
      assignments
        .at(-1)
        .assign(target.name, target.pattern, lowered.outs.get(param.name));
    });
    cursor = resume;
    advance();
    return lowered.value;
  }
  function call(name, args, targets = [], statement = false) {
    if (name === "shade" || name === "mainImage")
      fail("recursive call to shader entry point: " + name);
    if (helpers.has(name)) return invoke(name, args, targets, statement);
    if (
      name === "float" &&
      args.length === 1 &&
      builder.typeOf(args[0]) === "float"
    )
      return args[0];
    if (types.has(name) && name !== "float") {
      if (args.length === 1 && builder.typeOf(args[0]) === "float")
        args = Array(Number(name[3])).fill(args[0]);
      return builder[name](...args);
    }
    if (unary.has(name) && args.length === 1)
      return builder.unary(name, args[0]);
    if (name === "inversesqrt" && args.length === 1)
      return args[0].inverseSqrt();
    if (name === "atan" && args.length === 2) return args[0].atan2(args[1]);
    if ((name === "faceforward" || name === "refract") && args.length === 3) {
      // WGSL geometric builtins require vector operands; extend GLSL scalars along X.
      const scalar = builder.typeOf(args[0]) === "float";
      const geometric = (arg) => (scalar ? builder.vec2(arg, 0) : arg);
      const a = geometric(args[0]),
        b = geometric(args[1]);
      const result =
        name === "faceforward"
          ? a.faceForward(b, geometric(args[2]))
          : a.refract(b, args[2]);
      return scalar ? result.swizzle("x") : result;
    }
    if (binary.has(name) && args.length === 2)
      return builder.binary(name, ...args);
    if (name === "mix" && args.length === 3) return builder.mix(...args);
    if (["clamp", "smoothstep"].includes(name) && args.length === 3)
      return builder.ternary(name, ...args);
    fail("unsupported function or argument count: " + name);
  }
  // A call argument that is a bare variable (with an optional swizzle) can also
  // receive an output parameter write; anything else is a plain value.
  function lvalueTarget() {
    if (!/^[A-Za-z_]\w*$/.test(current)) return undefined;
    const name = current;
    const declared = assignments.at(-1)?.typeOf(name);
    if (!declared || !names.has(name)) return undefined;
    const mark = start;
    advance();
    let pattern;
    if (take(".")) {
      try {
        pattern = swizzlePattern();
      } catch {
        cursor = mark;
        advance();
        return undefined;
      }
    }
    if (current !== "," && current !== ")") {
      cursor = mark;
      advance();
      return undefined;
    }
    return {
      name,
      pattern,
      type:
        pattern === undefined
          ? declared
          : pattern.length === 1
            ? "float"
            : "vec" + pattern.length,
    };
  }
  function parseCallArgs() {
    const args = [],
      targets = [];
    if (!take(")")) {
      do {
        const target = lvalueTarget();
        targets.push(target);
        if (!target) {
          args.push(expression());
          continue;
        }
        const value = readValue(target.name);
        args.push(
          value === undefined || target.pattern === undefined
            ? value
            : value.swizzle(target.pattern),
        );
      } while (take(","));
      expect(")");
    }
    return { args, targets };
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
      if (name === "float" && current === "(") {
        const opening = start;
        advance();
        const integer = names.get(current) ?? integers.get(current);
        if (typeof integer === "number") {
          advance();
          expect(")");
          result = builder.constant(integer);
        } else {
          cursor = opening;
          advance();
          expect("(");
          result = call(name, [expression()]);
          expect(")");
        }
      } else if (samplings.has(name) && take("(")) result = sample(name);
      else if (take("(")) {
        const { args, targets } = parseCallArgs();
        result = call(name, args, targets);
      } else {
        result = readValue(name);
        if (
          typeof result === "number" ||
          (integers.has(name) && result === undefined)
        )
          fail("convert integer to float explicitly: " + name);
        if (!result) fail("unknown variable " + name);
      }
    }
    while (take(".")) result = result.swizzle(swizzlePattern());
    return result;
  }
  function swizzlePattern() {
    const pattern = identifier();
    if (!/^(?:[xyzw]{1,4}|[rgba]{1,4}|[stpq]{1,4})$/.test(pattern))
      fail("invalid swizzle");
    return pattern.replace(
      /[rgbastpq]/g,
      (c) => "xyzw"[("rgba".includes(c) ? "rgba" : "stpq").indexOf(c)],
    );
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
      while (take("&&")) {
        const saved = effectMask;
        effectMask = saved ? saved.multiply(value) : value;
        value = value.multiply(comparison(arithmetic()));
        effectMask = saved;
      }
      return value;
    }
    let value = conjunction(left);
    while (take("||")) {
      const saved = effectMask;
      const inactive = value.choose(0, 1);
      effectMask = saved ? saved.multiply(inactive) : inactive;
      value = value.max(conjunction(arithmetic()));
      effectMask = saved;
    }
    return value;
  }
  function selection(test) {
    if (++selections > MAX_SHADER_GRAPH_NODES || ++selectionDepth > 64)
      fail("conditional expansion limit exceeded");
    const saved = effectMask;
    effectMask = saved ? saved.multiply(test) : test;
    const yes = expression();
    effectMask = saved ? saved.multiply(test.choose(0, 1)) : test.choose(0, 1);
    expect(":");
    const no = expression();
    effectMask = saved;
    selectionDepth--;
    return test.choose(yes, no);
  }
  function expression() {
    const left = arithmetic();
    if (!comparisons.has(current)) return left;
    const test = condition(left);
    expect("?");
    return selection(test);
  }
  advance();
  function staticLoopInteger(spelling, allowFloat) {
    return (
      integers.get(spelling) ??
      ((allowFloat ? /^\d+(?:\.0*)?$/ : /^\d+$/).test(spelling)
        ? Number(spelling)
        : undefined)
    );
  }
  function loopInteger(allowFloat = false) {
    const negative = take("-");
    if (names.has(current)) fail("loop bounds require unshadowed constants");
    const value = staticLoopInteger(current, allowFloat);
    if (!Number.isSafeInteger(value) || Math.abs(value) > 16777216)
      fail("expected exactly representable constant loop bound");
    advance();
    return negative ? -value : value;
  }
  // Prove a finite expansion bound without interpreting the dynamic operand.
  // The ordinary expression parser still validates both arguments on the first iteration.
  function cappedLoopEnd(method, counter) {
    if (helpers.has(method))
      fail("a capped loop requires the builtin " + method);
    expect(method);
    expect("(");
    const caps = [];
    for (const delimiter of [",", ")"]) {
      let depth = 0;
      let pieces = [];
      while (current && (depth || current !== delimiter)) {
        if (current === "(") depth++;
        if (current === ")") {
          if (depth === 0) fail("invalid capped loop bound");
          depth--;
        }
        pieces.push(current);
        advance();
      }
      expect(delimiter);
      if (pieces[0] === "float" && pieces[1] === "(" && pieces.at(-1) === ")")
        pieces = pieces.slice(2, -1);
      const negative = pieces[0] === "-";
      if (negative) pieces = pieces.slice(1);
      const [spelling] = pieces;
      if (pieces.length === 1 && spelling !== counter && !names.has(spelling)) {
        const cap = staticLoopInteger(spelling, true);
        if (Number.isSafeInteger(cap) && Math.abs(cap) <= 16777216)
          caps.push(negative ? -cap : cap);
      }
    }
    if (!caps.length)
      fail("capped loop needs an exactly representable constant bound");
    if (current !== ";" && current !== "&&")
      fail("min or max must be the complete loop bound");
    return method === "min" ? Math.min(...caps) : Math.max(...caps);
  }
  while (current === "uniform" || current === "const") {
    if (take("const")) {
      expect("int");
      const name = identifier();
      if (integers.has(name) || names.has(name) || samplers.has(name))
        fail("duplicate variable " + name);
      expect("=");
      integers.set(name, loopInteger());
      expect(";");
      continue;
    }
    expect("uniform");
    const declared = take("sampler2D") ? "sampler2D" : type();
    const name = identifier();
    expect(";");
    if (declared === "sampler2D") {
      if (names.has(name) || samplers.has(name) || integers.has(name))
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
      const params = [];
      if (current !== ")")
        do {
          const immutable = take("const");
          let qualifier = "in";
          if (take("out")) qualifier = "out";
          else if (take("inout")) qualifier = "inout";
          else take("in");
          if (immutable && qualifier !== "in")
            fail("const requires an in parameter");
          const declared = type(),
            param = identifier();
          if (params.some((p) => p.name === param))
            fail("duplicate helper parameter " + param);
          params.push({
            type: declared,
            name: param,
            mutable: !immutable,
            out: qualifier === "in" ? undefined : qualifier,
          });
        } while (take(","));
      if (resultType === "void" && !params.some((p) => p.out))
        fail("void helper requires an output parameter");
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
  let output, coordinate, mutable;
  if (take("void")) {
    expect("mainImage");
    expect("(");
    expect("out");
    expect("vec4");
    output = identifier();
    expect(",");
    mutable = !take("const");
    take("in");
    expect("vec2");
    coordinate = identifier();
    let resolution;
    const screenSize = () =>
      (resolution ??= builder.uniform("iResolution", "vec2"));
    bind("iResolution", screenSize);
    globals.set("iResolution", screenSize);
    let time;
    const clock = () => (time ??= builder.time());
    bind("iTime", clock);
    globals.set("iTime", clock);
    for (const channel of [
      "iChannel0",
      "iChannel1",
      "iChannel2",
      "iChannel3",
    ]) {
      if (names.has(channel)) fail("expected sampler2D for " + channel);
      samplers.add(channel);
    }
    if (output === coordinate) fail("duplicate entry parameter " + output);
    names.set(coordinate, () =>
      builder.binary("multiply", builder.uv(), screenSize()),
    );
  } else {
    expect("vec4");
    expect("shade");
    expect("(");
    mutable = !take("const");
    take("in");
    expect("vec2");
    coordinate = identifier();
    names.set(coordinate, builder.uv());
  }
  expect(")");
  builder.output.color = body(output, [
    { name: coordinate, type: "vec2", mutable },
  ]).value;
  return builder.graph();

  function body(output, params = [], voidReturn = false) {
    const returns = [];
    const outputs = params.filter((param) => param.out);
    // Keep a slot-keyed copy across blocks that shadow an output parameter.
    for (const param of outputs) names.set(param, names.get(param.name));
    const snapshot = () =>
      new Map(outputs.map((param) => [param.name, names.get(param)]));
    let slots = new Map(params.map((param) => [param.name, param]));
    let writes = new Map();
    const outputValue = Symbol("function output");
    const outputSlot = { name: output, type: "vec4", mutable: true };
    if (output) {
      slots.set(output, outputSlot);
      names.set(output, undefined);
    }
    // Call arguments and out-parameter writes land in the innermost active
    // function body, which owns the visible slots and their write merging.
    assignments.push({
      typeOf: (name) => slots.get(name)?.type,
      assign: (name, pattern, value) => {
        const slot = slots.get(name);
        if (!slot) fail("assignment requires an initialized local: " + name);
        const before = readValue(name);
        if (pattern !== undefined || effectMask) {
          if (before === undefined)
            fail("variable used before assignment: " + name);
        }
        if (effectMask) {
          if (pattern !== undefined) {
            try {
              value = before.withComponents(
                pattern,
                effectMask.choose(value, before.swizzle(pattern)),
              );
            } catch (error) {
              if (!(error instanceof RangeError)) throw error;
              fail(error.message);
            }
          } else value = effectMask.choose(value, before);
        } else if (pattern !== undefined) {
          try {
            value = before.withComponents(pattern, value);
          } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            fail(error.message);
          }
        }
        assign(slot, value);
      },
    });
    const loops = [];
    const enabled = 1;
    let disabled;
    function executionMask() {
      let mask;
      for (const loop of loops) {
        const value = names.get(loop.iteration.name);
        if (value === enabled) continue;
        if (value === disabled) return disabled;
        mask = mask ? mask.multiply(value) : value;
      }
      return mask;
    }
    function store(slot, value) {
      names.set(slot.name, value);
      writes.set(slot, value);
      if (slot === outputSlot) names.set(outputValue, value);
      if (slot.out) names.set(slot, value);
    }
    function assign(slot, value) {
      if (!slot.mutable) fail("assignment to read-only variable " + slot.name);
      if (builder.typeOf(value) !== slot.type)
        fail("assignment type differs for " + slot.name);
      const mask = executionMask();
      if (mask !== undefined && mask === disabled) return;
      const before = mask && readValue(slot.name);
      // A masked write cannot initialize an output for the inactive lanes.
      store(slot, mask ? before && mask.choose(value, before) : value);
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
        const before = readValue(slot.name);
        const a = yes.writes.has(slot) ? yes.writes.get(slot) : before,
          b = no.writes.has(slot) ? no.writes.get(slot) : before;
        const merged = !yes.continues
          ? b
          : !no.continues || a === b
            ? a
            : a && b && test.choose(a, b);
        store(slot, merged);
      }
      return yes.continues || no.continues;
    }
    function unroll(guard) {
      expect("(");
      const integer = take("int");
      if (!integer) expect("float");
      const counter = identifier();
      expect("=");
      const first = loopInteger(!integer);
      expect(";");
      const testStart = start;
      expect(counter);
      const op = current;
      if (!["<", "<=", ">", ">="].includes(op))
        fail("expected fixed loop comparison");
      advance();
      const increasing = op === "<" || op === "<=";
      const method = increasing ? "min" : "max";
      const capped = !integer && current === method;
      const end = capped
        ? cappedLoopEnd(method, counter)
        : loopInteger(!integer);
      // Dynamic bounds and trailing guards must see the current counter and locals.
      const extraCondition = capped
        ? testStart
        : take("&&")
          ? start
          : undefined;
      const distance = (end - first) * (increasing ? 1 : -1);
      const enters = distance > 0 || (distance === 0 && op.endsWith("="));
      let boundWrites = false;
      function loopCondition(value) {
        const outer = names,
          outerWrites = writes,
          saved = effectMask;
        names = new Map(outer);
        writes = new Map();
        names.set(counter, integer ? value : builder.constant(value));
        cursor = extraCondition;
        advance();
        let predicate = comparison(arithmetic());
        if (capped && writes.size) boundWrites = true;
        while (take("&&")) {
          effectMask = saved ? saved.multiply(predicate) : predicate;
          predicate = predicate.multiply(comparison(arithmetic()));
        }
        effectMask = saved;
        const changes = writes;
        writes = outerWrites;
        names = outer;
        // A fixed bound short-circuits its trailing guards on a zero-trip loop.
        if (capped || enters)
          for (const [slot, result] of changes) store(slot, result);
        return predicate;
      }
      const initialCondition =
        extraCondition === undefined ? undefined : loopCondition(first);
      expect(";");
      let step;
      if (current === "++" || current === "--") {
        step = current === "++" ? 1 : -1;
        advance();
        expect(counter);
      } else {
        expect(counter);
        if (take("++")) step = 1;
        else if (take("--")) step = -1;
        else if (take("+=")) step = loopInteger(!integer);
        else {
          expect("-=");
          step = -loopInteger(!integer);
        }
      }
      expect(")");
      const positiveStep = step > 0;
      if (!step || increasing !== positiveStep)
        fail("loop step must progress toward its bound");
      const count = Math.max(
        0,
        op.endsWith("=")
          ? Math.floor(distance / Math.abs(step)) + 1
          : Math.ceil(distance / Math.abs(step)),
      );
      if (
        count > 64 ||
        iterations + count > MAX_SHADER_GRAPH_NODES ||
        ++loopDepth > 16
      )
        fail("loop expansion limit exceeded");
      const after = first + count * step;
      if (!integer && Math.fround(after) !== after)
        fail("loop counter loses float precision");
      iterations += count;
      if (current !== "{") fail("loop body requires braces");
      const bodyStart = start;
      let continues = true;
      if (!count) {
        let braces = 0;
        do {
          if (!current) fail("unterminated loop body");
          if (current === "{") braces++;
          if (current === "}") braces--;
          advance();
        } while (braces);
      }
      // These inaccessible bindings follow the same lexical snapshots and branch
      // merges as authored locals. Break persists across iterations; continue lasts one.
      const loop = {
        active: { name: Symbol("loop active") },
        iteration: { name: Symbol("iteration active") },
      };
      loops.push(loop);
      for (const slot of [loop.active, loop.iteration]) {
        slots.set(slot.name, slot);
        names.set(slot.name, enabled);
      }
      for (
        let index = 0;
        index < count && continues && names.get(loop.active.name) !== disabled;
        index++
      ) {
        const value = first + step * index;
        // Continue skips the body but still evaluates the next condition.
        names.set(loop.iteration.name, names.get(loop.active.name));
        if (initialCondition !== undefined) {
          const predicate =
            index === 0 ? initialCondition : loopCondition(value);
          const active = names.get(loop.active.name);
          names.set(
            loop.active.name,
            active === enabled ? predicate : active.multiply(predicate),
          );
        }
        names.set(loop.iteration.name, names.get(loop.active.name));
        cursor = bodyStart;
        advance();
        const outerNames = names,
          outerSlots = slots;
        names = new Map(names);
        slots = new Map(slots);
        slots.delete(counter);
        names.set(counter, integer ? value : builder.constant(value));
        const iteration = scoped(guard);
        names = outerNames;
        slots = outerSlots;
        for (const [slot, result] of iteration.writes)
          if (slots.get(slot.name) === slot) store(slot, result);
        continues = iteration.continues;
      }
      // The capped bound itself runs once more to terminate a full loop.
      if (
        boundWrites &&
        count &&
        continues &&
        names.get(loop.active.name) !== disabled
      ) {
        const resume = start;
        names.set(loop.iteration.name, names.get(loop.active.name));
        loopCondition(after);
        cursor = resume;
        advance();
      }
      for (const slot of [loop.active, loop.iteration]) {
        slots.delete(slot.name);
        names.delete(slot.name);
        writes.delete(slot);
      }
      loops.pop();
      loopDepth--;
      return continues;
    }
    function statement(guard, declaredHere) {
      if (take("if")) return conditional(guard);
      if (take("for")) return unroll(guard);
      if (current === "break" || current === "continue") {
        const loop = loops.at(-1);
        if (!loop) fail(current + " requires a loop");
        disabled ??= builder.constant(0);
        const stop = take("break");
        if (!stop) expect("continue");
        expect(";");
        const mask = executionMask();
        if (stop && mask !== disabled)
          store(
            loop.active,
            mask
              ? mask.choose(disabled, names.get(loop.active.name))
              : disabled,
          );
        store(loop.iteration, disabled);
        return true;
      }
      const immutable = take("const");
      if (immutable || types.has(current)) {
        const declared = type(),
          name = identifier();
        const initialized = take("=");
        // A declared-but-unwritten local reads as zero of its type in the
        // closed graph; const declarations still require an initializer.
        const value = initialized ? expression() : zeroOf(declared);
        expect(";");
        if (initialized) {
          if (builder.typeOf(value) !== declared)
            fail("initializer type differs for " + name);
        } else if (immutable) fail("const requires an initializer");
        if (declaredHere.has(name)) fail("duplicate variable " + name);
        declaredHere.add(name);
        slots.set(name, { name, type: declared, mutable: !immutable });
        names.set(name, value);
        return true;
      }
      if (take("return")) {
        const bare = take(";");
        if (!bare && voidReturn) fail("void helper cannot return a value");
        if (bare && !voidReturn && !output) fail("return requires a value");
        const value = output
          ? names.get(outputValue)
          : bare
            ? undefined
            : expression();
        if ((!bare || output) && !value)
          fail("return requires an initialized output");
        if (!bare) expect(";");
        const loopMask = executionMask(),
          path = guard?.();
        const mask =
          loopMask && path ? loopMask.multiply(path) : (loopMask ?? path);
        returns.push({ mask, value, outs: snapshot() });
        // Inactive lanes may still reach a later return outside this loop.
        return loopMask !== undefined;
      }
      const name = identifier();
      if (take("(")) {
        const { args, targets } = parseCallArgs();
        call(name, args, targets, true);
        expect(";");
        return true;
      }
      const slot = slots.get(name);
      if (!slot) fail("assignment requires an initialized local: " + name);
      const pattern = take(".") ? swizzlePattern() : undefined;
      const before = readValue(name);
      const compound = infix.get(current.slice(0, -1));
      if (before === undefined && (compound || pattern !== undefined))
        fail("variable used before assignment: " + name);
      if (compound && current.endsWith("=")) advance();
      else expect("=");
      let value = expression();
      expect(";");
      if (pattern !== undefined) {
        try {
          if (compound)
            value = builder.binary(compound[0], before.swizzle(pattern), value);
          value = before.withComponents(pattern, value);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          fail(error.message);
        }
      } else if (compound) value = builder.binary(compound[0], before, value);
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
    // Only declarations from this function share the initial block's scope.
    if (block(undefined, new Set(slots.keys()))) {
      const value = names.get(outputValue);
      if (!voidReturn && (!output || !value))
        fail("all paths must produce an output");
      returns.push({ value, outs: snapshot() });
    }
    const last = returns.pop();
    let value = last.value;
    const merged = new Map(last.outs);
    for (const entry of returns.reverse()) {
      if (!voidReturn) value = entry.mask.choose(entry.value, value);
      for (const [name, written] of entry.outs)
        merged.set(
          name,
          entry.mask === undefined
            ? written
            : entry.mask.choose(written, merged.get(name)),
        );
    }
    assignments.pop();
    return { value, outs: merged };
  }
}

/** Compile the supported screen shader to an importable Three.js TSL module. */
export function transpileGlslToTsl(source) {
  return emitTslModule(transpileGlsl(source));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { format: { type: "string", default: "json" } },
  });
  if (positionals.length !== 1 || !["json", "tsl"].includes(values.format))
    throw new Error(
      "Usage: node tools/transpile-glsl.mjs [--format=json|tsl] input.glsl",
    );
  const source = readFileSync(positionals[0], "utf8");
  process.stdout.write(
    values.format === "tsl"
      ? transpileGlslToTsl(source)
      : JSON.stringify(transpileGlsl(source), null, 2) + "\n",
  );
}
