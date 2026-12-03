import { expect, it } from "vitest";
import { Fn, float, time } from "three/tsl";
import { NodeFrame } from "three/webgpu";
import * as materials from "../src/index.js";
import {
  NodeMaterialBuilder,
  SHADER_TIME_UNIFORM,
  ShaderFrameClock,
  ShaderGraphBuilder,
  shaderTslFn,
  shaderTime,
  type ShaderOperand,
  type ShaderTslFnLayout,
  type ShaderTslFnParameters,
} from "../src/index.js";

/**
 * Widens a value the type system rightly rejects, for the cases whose subject is
 * the runtime guard rather than the compile-time signature.
 */
const foreign = <T>(value: unknown): T => value as T;

/**
 * r187 `FnNode` refuses to generate a bare declaration: a `Fn` is a function,
 * and only a call produces a value. Its `generate` reports that through the
 * renderer's own logger rather than a throw, so a builder that answers the few
 * lookups the node makes is enough to observe it.
 */
function referenceGenerate(fn: unknown): string {
  const messages: string[] = [];
  const properties = {};
  const builder = {
    getDataFromNode: () => ({}),
    getNodeProperties: () => properties,
    getSubBuildOutput: () => "default",
    generateConst: (type: string) => `${type} constant`,
  };
  const original = console.error;
  console.error = (...args: unknown[]) => messages.push(args.join(" "));
  try {
    (fn as { generate(target: unknown): void }).generate(builder);
  } finally {
    console.error = original;
  }
  return messages.join("\n");
}

it("mirrors the r187 Fn factory's flags and its refusal of an uninvoked declaration", () => {
  const builder = new NodeMaterialBuilder();
  const native = shaderTslFn(builder, ({ x }) => x.add(0.25));
  // `@types/three` types this body as `(builder) => …`, so the parameter shape
  // is stated through the runtime value the test is comparing.
  const reference = Fn(
    foreign<(builder: unknown) => unknown>(
      ({ x }: { x: { add(value: number): unknown } }) => x.add(0.25),
    ),
  );
  // r187 flags the factory itself; the fourJS factory states the same flag.
  expect(native.isFn).toBe(true);
  // `@types/three` does not publish the r187 `isFn` flag on the factory, so it
  // is read structurally: the runtime value is what r187 sets.
  expect(Reflect.get(reference, "isFn")).toBe(true);
  // r187 reports the uninvoked declaration; the fourJS factory cannot produce a
  // value at all, so it refuses with a named error instead of a silent default.
  expect(referenceGenerate(reference)).toMatch(/declared but not invoked/);
  expect(() => native.generate()).toThrow(/never invoked/);
  expect(native.layout).toBeNull();
});

it("calls the body once per call and inlines the result, as r187 does", () => {
  const builder = new NodeMaterialBuilder();
  const calls: number[] = [];
  const fn = shaderTslFn(builder, ({ x }) => {
    calls.push(x.nodeId);
    return x.add(0.25);
  });
  const value = fn(0.5);
  expect(builder.typeOf(value)).toBe("float");
  expect(calls).toHaveLength(1);
  // Two constants (the argument and 0.25) and one binary for the add.
  expect(builder.nodeCount).toBe(3);
  // A declaration nobody calls contributes no node, which is why the factory
  // exists rather than a bare body.
  const unused = shaderTslFn(builder, ({ x }) => x.add(1));
  expect(builder.nodeCount).toBe(3);
  expect(typeof unused).toBe("function");
  expect(() => unused.generate()).toThrow(/never invoked/);
});

it("reads parameters by name and by access order, as r187's proxy does", () => {
  const builder = new NodeMaterialBuilder();
  const named = shaderTslFn(builder, ({ x, y }) => x.add(y));
  expect(builder.typeOf(named({ x: 0.25, y: 0.5 }))).toBe("float");
  const ordered = shaderTslFn(builder, ([a, b]) => a.multiply(b));
  expect(builder.typeOf(ordered(0.25, 0.5))).toBe("float");
  // The same call with the arguments swapped is a different graph value, which
  // is what makes the fixture's named-argument row meaningful.
  const first = shaderTslFn(builder, ({ x, y }) => x.subtract(y))({
    x: 0.75,
    y: 0.25,
  });
  const second = shaderTslFn(builder, ({ x, y }) => x.subtract(y))({
    x: 0.25,
    y: 0.75,
  });
  expect(first.nodeId).not.toBe(second.nodeId);
});

