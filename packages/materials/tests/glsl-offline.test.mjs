import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { transpileGlsl } from "../../../tools/transpile-glsl.mjs";
import { analyzeShaderGraph } from "../src/index.js";
it("lowers trusted straight-line GLSL into serializable graph data and reflects named uniforms", () => {
  const graph = transpileGlsl(`uniform float gain;
    vec4 shade(vec2 coord){
      vec3 tint = vec3(0.5);
      float v = -coord.t + (+gain * 2.0e-1);
      return vec4(mix(tint, vec3(abs(v)), clamp(v, 0.0, 1.0)).rgb, 1.);
    }`);
  const copy = JSON.parse(JSON.stringify(graph));
  expect(analyzeShaderGraph(copy).reflection.uniforms).toMatchObject([
    { name: "gain", type: "float" },
  ]);
  expect(copy.nodes).toContainEqual(
    expect.objectContaining({ kind: "swizzle", pattern: "y" }),
  );
  expect(copy.nodes).toContainEqual(
    expect.objectContaining({ kind: "binary", op: "multiply" }),
  );
});
it("rejects unsupported GLSL or inconsistent declarations", () => {
  for (const source of [
    "#define X 1",
    "float unused=1.;",
    "vec4 shade(vec2 uv){return vec4(unknown);}",
    "vec4 shade(vec2 uv){float uv=0.;return vec4(uv);}",
    "vec4 shade(vec2 uv){vec4 x=uv;return x;}",
    "vec4 shade(vec2 uv){return vec4(uv.xr,0.,1.);}",
    "vec4 shade(vec2 uv){return vec4(length(uv,uv));}",
    "vec4 shade(vec2 uv){return uv;}",
    "vec4 shade(vec2 uv){return vec4(1.);} extra",
    "vec4 shade(vec2 uv){for(;;){} }",
  ])
    expect(() => transpileGlsl(source)).toThrow();
});

it("reflects named sampler inputs and retains explicit mip, bias and gradient selection", () => {
  for (const [call, mode] of [
    ["texture2D(tex,uv)", "implicit"],
    ["texture(tex,uv,1.0)", "bias"],
    ["textureLod(tex,uv,2.0)", "level"],
    ["textureGrad(tex,uv,vec2(.1),vec2(.2))", "grad"],
  ]) {
    const graph = transpileGlsl(
      `uniform sampler2D tex; vec4 shade(vec2 uv){return ${call};}`,
    );
    const sample = graph.nodes[graph.color];
    expect(sample).toMatchObject({ kind: "texture", name: "tex" });
    if (mode !== "implicit") expect(sample).toHaveProperty(mode);
    expect(
      analyzeShaderGraph(graph).reflection.textures.map(
        (texture) => texture.name,
      ),
    ).toEqual(["tex"]);
  }
  for (const source of [
    "uniform sampler2D tex; uniform float tex;",
    "uniform float tex; uniform sampler2D tex;",
    "uniform sampler2D tex; uniform sampler2D tex;",
  ])
    expect(() =>
      transpileGlsl(source + "vec4 shade(vec2 uv){return vec4(0.);}"),
    ).toThrow(/duplicate/);
  expect(() =>
    transpileGlsl("vec4 shade(vec2 uv){return texture(missing,uv);}"),
  ).toThrow(/sampler2D/);
});

it("binds only used ShaderToy builtins and reflects channel textures", () => {
  const compile = (body) =>
    transpileGlsl(`void mainImage(out vec4 dst, vec2 p){${body}}`);
  const plain = compile("dst=vec4(iTime); return;");
  expect(plain.nodes.map((n) => n.kind)).toEqual(["time", "compose"]);
  const sampled = compile("dst=texture(iChannel3,p/iResolution.xy);");
  const { reflection } = analyzeShaderGraph(sampled);
  expect(reflection.textures.map((t) => t.name)).toEqual(["iChannel3"]);
  expect(reflection.uniforms.map((u) => u.name)).toEqual(["iResolution"]);
  expect(() => compile("dst=texture(iChannel4,p);")).toThrow(/sampler/);
});

