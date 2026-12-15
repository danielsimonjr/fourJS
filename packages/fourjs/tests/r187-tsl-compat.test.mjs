import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { expect, it } from "vitest";
import * as Three from "three/tsl";
import { NodeBuilder, WebGLCoordinateSystem } from "three/webgpu";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";

const cases = [
  [
    "radians degrees exp exp2 log log2 sqrt floor ceil fract sin sinh cos cosh tan tanh asin asinh acos acosh atan atanh abs sign negate dFdx dFdy round trunc fwidth saturate inverseSqrt oneMinus reciprocal pow2 pow3 pow4 cbrt toVec2 toVec3 toVec4 toColor toInt toUint toBool",
    "float",
  ],
  [
    "add sub mul div mod min max step pow difference lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual atan",
    "float",
    "float",
  ],
  ["mix smoothstep clamp remap remapClamp select", "float", "float", "float"],
  ["normalize length lengthSq toFloat", "vec3"],
  ["reflect distance dot cross", "vec3", "vec3"],
  ["faceForward", "vec3", "vec3", "vec3"],
  ["refract", "vec3", "vec3", "float"],
  ["transpose inverse", "mat4"],
  [
    "transformDirection transformNormalByViewMatrix transformNormalByInverseViewMatrix",
    "vec3",
    "mat4",
  ],
  ["bitAnd bitOr bitXor shiftLeft shiftRight", "uint", "uint"],
  ["bitNot", "uint"],
  ["not", "bool"],
  ["and or xor", "bool", "bool"],
  ["toIVec2 toUVec2 toBVec2", "vec2"],
  ["toIVec3 toUVec3 toBVec3", "vec3"],
  ["toIVec4 toUVec4 toBVec4", "vec4"],
];

// Inline the actual backend's temporaries. This checks operand ordering,
// nested operations and result casts without executing shader strings.
function native(name, types, assign, ...extra) {
  const b = new ShaderGraphBuilder("screen");
  const [x, ...args] = types.map((type, i) =>
    Native.fromExpression(
      type === "uint"
        ? b.integer(type, i + 5)
        : b.uniform("xyz"[i], type === "bool" ? "float" : type),
    ),
  );
  const receiver = assign ? x.toVar() : x;
  const result = receiver[name](...args, ...extra);
  if (assign) expect(result).toBe(receiver);
  const expr = result.build(b);
  const type = b.typeOf(expr);
  b.output.color = Native.vec4(
    type.startsWith("mat") ? result.determinant() : result,
  ).build(b);
  const { fragment } = emitShaderGraphGlsl(b.graph());
  const values = [];
  for (const [, id, term] of fragment.matchAll(/\bn(\d+) = (.*);/g)) {
    values[id] = term
      .replace(/\bn(\d+)\b/g, (_, i) => values[i])
      .replace(/u_([xyz])/g, "$1");
  }
  return [
    type,
    values[expr.nodeId]
      .replaceAll(" ", "")
      .replaceAll("x.xy.", "x.")
      .replaceAll("x.xy)", "x)"),
  ];
}

function three(name, types, assign, ...extra) {
  const b = new NodeBuilder(
    null,
    { debug: { diagnostics: {} }, coordinateSystem: WebGLCoordinateSystem },
    null,
  );
  b.setShaderStage("fragment");
  const [x, ...args] = types.map((type, i) =>
    type === "uint" ? Three.uint(i + 5) : Three.property(type, "xyz"[i]),
  );
  const stack = Three.stack();
  const previous = Three.getCurrentStack();
  if (assign) Three.setCurrentStack(stack);
  try {
    const result = x[name](...args, ...extra);
    if (assign) expect(result).toBe(x);
    const type = result.getNodeType(b);
    const flow = b.flowStagesNode(assign ? stack : result);
    let term = (assign ? flow.code : flow.result).replace(/\s+/g, "");
    if (name.startsWith("select")) {
      expect(flow.code.replace(/\s+/g, "")).toBe(
        "if(bool(x)){nodeVar0=y;}else{nodeVar0=z;}" +
          (assign ? "x=nodeVar0;" : ""),
      );
      term = "(x!=0.0?y:z)";
    } else if (assign) {
      // ConstNode assignment materializes the initial value as a local.
      term = term
        .replace(/^uintnodeVar0=5u;nodeVar0=/, "x=")
        .replaceAll("nodeVar0", "5u");
      expect(term).toMatch(/^x=.*;$/);
      term = term.slice(2, -1);
    }
    return [type, term];
  } finally {
    if (assign) Three.setCurrentStack(previous);
  }
}