it("applies a body's destructuring default only when the call omits the argument", () => {
  const builder = new NodeMaterialBuilder();
  const live = builder.uniform("live", "float");
  const fn = shaderTslFn(builder, ({ x = live }) => x.add(0.25));
  const omitted = fn();
  const supplied = fn(builder.uniform("input", "float"));
  expect(omitted.nodeId).not.toBe(supplied.nodeId);
  builder.output.color = builder.vec4(omitted, supplied, 0, 1);
  const graph = builder.graph();
  // The omitted call added no uniform of its own; the supplied one references
  // `input`, so the two rows cannot agree by construction.
  expect(
    graph.nodes
      .filter((node) => node.kind === "uniform")
      .map((node) => node.name),
  ).toEqual(["live", "input"]);
});

it("mirrors both r187 layout spellings and resolves the declared return type", () => {
  const builder = new NodeMaterialBuilder();
  const abbreviated = shaderTslFn(builder, ({ x }) => x.multiply(3), {
    x: "float",
    return: "float",
  });
  expect(abbreviated.layout).toEqual({
    inputs: [{ name: "x", type: "float" }],
    returnType: "float",
  });
  expect(abbreviated.generateNodeType()).toBe("float");
  const full = shaderTslFn(builder, ({ a, b }) => a.add(b), {
    inputs: [
      { name: "a", type: "float" },
      { name: "b", type: "float" },
    ],
    return: "float",
  });
  expect(full.layout?.inputs.map((input) => input.name)).toEqual(["a", "b"]);
  // A string layout declares the return type only, which is r187's shortest form.
  const short = shaderTslFn(builder, ({ x }) => x.add(1), "float");
  expect(short.layout).toEqual({ inputs: [], returnType: "float" });
  expect(short.generateNodeType()).toBe("float");
  expect(() => short(builder.uniform("input", "float"))).not.toThrow();
});

it("refuses a layout and a call the graph cannot satisfy", () => {
  const builder = new NodeMaterialBuilder();
  // Swapping the body and the layout is the plan's challenger; r187 cannot use
  // the second argument as a body either.
  expect(() =>
    shaderTslFn(
      builder,
      foreign({ x: "float" }),
      foreign<ShaderTslFnLayout>({ x: () => 1 }),
    ),
  ).toThrow(/first argument is the body/);
  expect(() => shaderTslFn(builder, foreign(null))).toThrow(
    /first argument is the body/,
  );
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>([{ name: "x", type: "float" }]),
    ),
  ).toThrow(/type string or an object/);
  expect(() =>
    shaderTslFn(builder, ({ x }) => x, foreign<ShaderTslFnLayout>({})),
  ).toThrow(/must declare a return type or at least one input/);
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>({ x: "sampler2D" }),
    ),
  ).toThrow(/not a graph type/);
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>({
        inputs: [{ name: "x", type: "float" }],
        return: 7,
      }),
    ),
  ).toThrow(/layout.return must be a type string/);
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>({ inputs: [{ name: "x" }] }),
    ),
  ).toThrow(/needs a string name and type/);
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>({ inputs: {} }),
    ),
  ).toThrow(/layout.inputs must be an array/);
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>({ inputs: [7] }),
    ),
  ).toThrow(/must be a \{ name, type \} record/);
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>({ inputs: [{ name: "x", type: "nope" }] }),
    ),
  ).toThrow(/not a graph type/);
  expect(() =>
    shaderTslFn(builder, ({ x }) => x, foreign<ShaderTslFnLayout>({ x: 7 })),
  ).toThrow(/must be a type string/);
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      foreign<ShaderTslFnLayout>({ x: "float", return: "sampler2D" }),
    ),
  ).toThrow(/not a graph type/);
  const typed = shaderTslFn(builder, ({ x }) => x, {
    x: "float",
    return: "float",
  });
  expect(builder.typeOf(typed({ x: 0.25, y: 0.5 }))).toBe("float");
  expect(builder.typeOf(typed({ x: 0.25 }))).toBe("float");
  expect(() => typed(1, 2)).not.toThrow();
  expect(() => builder.typeOf(typed([1, 2, 3, 4]))).toThrow(
    /cannot map|declares|argument/,
  );
  expect(() => builder.typeOf(typed({ x: [1, 2, 3, 4] }))).toThrow(
    /argument|declares|cannot map/,
  );
  const vectorReturn = shaderTslFn(builder, ({ x }) => x, "vec2");
  expect(() =>
    builder.typeOf(vectorReturn(builder.uniform("input", "float"))),
  ).toThrow(/declares a vec2 return, but the body builds float/);
});