it("links typed helpers by signature and lexical scope, including forward calls", () => {
  const graph = transpileGlsl(`uniform float gain;
  vec4 shade(vec2 uv){float k=0.5;return vec4(scale(uv,k), scale(k), gain);}
  float scale(const in float gain){const float result=gain*gain;return result;}
  vec2 scale(vec2 uv,float k){return uv*scale(k);}
  `);
  expect(analyzeShaderGraph(graph).reflection.uniforms).toMatchObject([
    { name: "gain" },
  ]);
  for (const [helpers, call, reason] of [
    ["float f(float x){return f(x);}", "f(1.)", /recursive/],
    [
      "float f(float x){return g(x);} float g(float x){return f(x);}",
      "f(1.)",
      /recursive/,
    ],
    ["float f(float x){return x;}", "f(uv)", /no matching/],
    ["float f(float x){return uv.x;}", "f(1.)", /unknown variable/],
    ["vec2 f(float x){return x;}", "f(1.)", /return type/],
    [
      "float f(float x){return x;} float f(float y){return y;}",
      "f(1.)",
      /duplicate helper/,
    ],
  ])
    expect(() =>
      transpileGlsl(
        helpers + "vec4 shade(vec2 uv){return vec4(" + call + ");}",
      ),
    ).toThrow(reason);
});
it("bounds helper depth and expansion even for helpers that emit no nodes", () => {
  const chain = (depth, double) =>
    Array.from(
      { length: depth },
      (_, i) =>
        `float f${i}(float x){return ${i === 0 ? "x" : double ? `f${i - 1}(f${i - 1}(x))` : `f${i - 1}(x)`};}`,
    ).join("\n") + `vec4 shade(vec2 uv){return vec4(f${depth - 1}(1.));}`;
  expect(() => transpileGlsl(chain(65, false))).toThrow(/expansion limit/);
  expect(() => transpileGlsl(chain(12, true))).toThrow(/expansion limit/);
});

it("lowers all six scalar comparisons, conjunctive/disjunctive conditions and terminal output assignments", () => {
  for (const op of ["<", ">", "<=", ">=", "==", "!="]) {
    const graph = transpileGlsl(
      `void mainImage(out vec4 dst,in vec2 p){if(p.x ${op} p.y || p.x > 0.0 && p.y < 1.0){float v=1.0;dst=vec4(v);}else{float v=0.0;dst=vec4(v);}}`,
    );
    expect(graph.nodes[graph.color]).toMatchObject({
      kind: "ternary",
      op: "choose",
    });
  }
  const compile = (body) => transpileGlsl("vec4 shade(vec2 uv){" + body + "}");
  expect(() =>
    compile("if(uv < uv){return vec4(1.);}return vec4(0.);"),
  ).toThrow(/scalar floats/);
  expect(() => compile("if(uv.x){return vec4(1.);}return vec4(0.);")).toThrow(
    /comparison/,
  );
  expect(() =>
    compile("if(uv.x < 1.){float k=1.;return vec4(k);}return vec4(k);"),
  ).toThrow(/unknown variable/);
  expect(() =>
    compile("if(uv.x < 1.) return vec4(0.); else return 0.;"),
  ).toThrow();
  expect(() =>
    compile(
      "return " +
        "uv.x > 0. ? ".repeat(65) +
        "vec4(1.)" +
        " : vec4(0.)".repeat(65) +
        ";",
    ),
  ).toThrow(/conditional expansion limit/);
});

it("merges mutable local values without leaking block shadowing or early-return writes", () => {
  const compile = (body) => transpileGlsl("vec4 shade(vec2 uv){" + body + "}");
  const graph = compile(
    "float x=0.;if(uv.x<.5){x=.4;float x=1.;x=.8;}else{x=.6;}return vec4(x);",
  );
  const merged = graph.nodes[graph.nodes[graph.color].parts[0]];
  expect(merged.op).toBe("choose");
  expect(merged.inputs.slice(1).map((i) => graph.nodes[i].value)).toEqual([
    [0.4],
    [0.6],
  ]);
  const partial = compile(
    "float x=1.;if(uv.x>.5){x=.1;return vec4(x);}x=.9;return vec4(x);",
  );
  expect(partial.nodes[partial.color].op).toBe("choose");
  for (const body of [
    "const float x=1.;x=2.;return vec4(x);",
    "float x=1.;x=uv;return vec4(x);",
    "if(uv.x>.5){return vec4(1.);}",
    "float x=1.;return vec4(x);x=0.;",
  ])
    expect(() => compile(body)).toThrow();
});

it("unrolls counted loops with signed stride, scoped indices and zero iterations", () => {
  const compile = (loop) =>
    transpileGlsl(
      `const int end = 5; vec4 shade(vec2 uv){float sum=0.;${loop} return vec4(sum);}`,
    );
  for (const [header, values] of [
    ["int i=-1;i<end;i+=2", [-1, 1, 3]],
    ["int i=5;i>=-1;i-=3", [5, 2, -1]],
    ["float i=0.;i<=2.;++i", [0, 1, 2]],
    ["int i=0;i>2;--i", []],
  ]) {
    const graph = compile(`for(${header}){sum+=float(i);}`);
    const added = graph.nodes
      .filter((n) => n.op === "add")
      .map((n) => graph.nodes[n.right].value[0]);
    expect(added).toEqual(values);
  }
  for (const header of [
    "int i=0;i<100;i++",
    "int i=0;i<3;i--",
    "int i=0;i<uv.x;i++",
    "int i=0;i<3;i+=0",
    "float i=16777216.;i<=16777216.;i++",
    "int i=0.0;i<3;i++",
  ])
    expect(() => compile(`for(${header}){}`)).toThrow();
  expect(() =>
    compile("for(int i=0;i<32;i++){for(int j=0;j<32;j++){}}"),
  ).toThrow(/expansion/);
  expect(() => compile("for(int i=0;i<3;i++){i=1.;}")).toThrow(/assignment/);
});