// Equivalent spellings in the two GLSL backends. In particular a fourJS
// predicate is a numeric zero/one, while r187 carries GLSL bool/bvec values.
function normalized([type, term]) {
  const boolean = {
    "(!x)": "(x==0.0?1.0:0.0)",
    "(x&&y)": "(x!=0.0?(y!=0.0?1.0:0.0):0.0)",
    "(x||y)": "(x!=0.0?1.0:(y!=0.0?1.0:0.0))",
    "(x^^y)": "((x!=0.0?1.0:0.0)!=(y!=0.0?1.0:0.0)?1.0:0.0)",
  };
  term = (boolean[term] ?? term)
    .replace("inversesqrt(x)", "(1.0/sqrt(x))")
    .replace("(vec4(x,0.0)*y)", "(transpose(y)*vec4(x,0.0))")
    .replace(/^float\(((?:bool|\().*)\)$/, "$1")
    .replace(/^bool\(x\)$/, "(x!=0.0?1.0:0.0)")
    .replace(/^\(x([<>=!]+)y\)$/, "(x$1y?1.0:0.0)")
    .replace(
      /^vec([234])\((x)\)(.*)$/,
      (_, count, v, suffix) =>
        `vec${count}(${Array(+count).fill(v).join(",")})${suffix}`,
    )
    .replace(
      /^vec3\((length\(x\)|dot\(x,[xy]\)|distance\(x,y\)|x\.x)\)$/,
      (_, v) => `vec3(${v},${v},${v})`,
    )
    .replace(
      /^(?:vec[234]\()?bvec([234])\(x\)\)?$/,
      (_, count) =>
        `vec${count}(${Array.from("xyzw".slice(0, +count), (lane) => `(x.${lane}!=0.0?1.0:0.0)`).join(",")})`,
    );
  return [
    type === "color"
      ? "vec3"
      : type.replace("bool", "float").replace("bvec", "vec"),
    term,
  ];
}

it("compares fluent operations and their assignment variants against r187 shader output", () =>
  withObservedMethods(
    {
      AssignNode: "generate isCacheable needsSplitAssign setup",
      ConditionalNode: "generate generateNodeType isCacheable setup",
      ConstNode: "generate",
      ContextNode: "analyze generateNodeType isCacheable setup",
      ConvertNode: "generate generateNodeType",
      InputNode: "isCacheable",
      JoinNode: "generate generateNodeType",
      MathNode: "generate generateNodeType getInputType setup",
      Node: "analyze build context generate generateNodeType getArrayCount getChildren getHash getNodeType getScope getShared isCacheable isGlobal setup toAssignable traverse updateReference",
      NodeBuilder:
        "addChain addContext addFlowCode addFlowTab addLineFlowCode addNode addSequentialNode addStack changeComponentType declareBeforeBlock flowBuildStage format generateConst generateVarStatement getBuildStage getClosestSubBuild getComponentType getContext getDataFromNode getDeclarationName getFunctionOperator getIntegerType getMethod getNodeFromHash getNodeProperties getPromotedComponentType getPropertyName getSubBuildOutput getSubBuildProperty getType getTypeFromLength getTypeLength getVar getVarFromNode getVars getVectorFromMatrix getVectorType increaseUsage isAvailable isContextAssign isInteger isMatrix isReference isScalar isVector registerDeclaration removeActiveStack removeChain removeFlowTab removeStack setActiveStack setBuildStage setContext setHashNode",
      NodeCache: "getData setData",
      OperatorNode: "generate generateNodeType getOperatorMethod",
      PropertyNode: "generate getHash getNodeType isCacheable",
      SplitNode:
        "generate generateNodeType getComponentType getVectorLength isCacheable",
      StackNode: "addToStack build generateNodeType isCacheable setup",
    },
    () => {
      for (const [names, ...types] of cases)
        for (const key of names.split(" "))
          for (const assign of [false, true]) {
            const name = key + (assign ? "Assign" : "");
            const expected = normalized(three(name, types, assign));
            expect.soft(native(name, types, assign), name).toEqual(expected);
          }
      expect(native("determinant", ["mat4"], false)).toEqual(
        three("determinant", ["mat4"], false),
      );
    },
  ));

function evaluate(value, uv = [0, 0]) {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = Native.vec4(value).build(b);
  return evaluateScreenGraph(b.graph(), { uv });
}

it("builds independent graphs and snapshots variable reads including self-assignment", () => {
  const v = Native.float(2).toVar();
  const first = v.toConst();
  const second = v.addAssign(v).toConst();
  const third = v.mulAssign(3).toConst();
  v.assign(11);
  const expr = Native.vec4(first, second, third, v);
  expect(evaluate(expr)).toEqual([2, 4, 12, 11]);
  expect(evaluate(expr)).toEqual([2, 4, 12, 11]);
  const b = new ShaderGraphBuilder("screen");
  expect(expr.build(b)).toBe(expr.build(b));
  expect(() => Native.float().addAssign(1)).toThrow(/toVar/);
  expect(() =>
    Native.float({
      build() {
        throw Error("unsafe");
      },
    }),
  ).toThrow(/numeric/);
  expect(() =>
    Native.fromExpression(b.constant(1)).build(new ShaderGraphBuilder()),
  ).toThrow(/different builder/);
  expect(expr.setXR).toBeUndefined();
  expect(expr.constructor).toBeUndefined();
  expect(expr.then).toBeUndefined();
});

it("preserves r187 literal defaults, casts, aliases and chained operand order", () => {
  for (const [ours, theirs] of [
    [Native.vec2, Three.vec2],
    [Native.vec3, Three.vec3],
    [Native.vec4, Three.vec4],
  ])
    for (const parts of [[], [0.125], [0.25, 0.5]]) {
      const three = theirs(...parts).value.toArray();
      expect(evaluate(ours(...parts)).slice(0, three.length)).toEqual(three);
    }
  for (const parts of [[], [0xf3ac00], [1, 0.5, 0]]) {
    const expected = Three.color(...parts).value.toArray();
    const actual = evaluate(Native.color(...parts));
    for (const [i, channel] of expected.entries())
      expect(actual[i]).toBeCloseTo(channel, 6);
  }
  const uv = Native.uv();
  expect(evaluate(uv.rgba, [0.25, 0.5])).toEqual([0.25, 0.5, 0, 1]);
  expect(evaluate(uv.tsts, [0.25, 0.5])).toEqual([0.5, 0.25, 0.5, 0.25]);
  expect(
    evaluate(
      Native.vec4(uv, 0, 1).setBG(Native.vec2(0.5, 1)).flipQ(),
      [0.25, 0],
    ),
  ).toEqual([0.25, 0.5, 1, 0]);
  expect(evaluate(Native.mix(5, 9, 0.25))).toEqual([6, 6, 6, 6]);
  expect(evaluate(Native.step(0.3, 0.6))).toEqual([1, 1, 1, 1]);
  expect(
    evaluate(Native.div(Native.mul(Native.add(3, 2, 1), 4), Native.sub(9, 1))),
  ).toEqual([3, 3, 3, 3]);
  const b = new ShaderGraphBuilder();
  expect(b.typeOf(Native.smoothstep(0, 1, Native.uv(1)).build(b))).toBe("vec2");
  expect(b.typeOf(Native.uint(4).bitAnd(Native.uint(7)).build(b))).toBe("uint");
  expect(b.typeOf(Native.int(-5).build(b))).toBe("int");
  expect(() => Native.uv(2)).toThrow(/uv/);
});

it("matches variable declarations, snapshots, and later writes on the r187 stack", () => {
  const b = new NodeBuilder(null, { debug: { diagnostics: {} } }, null);
  b.setShaderStage("fragment");
  const previous = Three.getCurrentStack();
  const stack = Three.stack();
  Three.setCurrentStack(stack);
  try {
    const source = Three.property("float", "x");
    const v = source.toVar();
    const saved = v.toConst();
    expect(v.assign(11)).toBe(v);
    expect(saved.node).toBe(v);
    expect(
      b
        .flowStagesNode(stack)
        .code.trim()
        .split(/\s*;\s*/),
    ).toEqual([
      "nodeVar0 = x",
      "float nodeConst0 = nodeVar0",
      "nodeVar0 = 11.0",
      "",
    ]);
  } finally {
    Three.setCurrentStack(previous);
  }
  const v = Native.float(3).toVar();
  const saved = v.toConst();
  expect(v.assign(11)).toBe(v);
  expect(evaluate(Native.vec2(saved, v))).toEqual([3, 11, 0, 1]);
});

it("lowers r187 vector predicate reductions to numeric graph lanes", () => {
  for (const key of ["all", "any"])
    for (const assign of [false, true]) {
      const name = key + (assign ? "Assign" : "");
      const reduction =
        key === "all"
          ? "(x.x!=0.0?(x.y!=0.0?1.0:0.0):0.0)"
          : "(x.x!=0.0?1.0:(x.y!=0.0?1.0:0.0))";
      expect(three(name, ["bvec2"], assign)).toEqual(
        assign ? ["bvec2", `bvec2(${key}(x))`] : ["bool", `${key}(x)`],
      );
      expect(native(name, ["vec2"], assign)).toEqual(
        assign
          ? ["vec2", `vec2(${reduction},${reduction})`]
          : ["float", reduction],
      );
    }
});

it("takes r187's last matching conversion overload, including assignment", () => {
  for (const assign of [false, true]) {
    const method = assign ? "convertAssign" : "convert";
    for (const target of ["ivec3|uvec3", "uvec3|ivec3", "vec4|vec3"]) {
      expect(native(method, ["vec3"], assign, target)).toEqual(
        three(method, ["vec3"], assign, target),
      );
    }
  }
  expect(() =>
    Native.float(1).convert("constructor").build(new ShaderGraphBuilder()),
  ).toThrow(/conversion/);
});

it("lowers matrix literals in row order and keeps selected column components", () => {
  for (const [width, ours, theirs] of [
    [2, Native.mat2, Three.mat2],
    [3, Native.mat3, Three.mat3],
    [4, Native.mat4, Three.mat4],
  ]) {
    const key = "mat" + width;
    for (const parts of [
      [],
      Array.from({ length: width * width }, (_, i) => i + 1),
    ]) {
      const b = new ShaderGraphBuilder("screen");
      const value = ours(...parts);
      const id = value.build(b).nodeId;
      b.output.color = Native.vec4(value.determinant()).build(b);
      expect(b.graph().nodes[id].value).toEqual(
        theirs(...parts).value.elements,
      );
    }
    for (const assign of [false, true]) {
      const method = "toMat" + width + (assign ? "Assign" : "");
      const [type, term] = native(method, [key], assign);
      expect([
        type,
        term.replace("mat2(x.xy,x.zw)", "x").replace(/^mat[23]\(x\)$/, "x"),
      ]).toEqual(three(method, [key], assign));
    }
  }
  for (const width of [2, 3]) {
    const method = "toMat" + width;
    const source = ["mat" + (width + 1)];
    const [type, term] = native(method, source, false);
    // Multiplying by a basis vector fetches one column in the native IR.
    const columns = term
      .replaceAll("mat3(x)", "x")
      .replace(/\(x\*vec[34]\(([01.,]+)\)\)/g, (_, coefficients) => {
        const lanes = coefficients.split(",").map(Number);
        expect(lanes.filter((x) => x === 1)).toHaveLength(1);
        return "x[" + lanes.indexOf(1) + "]";
      });
    expect([type, columns]).toEqual(three(method, source, false));
  }
  expect(three("toMat2", ["float"], false)).toEqual(["mat2", "mat2(x)"]);
  expect(native("toMat2", ["float"], false)).toEqual([
    "mat2",
    "mat2(x,0.0,0.0,x)",
  ]);
  expect(() => Native.mat3(1)).toThrow(/complete/);
  const b = new ShaderGraphBuilder();
  expect(() => Native.mat2(Native.float(), Native.float()).build(b)).toThrow(
    /columns/,
  );
  expect(
    b.typeOf(Native.mat2(Native.vec2(1, 2), Native.vec2(3, 4)).build(b)),
  ).toBe("mat2");
});

it("preserves the r187 prefix and postfix result and final local value", () => {
  for (const operation of ["increment", "decrement"])
    for (const before of [false, true])
      for (const assign of [false, true]) {
        const name =
          operation + (before ? "Before" : "") + (assign ? "Assign" : "");
        const b = new NodeBuilder(
          null,
          {
            debug: { diagnostics: {} },
            coordinateSystem: WebGLCoordinateSystem,
          },
          null,
        );
        b.setShaderStage("fragment");
        const result = Three.Fn(() => Three.property("float", "x")[name]())();
        const flow = b.flowStagesNode(result);
        const changed = operation === "increment" ? "(x+1.0)" : "(x-1.0)";
        const assigned = before ? "x" : "float(nodeConst0)";
        expect(flow.code.replace(/\s+/g, "")).toBe(
          (before ? "" : "intnodeConst0=int(x);") +
            "x=" +
            changed +
            ";" +
            (assign ? "x=" + assigned + ";" : ""),
        );
        expect(flow.result).toBe(before || assign ? "x" : "nodeConst0");

        const graph = new ShaderGraphBuilder("screen");
        const x = Native.fromExpression(graph.uniform("x", "float")).toVar();
        const value = x[name]();
        expect(graph.typeOf(value.build(graph))).toBe(result.getNodeType(b));
        graph.output.color = Native.vec4(value.toFloat(), x, 0, 1).build(graph);
        const values = [];
        for (const [, id, term] of emitShaderGraphGlsl(
          graph.graph(),
        ).fragment.matchAll(/\bn(\d+) = (.*);/g)) {
          values[id] = term
            .replace(/\bn(\d+)\b/g, (_, i) => values[i])
            .replaceAll(" ", "")
            .replace("u_x", "x");
        }
        const post = "float(int(x))";
        expect(values.at(-1)).toBe(
          "vec4(" +
            (before ? changed : post) +
            "," +
            (!before && assign ? post : changed) +
            ",0.0,1.0)",
        );
        expect(() => Native.float()[name]()).toThrow(/toVar/);
      }
});

it("preserves integer casts and vector comparisons through the fluent entry point", () => {
  const b = new ShaderGraphBuilder("screen");
  const type = (node) => b.typeOf(node.build(b));
  expect(type(Native.int(Native.uint(7)))).toBe("int");
  expect(type(Native.uint(Native.int(7)))).toBe("uint");
  expect(type(Native.int().toBool())).toBe("float");
  expect(type(Native.vec2(1, 0).toIVec2().toBool())).toBe("float");
  expect(type(Native.vec2(1, 0).toIVec2().toUVec2())).toBe("uvec2");
  expect(type(Native.vec2(1, 0).toIVec2().toUint())).toBe("uint");
  expect(type(Native.vec3(1, 2, 3).greaterThan(Native.vec3(1, 1, 2)))).toBe(
    "vec3",
  );
  expect(evaluate(Native.float(3).max(2, 4))).toEqual([4, 4, 4, 4]);
  expect(
    evaluate(Native.float(16).sub(2, 2).mul(2, 3).div(2, 3).min(20, 10)),
  ).toEqual([10, 10, 10, 10]);
  const variable = Native.float(3).toVar();
  expect(variable[Symbol.iterator]).toBeUndefined();
  expect(() => {
    variable.x = Native.float(7);
  }).toThrow(TypeError);
});