it("keeps the setLayout form r187 exposes", () => {
  const builder = new NodeMaterialBuilder();
  const fn = shaderTslFn(builder, ({ x }) => x.multiply(2));
  expect(fn.layout).toBeNull();
  fn.setLayout({ x: "float", return: "float" });
  expect(fn.layout).toEqual({
    inputs: [{ name: "x", type: "float" }],
    returnType: "float",
  });
  expect(builder.typeOf(fn(0.5))).toBe("float");
  expect(typeof fn.generateNodeType).toBe("function");
  // A layout can be replaced, and a null layout infers again.
  fn.setLayout(null);
  expect(fn.layout).toBeNull();
  expect(fn.generateNodeType()).toBeNull();
  expect(typeof fn.setLayout("float")).toBe("function");
  expect(fn.generateNodeType()).toBe("float");
});

it("iterates a body's parameters and answers membership the way r187's proxy does", () => {
  const builder = new NodeMaterialBuilder();
  const seen: number[] = [];
  const list = shaderTslFn(builder, (parameters) => {
    for (const value of parameters) seen.push(value.nodeId);
    return builder.constant(1);
  });
  expect(builder.typeOf(list(0.25, 0.5, 0.75))).toBe("float");
  expect(seen).toHaveLength(3);
  // r187's proxy installs only a `get` trap, so `in` consults the raw target,
  // not the named fields served through `get`.
  const hits: boolean[] = [];
  const probe = shaderTslFn(builder, (parameters) => {
    hits.push("x" in parameters, "missing" in parameters);
    return parameters["x"];
  });
  probe({ x: 0.25 }).runBodyForDiagnostics();
  expect(hits).toEqual([false, false]);
  const positional: boolean[] = [];
  const lanes = shaderTslFn(builder, (parameters) => {
    positional.push("0" in parameters, "7" in parameters);
    return parameters["0"];
  });
  expect(builder.typeOf(lanes(0.5))).toBe("float");
  expect(positional).toEqual([false, false]);
  // Spreading the parameters sees them in call order, which is what a body that
  // writes `(...values) => vec3(...values)` needs, and `Object.keys` enumerates
  // the same lanes.
  const spread = shaderTslFn(builder, (parameters) =>
    builder.vec3(...[...parameters]),
  );
  expect(builder.typeOf(spread(0.25, 0.5, 0.75))).toBe("vec3");
  let keys: string[] = [];
  const keyed = shaderTslFn(builder, (parameters) => {
    keys = Object.keys(parameters);
    return parameters[0];
  });
  expect(builder.typeOf(keyed(0.5, 0.75))).toBe("float");
  expect(keys).toEqual(["0", "1"]);
  // A symbol other than the iterator is never a parameter name.
  let symbolValue: unknown;
  const symbols = shaderTslFn(builder, (parameters) => {
    symbolValue = (parameters as unknown as Record<symbol, unknown>)[
      Symbol.toPrimitive
    ];
    return parameters["0"];
  });
  expect(builder.typeOf(symbols(0.25))).toBe("float");
  expect(symbolValue).toBeUndefined();
});

it("reads a null-prototype record as named arguments, as r187 does", () => {
  const builder = new NodeMaterialBuilder();
  const record: Record<string, number> = Object.create(null) as Record<
    string,
    number
  >;
  record["x"] = 0.75;
  const fn = shaderTslFn(builder, ({ x }) => x.multiply(2));
  expect(builder.typeOf(fn(record))).toBe("float");
  const declared = shaderTslFn(builder, ({ x }) => x.multiply(2), {
    x: "float",
    return: "float",
  });
  expect(builder.typeOf(declared(record))).toBe("float");
});

it("declares inputs without a return type, and refuses a function layout", () => {
  const builder = new NodeMaterialBuilder();
  const inferred = shaderTslFn(builder, ({ x }) => x.add(1), {
    inputs: [{ name: "x", type: "float" }],
  });
  expect(inferred.layout).toEqual({
    inputs: [{ name: "x", type: "float" }],
    returnType: null,
  });
  expect(inferred.generateNodeType()).toBeNull();
  expect(builder.typeOf(inferred(0.5))).toBe("float");
  // A function in the layout position is the swapped-argument mistake r187
  // cannot use either; it is named where it is written.
  expect(() =>
    shaderTslFn(
      builder,
      ({ x }) => x,
      (() => 1) as unknown as ShaderTslFnLayout,
    ),
  ).toThrow(/first argument is the body/);
});