it("requires loop-local exits and preserves lexical boundaries across helper calls", () => {
  for (const exit of ["break", "continue"]) {
    expect(() =>
      transpileGlsl("vec4 shade(vec2 uv){" + exit + ";return vec4(1.);}"),
    ).toThrow(/requires a loop/);
    expect(() =>
      transpileGlsl(
        "float bad(){" +
          exit +
          ";return 0.;}vec4 shade(vec2 uv){for(int i=0;i<1;i++){float x=bad();}return vec4(0.);}",
      ),
    ).toThrow(/requires a loop/);
  }
});

it("retains vector hyperbolic operations in serialized graph data", () => {
  for (const op of ["sinh", "cosh", "tanh", "asinh", "acosh", "atanh"]) {
    const graph = transpileGlsl(
      `vec4 shade(vec2 uv){return vec4(${op}(uv),0.,1.);}`,
    );
    expect(graph.nodes).toContainEqual(
      expect.objectContaining({ kind: "unary", op }),
    );
    expect(() =>
      analyzeShaderGraph(JSON.parse(JSON.stringify(graph))),
    ).not.toThrow();
  }
});

it("validates component writes with GLSL lane aliases, dimensions and mutability", () => {
  const shader = (write) =>
    transpileGlsl(
      `vec4 shade(vec2 uv){vec3 c=vec3(uv,1.);const vec3 k=c;${write}return vec4(c,1.);}`,
    );
  for (const write of ["c.rg=c.gr;", "c.ts*=0.5;", "if(uv.x>.5){c.b+=c.g;}"])
    expect(() => analyzeShaderGraph(shader(write))).not.toThrow();
  for (const write of [
    "c.rr=uv;",
    "c.w=1.;",
    "c.xr=uv;",
    "c.x=uv;",
    "c.xy=1.;",
    "k.x=0.;",
  ])
    expect(() => shader(write)).toThrow();
});

it("lowers derivative, rounding, inverse-root and two-argument atan overloads", () => {
  for (const [expression, kind, op] of [
    ["dFdx(uv)", "unary", "dFdx"],
    ["dFdy(uv)", "unary", "dFdy"],
    ["fwidth(uv)", "unary", "fwidth"],
    ["round(uv)", "unary", "round"],
    ["trunc(uv)", "unary", "trunc"],
    ["inversesqrt(uv)", "unary", "sqrt"],
    ["atan(uv, vec2(.5))", "binary", "atan2"],
  ]) {
    const graph = transpileGlsl(
      `vec4 shade(vec2 uv){return vec4(${expression},0.,1.);}`,
    );
    expect(graph.nodes).toContainEqual(expect.objectContaining({ kind, op }));
    expect(() =>
      analyzeShaderGraph(JSON.parse(JSON.stringify(graph))),
    ).not.toThrow();
  }
});

it("accepts scalar and vector GLSL faceforward and refraction", () => {
  for (const [name, op] of [
    ["refract", "refract"],
    ["faceforward", "faceForward"],
  ]) {
    for (const scalar of [true, false]) {
      const value = scalar ? "uv.x" : "uv";
      const third = name === "refract" ? "0.75" : value;
      const call = `${name}(${value},${value},${third})`;
      const graph = transpileGlsl(
        `vec4 shade(vec2 uv){return vec4(${scalar ? call : call + ",0.,1."});}`,
      );
      expect(graph.nodes).toContainEqual(
        expect.objectContaining({ kind: "ternary", op }),
      );
      expect(() => analyzeShaderGraph(graph)).not.toThrow();
    }
  }
});

it("allows local assignment to copied input parameters and preserves const inputs", () => {
  const valid = `vec2 ramp(in vec2 point, float scale){point*=scale;return point;}
    vec4 shade(vec2 uv){return vec4(ramp(uv,.25),uv);}`;
  expect(() => analyzeShaderGraph(transpileGlsl(valid))).not.toThrow();
  expect(() =>
    transpileGlsl(valid.replace("in vec2 point", "const in vec2 point")),
  ).toThrow(/read-only/);
});

it("updates copied entry coordinates, including lazy ShaderToy coordinates in a branch", () => {
  for (const source of [
    "vec4 shade(in vec2 uv){uv.yx=uv.xy;return vec4(uv,0.,1.);}",
    "void mainImage(out vec4 dst,in vec2 p){if(iTime>1.){p.xy*=0.5;}dst=vec4(p,0.,1.);}",
  ])
    expect(() => analyzeShaderGraph(transpileGlsl(source))).not.toThrow();
  expect(() =>
    transpileGlsl(
      "vec4 shade(const in vec2 uv){uv*=2.;return vec4(uv,0.,1.);}",
    ),
  ).toThrow(/read-only/);
});

it("snapshots the output on a bare return and preserves later writes on live paths", () => {
  const compile = (body) =>
    transpileGlsl("void mainImage(out vec4 dst,vec2 p){" + body + "}");
  const graph = compile("dst=vec4(0.25); if(p.x<1.){return;} dst+=vec4(0.5);");
  expect(graph.nodes[graph.color]).toMatchObject({
    kind: "ternary",
    op: "choose",
  });
  const [, early, late] = graph.nodes[graph.color].inputs;
  expect(graph.nodes[early].kind).toBe("compose");
  expect(graph.nodes[late]).toMatchObject({
    kind: "binary",
    op: "add",
    left: early,
  });
  expect(() => compile("if(p.x<1.) dst=vec4(1.); return;")).toThrow(
    /initialized output/,
  );
  const shadowed = compile(
    "dst=vec4(0.25);if(p.x<1.){vec4 dst=vec4(1.);return;}dst=vec4(0.);",
  );
  const earlyValue = shadowed.nodes[shadowed.nodes[shadowed.color].inputs[1]];
  expect(shadowed.nodes[earlyValue.parts[0]].value).toEqual([0.25]);
  expect(() => compile("return vec4(1.);")).toThrow();
  expect(() => compile("if(p.x<1.) dst=vec4(0.); dst=vec4(1.);")).not.toThrow();
});

it("bounds runtime loop guards and rejects disjunctions that bypass the static limit", () => {
  const compile = (guard) =>
    transpileGlsl(
      `vec4 shade(vec2 uv){float sum=0.;for(int i=0;i<4 ${guard};++i){sum+=.25;}return vec4(sum);}`,
    );
  expect(() =>
    analyzeShaderGraph(compile("&& float(i) < uv.x*4. && sum < uv.y")),
  ).not.toThrow();
  expect(() => compile("&& sum < uv.x || uv.y > 0.")).toThrow();
  expect(() => compile("|| uv.y > 0.")).toThrow();
});

it("writes helper out parameters back to the caller's variables", () => {
  const graph = transpileGlsl(`
    void plant(out float x) { x = 0.25; }
    void grow(inout float z, in float delta) { z += delta; }
    vec4 shade(vec2 uv) {
      float y;
      plant(y);
      float z = 0.5;
      grow(z, 0.25);
      return vec4(y, z, y * uv.x + z * uv.y, 1.0);
    }
  `);
  const [red, green] = graph.nodes[graph.color].parts;
  expect(graph.nodes[red]).toMatchObject({ kind: "constant", value: [0.25] });
  expect(graph.nodes[green]).toMatchObject({ kind: "binary", op: "add" });
  expect(graph.nodes[graph.nodes[green].left]).toMatchObject({
    kind: "constant",
    value: [0.5],
  });
  expect(graph.nodes[graph.nodes[green].right]).toMatchObject({
    kind: "constant",
    value: [0.25],
  });
  expect(() =>
    analyzeShaderGraph(JSON.parse(JSON.stringify(graph))),
  ).not.toThrow();
});

it("fans output parameters through swizzled caller components", () => {
  const graph = transpileGlsl(`
    void split(in vec2 point, out float low, out float high) {
      low = point.x * 0.5;
      high = 1.0 - low;
    }
    vec4 shade(vec2 uv) {
      vec2 halves;
      split(uv, halves.x, halves.y);
      return vec4(halves, 0.0, 1.0);
    }
  `);
  const halves = graph.nodes[graph.nodes[graph.color].parts[0]];
  const resolve = (id) => {
    const node = graph.nodes[id];
    if (node.kind !== "swizzle") return node;
    const base = resolve(node.source);
    if (base.kind === "compose")
      return resolve(base.parts["xyzw".indexOf(node.pattern)]);
    return base;
  };
  expect(resolve(halves.parts[0])).toMatchObject({
    kind: "binary",
    op: "multiply",
  });
  expect(resolve(halves.parts[1])).toMatchObject({
    kind: "binary",
    op: "subtract",
  });
  expect(() =>
    analyzeShaderGraph(JSON.parse(JSON.stringify(graph))),
  ).not.toThrow();
});

it("merges output parameters written on both sides of a branch and on early returns", () => {
  const branched = transpileGlsl(`
    void pick(out float x, in float c) {
      if (c > 0.5) { x = 1.0; } else { x = 0.0; }
    }
    vec4 shade(vec2 uv) {
      float v;
      pick(v, uv.x);
      return vec4(v, 0.0, 0.0, 1.0);
    }
  `);
  expect(branched.nodes[branched.nodes[branched.color].parts[0]]).toMatchObject(
    {
      kind: "ternary",
      op: "choose",
    },
  );
  const exits = transpileGlsl(`
    void step(out float x, in float c) {
      x = 0.25;
      if (c > 0.5) { x += 0.25; return; }
      x += 0.5;
    }
    vec4 shade(vec2 uv) {
      float v;
      step(v, uv.x);
      return vec4(v, 0.0, 0.0, 1.0);
    }
  `);
  expect(exits.nodes[exits.nodes[exits.color].parts[0]]).toMatchObject({
    kind: "ternary",
    op: "choose",
  });
});