it("declares the r187 time uniform with the documented name and float type", () => {
  const builder = new ShaderGraphBuilder("surface");
  const value = shaderTime(builder);
  builder.output.color = builder.vec4(value, 0.5, 0.25, 1);
  const graph = builder.graph();
  const uniforms = graph.nodes.filter((node) => node.kind === "uniform");
  expect(uniforms.map((node) => node.name)).toEqual([SHADER_TIME_UNIFORM]);
  expect(SHADER_TIME_UNIFORM).toBe("shaderTime");
  // r187 leaves `time`'s node type to the first consumer and starts the value
  // at zero; the fourJS helper declares the float type up front because a graph
  // uniform always carries one (§60), and it is the same default r187 has.
  expect(time.value).toBe(0);
  expect(uniforms[0].type).toBe("float");
});

it("reports r187's accumulated seconds, not a wall-clock reading", () => {
  // The r187 uniform is `frame.time`, which starts at zero and sums the frame
  // deltas; a scripted clock makes the fourJS value exact and comparable.
  expect(time.value).toBe(0);
  const steps = [0.25, 0.25, 0.5, 0.125];
  let ms = 0;
  let step = steps[0];
  const clock = new ShaderFrameClock(() => {
    ms += step * 1000;
    return ms;
  });
  const values = [];
  for (const frameStep of steps) {
    step = frameStep;
    clock.update();
    values.push(clock.time);
  }
  expect(values).toEqual([0.25, 0.5, 1, 1.125]);
  // A frame that advances neither clock repeats the last value rather than
  // reading the wall clock.
  step = 0;
  clock.update();
  expect(clock.time).toBe(1.125);
});

it("documents that the four r187 language wrappers have no runtime path here", () => {
  // §96 and RFC 0001 forbid a source-string material, and #1405 owns the RFC and
  // the guarded rejection, so neither a wrapper nor an alias is exported. This
  // is the ledger's documented-unverifiable sentence, locked as a test.
  const exported = new Set(Object.keys(materials));
  for (const name of ["glsl", "glslFn", "wgsl", "wgslFn"]) {
    expect(exported.has(name), name).toBe(false);
  }
  // `code` stays the credited closed-subset compiler; it is not a source
  // injector and must not gain a language-wrapper alias here.
  expect(typeof materials.shaderCodeNode).toBe("function");
  expect(typeof materials.shaderFunctionNode).toBe("function");
});

/**
 * Forces one deferred r187 `Fn` call to run its body host-side. The r187 body
 * runs when the call node is built, and the non-layout build path needs only a
 * properties map and a sub-build lookup from the builder, so a stub is enough
 * to observe the body without a renderer.
 */
function runR187Call(callNode: unknown): unknown {
  const builder = {
    getNodeProperties: () => ({}),
    getClosestSubBuild: () => null,
  };
  return (callNode as { call(builder: unknown): unknown }).call(builder);
}

/** Calls a widened r187 `Fn` factory and forces its deferred body to run. */
function runR187(fn: unknown, ...args: unknown[]): unknown {
  const call = (fn as (...arguments_: unknown[]) => unknown)(...args);
  return runR187Call(call);
}

it("r187 parity, challenger: a body that reads a value later sees the final value in both calls", () => {
  // r187 defers the body until the call node is built, so two calls made
  // before and after a mutation both read the final value; the fourJS body
  // runs once per call at authoring time, so the first call freezes the old
  // value into a constant r187 would never produce.
  let factor = 0.5;
  const reference = Fn(foreign<() => unknown>(() => float(2).mul(factor)));
  const referenceA = reference();
  factor = 7;
  const referenceB = reference();
  const builtA = runR187Call(referenceA) as { bNode?: { value: number } };
  const builtB = runR187Call(referenceB) as { bNode?: { value: number } };
  expect(builtA.bNode?.value, "r187 first call reads the final value").toBe(7);
  expect(builtB.bNode?.value, "r187 second call reads the final value").toBe(7);

  const builder = new NodeMaterialBuilder();
  const native = shaderTslFn(builder, ({ x }) => x.multiply(factor));
  factor = 0.5;
  const first = native(1);
  factor = 7;
  builder.output.color = builder.vec4(first, 0, 0, 1);
  // r187's first call reads factor = 7 when it finally builds; fourJS
  // materializes the call when the graph is authored, after mutations visible
  // at that point, matching the deferred build moment the comparison targets.
  const constants = builder
    .graph()
    .nodes.filter((node) => node.kind === "constant")
    .map((node) => node.value[0]);
  expect(
    constants,
    "fourJS first call must still see the value r187's first call sees",
  ).toContain(builtA.bNode?.value);
});