it("rejects invalid output parameter usage", () => {
  const compile = (helpers, call) =>
    transpileGlsl(
      helpers + "vec4 shade(vec2 uv){" + call + "return vec4(1.);}",
    );
  expect(() =>
    compile("void f(out float x){x=1.;}", "float y; f(uv.x + 0.1);"),
  ).toThrow(/assignable/);
  expect(() => compile("void f(){float k=0.;}", "return vec4(0.);")).toThrow(
    /requires an output parameter/,
  );
  expect(() =>
    compile("void f(out float x){x=1.;}", "float y; f(y); return vec4(f(y));"),
  ).toThrow(/cannot be used as a value/);
  expect(() =>
    compile(
      "float f(out float x){return 1.;} float f(in float x){return x;}",
      "float y; f(y);",
    ),
  ).toThrow(/duplicate helper/);
  expect(() =>
    compile("void f(const out float x){x=1.;}", "float y; f(y);"),
  ).toThrow(/const requires an in parameter/);
  expect(() =>
    compile("void f(out float x){return 1.;}", "float y; f(y);"),
  ).toThrow(/cannot return a value/);
});

/**
 * Challenger (C-Team relay, #1385). Evaluates the emitted graph's arithmetic for
 * a given uv instead of only asserting node kinds, so the out-parameter
 * semantics are checked as numbers against a hand-computed GLSL answer.
 */
function evaluateColor(graph, uv = [0, 0]) {
  const values = new Map();
  const binary = (op, a, b) => {
    const width = Math.max(a.length, b.length);
    const apply = {
      add: (x, y) => x + y,
      subtract: (x, y) => x - y,
      multiply: (x, y) => x * y,
      divide: (x, y) => x / y,
      min: (x, y) => Math.min(x, y),
      max: (x, y) => Math.max(x, y),
      step: (x, y) => (y >= x ? 1 : 0),
    }[op];
    if (!apply) throw new Error("challenger evaluator: unsupported op " + op);
    return Array.from({ length: width }, (_, lane) =>
      apply(a[lane % a.length], b[lane % b.length]),
    );
  };
  const valueOf = (id) => {
    if (values.has(id)) return values.get(id);
    const node = graph.nodes[id];
    let result;
    switch (node.kind) {
      case "constant":
        result = [...node.value];
        break;
      case "attribute":
        result = [...uv];
        break;
      case "compose":
        result = node.parts.flatMap(valueOf);
        break;
      case "swizzle":
        result = [...node.pattern].map(
          (letter) => valueOf(node.source)["xyzw".indexOf(letter)],
        );
        break;
      case "unary":
        if (node.op !== "negate") throw new Error("unary " + node.op);
        result = valueOf(node.source).map((value) => -value);
        break;
      case "binary":
        result = binary(node.op, valueOf(node.left), valueOf(node.right));
        break;
      case "ternary":
        if (node.op !== "choose") throw new Error("ternary " + node.op);
        result =
          valueOf(node.inputs[0])[0] !== 0
            ? valueOf(node.inputs[1])
            : valueOf(node.inputs[2]);
        break;
      case "mix": {
        const a = valueOf(node.a),
          b = valueOf(node.b),
          t = valueOf(node.t);
        result = a.map(
          (value, lane) =>
            value * (1 - t[lane % t.length]) + b[lane] * t[lane % t.length],
        );
        break;
      }
      default:
        throw new Error("challenger evaluator: unsupported kind " + node.kind);
    }
    values.set(id, result);
    return result;
  };
  return valueOf(graph.color);
}

it("out parameters read as zero of their type on every call, inout reads the argument", () => {
  // GLSL: an out argument's incoming value is discarded, so the second call
  // starts at zero again; an inout argument resumes from the caller's value.
  const graph = transpileGlsl(`
    void plant(out float x) { x += 0.25; }
    void grow(inout float y) { y += 0.25; }
    vec4 shade(vec2 uv) {
      float p = 5.0;
      plant(p);
      float first = p;
      plant(p);
      float q = 0.5;
      grow(q);
      float second = q;
      grow(q);
      return vec4(first, p, second, q);
    }
  `);
  expect(evaluateColor(graph)).toEqual([0.25, 0.25, 0.75, 1]);
});