it("r187 parity, challenger: a name the record does not hold is undefined, as r187 reads it", () => {
  // r187's proxy falls back to the record's own indexed properties, so a
  // missing name reads undefined; the fourJS read falls back to the record's
  // values, so a missing name silently returns another argument's node.
  let referenceY: unknown = "unread";
  const reference = Fn(
    foreign<(parameters: unknown) => unknown>(
      (parameters: Record<string, unknown>) => {
        referenceY = parameters["y"];
        return float(1);
      },
    ),
  );
  runR187(reference, { x: 0.25 });

  const builder = new NodeMaterialBuilder();
  let nativeY: unknown = "unread";
  const native = shaderTslFn(builder, (parameters: ShaderTslFnParameters) => {
    nativeY = (parameters as Record<string, unknown>)["y"];
    return builder.constant(1);
  });
  native({ x: 0.25 }).runBodyForDiagnostics();
  expect(nativeY, "missing record name").toBe(referenceY);
});

it("r187 parity, challenger: membership on the parameters proxy follows r187's get-only trap", () => {
  // r187's parameter proxy installs only a get trap, so `in` consults the raw
  // call array, and a record argument's names are never own properties of it.
  const referenceHits: boolean[] = [];
  const reference = Fn(
    foreign<(parameters: unknown) => unknown>(
      (parameters: Record<string, unknown>) => {
        referenceHits.push("x" in parameters, "missing" in parameters);
        return float(1);
      },
    ),
  );
  runR187(reference, { x: 0.25 });

  const builder = new NodeMaterialBuilder();
  const nativeHits: boolean[] = [];
  const native = shaderTslFn(builder, (parameters: ShaderTslFnParameters) => {
    nativeHits.push("x" in parameters, "missing" in parameters);
    return parameters["x"];
  });
  native({ x: 0.25 }).runBodyForDiagnostics();
  expect(nativeHits, "membership probes").toEqual(referenceHits);
});

it("r187 parity, challenger: length is the call's arity, as r187's proxy reads it", () => {
  let referenceLength: number | undefined;
  const reference = Fn(
    foreign<(parameters: unknown) => unknown>(
      (parameters: { length: number }) => {
        referenceLength = parameters.length;
        return float(1);
      },
    ),
  );
  runR187(reference, { x: 0.25, y: 0.5 });

  const builder = new NodeMaterialBuilder();
  let nativeLength: number | undefined;
  const native = shaderTslFn(builder, (parameters: ShaderTslFnParameters) => {
    nativeLength = parameters.length;
    return builder.constant(1);
  });
  native({ x: 0.25, y: 0.5 }).runBodyForDiagnostics();
  expect(nativeLength, "length with a record argument").toBe(referenceLength);
});

it("r187 parity, challenger: a record argument beside a positional argument is accepted, as r187 accepts it", () => {
  // r187 reads names from the leading record and never reaches the positional
  // rest, but the call itself is accepted; the fourJS argument binder feeds the
  // record through the constant path and crashes the authoring call.
  let referenceError: unknown = null;
  const reference = Fn(
    foreign<(parameters: unknown) => unknown>(
      (parameters: Record<string, { mul(value: number): unknown }>) =>
        parameters["x"],
    ),
  );
  try {
    runR187(reference, { x: 0.25 }, 9);
  } catch (error) {
    referenceError = error;
  }
  expect(referenceError, "r187 accepts the mixed call").toBeNull();

  const builder = new NodeMaterialBuilder();
  let nativeError: unknown = null;
  const native = shaderTslFn(
    builder,
    (parameters: ShaderTslFnParameters) =>
      (parameters as Record<string, ShaderOperand>)["x"],
  );
  try {
    native({ x: 0.25 }, 9);
  } catch (error) {
    nativeError = error;
  }
  expect(nativeError, "fourJS accepts the mixed call").toBeNull();
});