it("writes out parameters back inside a caller loop and a caller branch", () => {
  // Two iterations of an out that accumulates must still read 0.25, because an
  // out argument is re-zeroed per call; three inout iterations accumulate.
  const loop = transpileGlsl(`
    void bump(out float x) { x += 0.25; }
    void add(inout float y) { y += 0.25; }
    vec4 shade(vec2 uv) {
      float v = 0.0;
      for (float i = 0.0; i < 2.0; i += 1.0) { bump(v); }
      float w = 0.5;
      for (float i = 0.0; i < 3.0; i += 1.0) { add(w); }
      return vec4(v, w, 0.0, 1.0);
    }
  `);
  expect(evaluateColor(loop)).toEqual([0.25, 1.25, 0, 1]);
  const guarded = transpileGlsl(`
    void plant(out float x) { x = 0.75; }
    vec4 shade(vec2 uv) {
      float v = 0.1;
      if (uv.x > 0.5) { plant(v); }
      return vec4(v, 0.0, 0.0, 1.0);
    }
  `);
  expect(evaluateColor(guarded, [0.1, 0.5])).toEqual([0.1, 0, 0, 1]);
  expect(evaluateColor(guarded, [0.9, 0.5])).toEqual([0.75, 0, 0, 1]);
});

it("writes a helper out parameter into one swizzled caller component only", () => {
  const graph = transpileGlsl(`
    void low(out float x) { x += 0.25; }
    void high(out vec2 v) { v = vec2(0.9, 0.8); }
    vec4 shade(vec2 uv) {
      vec4 q = vec4(0.1, 0.2, 0.3, 0.4);
      low(q.y);
      vec2 pair = vec2(0.5, 0.6);
      high(pair);
      return vec4(q.x, q.y, q.z, pair.y);
    }
  `);
  // inout-free: low accumulates onto the zero an out starts from, so q.y is
  // 0.25 rather than 0.45; the untouched lanes keep their initial values.
  expect(evaluateColor(graph)).toEqual([0.1, 0.25, 0.3, 0.8]);
});

it("threads nested helper calls and several out targets through one call", () => {
  const graph = transpileGlsl(`
    void inner(out float x) { x = 0.5; }
    void outer(out float y) { float t; inner(t); y = t + 0.25; }
    void three(in float k, out float a, out float b, out float c) {
      a = k; b = k * 2.0; c = k * 3.0;
    }
    vec4 shade(vec2 uv) {
      float v;
      outer(v);
      float p; float q; float r;
      three(0.25, p, q, r);
      return vec4(v, p, q, r);
    }
  `);
  expect(evaluateColor(graph)).toEqual([0.75, 0.25, 0.5, 0.75]);
});

it("writes out parameters back from a loop body and an early return in the helper", () => {
  // The helper's own loop and its divergent early return are separate from the
  // caller's control flow; both must reach the caller's variable.
  const looped = transpileGlsl(`
    void acc(out float x) { for (float i = 0.0; i < 3.0; i += 1.0) { x += 0.25; } }
    vec4 shade(vec2 uv) { float v; acc(v); return vec4(v, 0.0, 0.0, 1.0); }
  `);
  expect(evaluateColor(looped)).toEqual([0.75, 0, 0, 1]);
  const exited = transpileGlsl(`
    void step(out float x, in float c) {
      x = 0.25;
      if (c > 0.5) {
        if (c > 0.75) { x = 0.5; return; }
        x = 0.25;
      }
      x += 0.125;
    }
    vec4 shade(vec2 uv) { float v; step(v, uv.x); return vec4(v, 0.0, 0.0, 1.0); }
  `);
  expect(evaluateColor(exited, [0.9, 0.5])).toEqual([0.5, 0, 0, 1]);
  expect(evaluateColor(exited, [0.6, 0.5])).toEqual([0.375, 0, 0, 1]);
  expect(evaluateColor(exited, [0.1, 0.5])).toEqual([0.375, 0, 0, 1]);
});

it("gates an out-parameter write in a ternary arm and a short-circuit condition", () => {
  // GLSL evaluates one arm of ?:, and stops an && / || chain at the first
  // decisive operand, so a helper called there must not write back on the
  // lanes that skip it. Write-back is multiplied by the same effectMask as
  // the surrounding selection or conjunction.
  const ternarySource = `
    float side(out float x) { x = 1.0; return 0.0; }
    vec4 shade(vec2 uv) {
      float v = 0.5;
      float r = uv.x > 0.5 ? side(v) : 0.25;
      return vec4(r, v, 0.0, 1.0);
    }
  `;
  const ternary = transpileGlsl(ternarySource);
  // uv.x = 0.1 takes the else arm, so `side` never runs and v stays 0.5.
  expect(evaluateColor(ternary, [0.1, 0.5])).toEqual([0.25, 0.5, 0, 1]);
  expect(evaluateColor(ternary, [0.9, 0.5])).toEqual([0, 1, 0, 1]);
  const andSource = `
    float side(out float x) { x = 1.0; return 1.0; }
    vec4 shade(vec2 uv) {
      float v = 0.5;
      float r = 0.0;
      if (uv.x < 0.5 && side(v) > 0.5) { r = 1.0; }
      return vec4(r, v, 0.0, 1.0);
    }
  `;
  const conjunction = transpileGlsl(andSource);
  expect(evaluateColor(conjunction, [0.1, 0.5])).toEqual([1, 1, 0, 1]);
  // uv.x = 0.9 fails the left operand, so the && chain never calls `side`.
  expect(evaluateColor(conjunction, [0.9, 0.5])).toEqual([0, 0.5, 0, 1]);
});