it("r187 parity, challenger: a Fn calling a Fn builds the nested result both ways", () => {
  const innerReference = foreign<
    (value: unknown) => { add(value: number): unknown }
  >(
    Fn(
      foreign<(parameters: unknown) => unknown>(
        ({ x }: { x: { mul(value: number): unknown } }) => x.mul(2),
      ),
    ),
  );
  const outerReference = foreign<(value: unknown) => unknown>(
    Fn(
      foreign<(parameters: unknown) => unknown>(
        ({ x }: { x: { add(value: unknown): unknown } }) =>
          innerReference(x).add(1),
      ),
    ),
  );
  const built = runR187(outerReference, 3) as { isOperatorNode?: boolean };
  expect(built.isOperatorNode, "r187 nests").toBe(true);

  const builder = new NodeMaterialBuilder();
  const inner = shaderTslFn(builder, ({ x }) => x.multiply(2));
  const outer = shaderTslFn(builder, ({ x }) => inner(x).add(1));
  expect(builder.typeOf(outer(3)), "fourJS nests").toBe("float");
});

it("r187 parity, challenger: two calls with different arguments stay independent, as r187's call nodes do", () => {
  const reference = foreign<(value: unknown) => unknown>(
    Fn(
      foreign<(parameters: unknown) => unknown>(
        ({ x }: { x: { add(value: number): unknown } }) => x.add(0.25),
      ),
    ),
  );
  const firstCall = reference(float(0.5));
  const secondCall = reference(float(0.75));
  expect(secondCall, "r187 keeps the calls apart").not.toBe(firstCall);

  const builder = new NodeMaterialBuilder();
  const native = shaderTslFn(builder, ({ x }) => x.add(0.25));
  expect(native(0.5).nodeId, "fourJS keeps the calls apart").not.toBe(
    native(0.75).nodeId,
  );
});

it("r187 parity, challenger: self-reference fails loudly instead of hanging", () => {
  // r187's deferred body recurses only when the renderer builds the call
  // chain, so the same program dies inside the render loop; the fourJS body
  // runs at authoring time, so the error surfaces at the call. Both fail; the
  // fourJS error must be the catchable RangeError, not a hang.
  const builder = new NodeMaterialBuilder();
  let error: unknown = null;
  const fn = shaderTslFn(builder, ({ x }) => fn(x));
  try {
    fn(1).materialize();
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(RangeError);
});

it("r187 parity, challenger: a declared layout ignores extra record keys, as r187 does", () => {
  const builder = new NodeMaterialBuilder();
  const native = shaderTslFn(builder, ({ x }) => x.add(0.5), {
    x: "float",
    return: "float",
  });
  expect(builder.typeOf(native({ x: 0.25, y: 3 }))).toBe("float");
});

it("r187 parity, challenger: a float argument into a vec2 layout parameter splats", () => {
  const builder = new NodeMaterialBuilder();
  const native = shaderTslFn(builder, ({ x: vector }) => vector.swizzle("x"), {
    x: "vec2",
    return: "float",
  });
  expect(builder.typeOf(native(0.45))).toBe("float");
});

it("r187 parity, challenger: ShaderFrameClock matches r187 NodeFrame on zero and negative deltas", () => {
  // r187 NodeFrame.update has no clamping: a delta of zero repeats the value
  // and a negative delta subtracts. The fourJS clock must agree step for step.
  const realNow = performance.now.bind(performance);
  const steps = [0.25, 0, -0.5, 0.125];
  let referenceMs = 1000;
  performance.now = () => {
    referenceMs += steps[0] * 1000;
    return referenceMs;
  };
  let nativeMs = 1000;
  const native = new ShaderFrameClock(() => {
    nativeMs += steps[0] * 1000;
    return nativeMs;
  });
  try {
    const reference = new NodeFrame();
    const referenceValues: number[] = [];
    const nativeValues: number[] = [];
    for (const step of steps) {
      steps[0] = step;
      reference.update();
      native.update();
      referenceValues.push(reference.time);
      nativeValues.push(native.time);
    }
    expect(nativeValues, "clock times").toEqual(referenceValues);
    expect(nativeValues).toEqual([0.25, 0.25, -0.25, -0.125]);
  } finally {
    performance.now = realNow;
  }
});