it("gates nested ternary arms, helpers in both arms, and an || right-side write", () => {
  const nested = transpileGlsl(`
    float a(out float x) { x = 1.0; return 0.1; }
    float b(out float x) { x = 0.75; return 0.2; }
    vec4 shade(vec2 uv) {
      float v = 0.5;
      float r = uv.x > 0.5 ? (uv.y > 0.5 ? a(v) : b(v)) : 0.25;
      return vec4(r, v, 0.0, 1.0);
    }
  `);
  // Outer else: neither helper runs.
  expect(evaluateColor(nested, [0.1, 0.1])).toEqual([0.25, 0.5, 0, 1]);
  expect(evaluateColor(nested, [0.1, 0.9])).toEqual([0.25, 0.5, 0, 1]);
  // Outer then, inner else: only b writes.
  expect(evaluateColor(nested, [0.9, 0.1])).toEqual([0.2, 0.75, 0, 1]);
  // Outer then, inner then: only a writes.
  expect(evaluateColor(nested, [0.9, 0.9])).toEqual([0.1, 1, 0, 1]);
  const both = transpileGlsl(`
    float a(out float x) { x = 1.0; return 0.1; }
    float b(out float x) { x = 0.25; return 0.2; }
    vec4 shade(vec2 uv) {
      float v = 0.5;
      float r = uv.x > 0.5 ? a(v) : b(v);
      return vec4(r, v, 0.0, 1.0);
    }
  `);
  expect(evaluateColor(both, [0.1, 0.5])).toEqual([0.2, 0.25, 0, 1]);
  expect(evaluateColor(both, [0.9, 0.5])).toEqual([0.1, 1, 0, 1]);
  const disjunction = transpileGlsl(`
    float side(out float x) { x = 1.0; return 1.0; }
    vec4 shade(vec2 uv) {
      float v = 0.5;
      float r = 0.0;
      if (uv.x > 0.5 || side(v) > 0.5) { r = 1.0; }
      return vec4(r, v, 0.0, 1.0);
    }
  `);
  // Left operand is true, so the || never evaluates side and v stays 0.5.
  expect(evaluateColor(disjunction, [0.9, 0.5])).toEqual([1, 0.5, 0, 1]);
  // Left operand is false, so the right side writes.
  expect(evaluateColor(disjunction, [0.1, 0.5])).toEqual([1, 1, 0, 1]);
});

it("writes out parameters back from a braceless if body and rejects a value-context void call", () => {
  // GLSL allows a statement body without braces; the write-back must still
  // land inside the branch mask, and a void helper used as a value must stay a
  // located SyntaxError rather than becoming a silently dropped call.
  const graph = transpileGlsl(`
    void plant(out float x) { x = 0.5; }
    vec4 shade(vec2 uv) {
      float v = 0.1;
      if (uv.x > 0.5) plant(v);
      return vec4(v, 0.0, 0.0, 1.0);
    }
  `);
  expect(evaluateColor(graph, [0.1, 0.5])).toEqual([0.1, 0, 0, 1]);
  expect(evaluateColor(graph, [0.9, 0.5])).toEqual([0.5, 0, 0, 1]);
  expect(() =>
    transpileGlsl(
      "void f(out float x){x=1.;} vec4 shade(vec2 uv){ float y; float z = f(y); return vec4(z); }",
    ),
  ).toThrow(/cannot be used as a value/);
});

it("rejects a non-void helper with a bare return instead of throwing a TypeError", () => {
  // Regression guard: a bare `return;` in a value-returning helper or entry
  // point used to reach the graph builder with no value, which surfaced as a
  // TypeError from the builder rather than a located GLSL SyntaxError.
  for (const source of [
    "vec4 shade(vec2 uv){ return; }",
    "vec4 shade(vec2 uv){ if (uv.x > 0.5) { return; } return vec4(1.); }",
    "float f(){ return; } vec4 shade(vec2 uv){ return vec4(f()); }",
  ]) {
    expect(() => transpileGlsl(source)).toThrow(SyntaxError);
    expect(() => transpileGlsl(source)).toThrow(
      /GLSL \d+:\d+: return requires a value/,
    );
  }
});

it("computes the browser out-parameter fixture's lanes from the shipped GLSL", () => {
  // Oracle for tests/browser/fixtures/offline-glsl-outparam-check.ts: the spec
  // hard-codes `[0.25, 0.75, 0.5*u*v + (1 - 0.5*u)*u, 1]` per channel. Read the
  // fixture the fixture runner compiles and check the emitted graph agrees on
  // every one of its 16 pixel centres, so a fixture edit cannot leave the spec
  // asserting a formula the GLSL no longer implements.
  const source = readFileSync(
    fileURLToPath(
      new URL(
        "../../../tests/browser/fixtures/transpiler-outparams.glsl",
        import.meta.url,
      ),
    ),
    "utf8",
  );
  const graph = transpileGlsl(source);
  for (let pixel = 0; pixel < 16; pixel++) {
    const u = ((pixel % 4) + 0.5) / 4,
      v = (Math.floor(pixel / 4) + 0.5) / 4;
    const expected = [0.25, 0.75, 0.5 * u * v + (1 - 0.5 * u) * u, 1];
    expect(evaluateColor(graph, [u, v])).toEqual(expected);
  }
});

it("resolves globals in helper scope when an entry parameter or a local shadows the name", () => {
  for (const shaderToy of [false, true]) {
    function program(parameter, local) {
      const helper = `const int coords = 2; uniform float gain;
        float use(float x){return gain*x+float(coords);}`;
      const body = `float ${local} = ${parameter}.x; `;
      return (
        helper +
        (shaderToy
          ? `void mainImage(out vec4 result,in vec2 ${parameter}){${body}result=vec4(use(${local}));}`
          : `vec4 shade(vec2 ${parameter}){${body}return vec4(use(${local}));}`)
      );
    }
    expect(transpileGlsl(program("coords", "gain"))).toEqual(
      transpileGlsl(program("pixel", "localGain")),
    );
  }
  expect(() =>
    transpileGlsl(`uniform sampler2D image;
    vec4 shade(vec2 uv){float image=1.0;return texture(image,uv);}`),
  ).toThrow(/expected declared sampler2D/);
  expect(() =>
    transpileGlsl("void mainImage(out vec4 p,in vec2 p){p=vec4(1.0);}"),
  ).toThrow(/duplicate entry parameter/);
});

it("requires a proven fixed cap in the direction of a runtime-bounded loop", () => {
  const compile = (test, first = "0.0", step = "++", declarations = "") =>
    transpileGlsl(`
    uniform float count;
    vec4 shade(vec2 uv){ ${declarations} float result=0.0;
      for(float i=${first}; ${test}; i${step}){result+=1.0;}
      return vec4(result);}
  `);
  for (const test of [
    "i < count",
    "i < max(count,4.0)",
    "i < min(count,uv.x)",
    "i < min(count,4.0)+4.0",
    "i < min(count,65.0)",
    "i < min(count,2.25)",
    "i < min(count, float(i))",
  ])
    expect(() => compile(test)).toThrow();
  expect(() => compile("i > min(count,0.0)", "6.0", "--")).toThrow();
  expect(() =>
    compile("i <= min(count,limit)", "0.0", "++", "float limit=4.0;"),
  ).toThrow();
  expect(() => compile("i < min(0.0,uv)")).toThrow();
  expect(() =>
    transpileGlsl(
      "float min(float a,float b){return 100.;} vec4 shade(vec2 uv){float x=0.;for(float i=0.;i<min(1.,uv.x);i++){x+=1.;}return vec4(x);}",
    ),
  ).toThrow(/builtin/);
  expect(() => compile("i < min(count,64.0)")).not.toThrow();
});

it("returns the output slot even when a nested block shadows its name", () => {
  const graph = transpileGlsl(`
    void grow(inout float x, float u) {
      x += 0.25;
      if (u > 0.5) { float x = 1.; return; }
      x += 0.25;
    }
    vec4 shade(vec2 uv) {
      float v = 0.25;
      grow(v, uv.x);
      return vec4(v);
    }
  `);
  expect(evaluateColor(graph, [1, 0])).toEqual([0.5, 0.5, 0.5, 0.5]);
  expect(evaluateColor(graph)).toEqual([0.75, 0.75, 0.75, 0.75]);
});

it("commits helper writes only for evaluated loop guards, including the first false guard", () => {
  const graph = transpileGlsl(`
    float bump(inout float x) { x += 1.; return x; }
    vec4 shade(vec2 uv) {
      float n = 0.;
      float sum = 0.;
      for(int i=0; i<4 && uv.x>0. && bump(n)<3.; ++i) {
        sum += n;
      }
      return vec4(n, sum, 0., 1.);
    }
  `);
  expect(evaluateColor(graph, [1, 0])).toEqual([3, 3, 0, 1]);
  expect(evaluateColor(graph)).toEqual([0, 0, 0, 1]);
});

it("evaluates a capped bound through continue and completion but stops at break", () => {
  const graph = transpileGlsl(`
    float count(inout float n) { n += 1.; return 8.; }
    vec4 shade(vec2 uv) {
      float n = 0.;
      for (float i=0.; i<min(3.,count(n)); ++i) {
        if (uv.x>0.) { break; }
        continue;
      }
      for(int j=0;j<0 && count(n)>0.;++j) {}
      return vec4(n);
    }
  `);
  expect(evaluateColor(graph, [1, 0])).toEqual([1, 1, 1, 1]);
  expect(evaluateColor(graph)).toEqual([4, 4, 4, 4]);
});
