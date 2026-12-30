import { expect, it } from "vitest";
import {
  MAX_SHADER_GRAPH_NODES,
  ShaderGraphBuilder,
  shaderFn,
  shaderGetCurrentStack,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import {
  Fn,
  If,
  Switch,
  Stack,
  float,
  int,
  uint,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "../src/compat/tsl.js";

function compile(value, builder = new ShaderGraphBuilder("screen")) {
  builder.output.color = vec4(value).build(builder);
  const graph = builder.graph();
  const copy = JSON.parse(JSON.stringify(graph));
  expect(emitShaderGraphGlsl(copy).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(copy).code).toBeTruthy();
  return copy;
}
const sample = (graph, x, y = 0) => evaluateScreenGraph(graph, { uv: [x, y] });

it("commits only the selected writes, with nested updates and immutable stack snapshots", () => {
  const calls = [];
  const shade = Fn(([x]) => {
    const a = float(1).toVar(),
      b = float(4).toVar();
    const original = Stack(a);
    If(x.greaterThan(0.5), () => {
      calls.push("then");
      a.addAssign(1);
      b.addAssign(a);
      If(x.greaterThan(0.75), () => {
        a.mulAssign(b);
      }).Else(() => {
        b.assign(a);
      });
    })
      .ElseIf(x.greaterThan(0.25), () => {
        calls.push("second");
        b.subAssign(2);
      })
      .Else(() => {
        calls.push("fallback");
        b.assign(a.add(10));
      });
    const atBranch = a.toStack();
    a.addAssign(b);
    return vec4(a, b, original, atBranch);
  });
  const graph = compile(shade(uv().x));
  expect(calls).toEqual(["then", "second", "fallback"]);
  expect(sample(graph, 1)).toEqual([18, 6, 1, 12]);
  expect(sample(graph, 0.6)).toEqual([4, 2, 1, 2]);
  expect(sample(graph, 0.5)).toEqual([3, 2, 1, 1]);
  expect(sample(graph, 0.1)).toEqual([12, 11, 1, 1]);
});

it("selects the first matching conditional result without evaluating a callback per fragment", () => {
  const grade = Fn(([x]) =>
    If(x.greaterThan(0.8), () => 3)
      .ElseIf(x.greaterThan(0.6), () => 2)
      .ElseIf(x.greaterThan(0.4), () => 1)
      .Else(() => 0),
  );
  const choose = Fn(([x]) =>
    If(x, () => vec3(0, 1, 0)).Else(() => vec3(1, 0, 0)),
  );
  const graph = compile(vec4(choose(uv().x), grade(uv().x)));
  expect(sample(graph, 1)).toEqual([0, 1, 0, 3]);
  expect(sample(graph, 0.7)).toEqual([0, 1, 0, 2]);
  expect(sample(graph, 0.5)).toEqual([0, 1, 0, 1]);
  expect(sample(graph, 0)).toEqual([1, 0, 0, 0]);
  expect(sample(graph, -1)).toEqual([0, 1, 0, 0]);
});

it("pins the switch key, groups fractional and live labels, handles overlap and preserves unassigned components", () => {
  const byKey = Fn(([key]) => {
    const c = key.toVar();
    Switch(c)
      .Case(0.25, uv().y, () => c.assign(1))
      .Case(1, 0.25, () => c.assign(2))
      .Default(() => {
        c.mulAssign(3);
      });
    Switch(c).Case(2, () => {
      c.addAssign(5);
    });
    const out = Switch(key)
      .Case(0.25, () => 3)
      .Case(1, () => 5)
      .Default(() => 8);
    return vec4(
      c,
      out,
      Switch(key).Default(() => 4),
      key,
    );
  });
  const graph = compile(byKey(uv().x));
  expect(sample(graph, 0.25)).toEqual([1, 3, 4, 0.25]);
  expect(sample(graph, 1)).toEqual([7, 5, 4, 1]);
  expect(sample(graph, 1, 1)).toEqual([1, 5, 4, 1]);
  expect(sample(graph, 0.5)).toEqual([1.5, 8, 4, 0.5]);
});

it("supports signed and unsigned case words without rounding through floating point", () => {
  for (const [word, key] of [
    [int, -2147483647],
    [uint, 4294967295],
  ]) {
    const graph = compile(
      Fn(() =>
        Switch(word(key))
          .Case(key - 1, word(key), () =>
            If(word(1), () => word(6)).Else(() => word(7)),
          )
          .Default(() => word(0))
          .toFloat(),
      )(),
    );
    expect(graph.nodes.filter((n) => n.op === "bitXor")).toHaveLength(2);
    expect(
      graph.nodes.some((n) => n.kind === "constant" && n.value[0] === key),
    ).toBe(true);
  }
  expect(() =>
    compile(
      Fn(() =>
        Switch(uint(1))
          .Case(int(1), () => 2)
          .Default(() => 0),
      )(),
    ),
  ).toThrow(/matching integer/);
  expect(() =>
    compile(
      Fn(() =>
        Switch(uint(1))
          .Case(1.25, () => 2)
          .Default(() => 0),
      )(),
    ),
  ).toThrow();
});

it("discards failed writes and restores the ambient native stack on exceptions", () => {
  const b = new ShaderGraphBuilder("screen");
  const safe = Fn(() => {
    const x = float(2).toVar();
    const previous = shaderGetCurrentStack();
    expect(() =>
      If(true, () => {
        x.assign(3);
        If(true, () => x.mulAssign(7));
        throw Error("failed local");
      }),
    ).toThrow(/failed local/);
    expect(shaderGetCurrentStack()).toBe(previous);
    If(true, () => {
      x.addAssign(1);
    });
    return x;
  });
  const value = shaderFn(b, (parent) => {
    const result = safe().build(b);
    expect(shaderGetCurrentStack()).toBe(parent);
    return result;
  });
  expect(shaderGetCurrentStack()).toBeNull();
  b.output.color = b.vec4(value, value, value, 1);
  expect(sample(b.graph(), 0)).toEqual([3, 3, 3, 1]);
  const gate = uniform(0.5);
  const invalidUpdate = Fn(() => {
    If(false, () => {
      gate.value = 0;
    });
    return gate;
  });
  expect(() => compile(invalidUpdate())).toThrow(/uniform/);
  expect(gate.value).toBe(0.5);
  gate.value = 0.75;
  expect(gate.value).toBe(0.75);
  const outer = float(3).toVar();
  const bad = Fn(() => {
    If(true, () => outer.assign(9));
    return outer;
  });
  expect(() => compile(bad())).toThrow(/active Fn/);
  expect(shaderGetCurrentStack()).toBeNull();
  expect(sample(compile(outer), 0)).toEqual([3, 3, 3, 3]);
  const escaped = Fn(() => {
    const local = float(2).toVar();
    If(false, () => Fn(() => local.assign(8))());
    return local;
  });
  expect(() => compile(escaped())).toThrow(/active Fn/);
});

it("rejects cross-builder and escaped writes while keeping ordinary top-level variables writable", () => {
  const outer = float(1).toVar();
  const mutate = Fn(() => {
    outer.addAssign(1);
    return outer;
  })();
  for (let i = 0; i < 2; i++) {
    expect(() => compile(mutate)).toThrow(/active Fn/);
    expect(sample(compile(outer), 0)).toEqual([1, 1, 1, 1]);
  }

  let saved;
  const local = Fn(([input]) => {
    const x = input.toVar();
    x.addAssign(2);
    saved = x;
    return x;
  })(outer);
  outer.assign(3).mulAssign(2);
  for (let i = 0; i < 2; i++) {
    expect(sample(compile(vec4(local, outer, 0, 1)), 0)).toEqual([3, 6, 0, 1]);
    expect(() => saved.assign(7)).toThrow(/active Fn/);
    expect(() => saved.incrementBefore()).toThrow(/active Fn/);
    expect(() => compile(Fn(() => saved.subAssign(2))())).toThrow(/active Fn/);
  }
});

it("isolates nested Fn and Stack writes even without a branch", () => {
  const gate = uniform(0.5);
  const result = Fn(() => {
    const x = float(2).toVar();
    const inner = Fn(() => x.addAssign(5));
    expect(() => Stack(inner())).toThrow(/active Fn/);
    const read = Stack(Fn(() => x.mul(3))());
    x.addAssign(1);
    return vec4(x, read, 0, 1);
  })();
  expect(sample(compile(result), 0)).toEqual([3, 6, 0, 1]);
  expect(sample(compile(result), 0)).toEqual([3, 6, 0, 1]);
  const edit = Fn(() => {
    gate.value += 1;
    return gate;
  })();
  expect(() => compile(edit)).toThrow(/uniform/);
  expect(gate.value).toBe(0.5);
  gate.value = 0.25;
  expect(gate.value).toBe(0.25);
});

it("keeps toVar assignment statements with unrelated callback result widths independent", () => {
  const mixed = Fn(([x]) => {
    const a = float(0).toVar(),
      b = vec3(1).toVar();
    If(x, () => a.assign(2)).Else(() => b.mulAssign(4));
    return vec4(b, a);
  });
  const graph = compile(mixed(uv().x));
  expect(sample(graph, 1)).toEqual([1, 1, 1, 2]);
  expect(sample(graph, 0)).toEqual([4, 4, 4, 0]);
});

it("rejects use outside Fn, malformed labels, string expressions and stale or closed fluent chains", () => {
  expect(() => Stack(1)).toThrow(/active Fn/);
  expect(() => If(1, () => 1)).toThrow(/active Fn/);
  expect(() => Switch(0)).toThrow(/active Fn/);
  for (const [body, pattern] of [
    [() => If(vec2(0), () => 1), /scalar/],
    [() => Switch(vec3(0)), /scalar/],
    [() => Switch(0).Case(vec2(1), () => 1), /requires two floats/],
    [() => If(1, "code"), /callback/],
    [() => If(1, () => "code"), /operand/],
    [() => Switch(0).Case(() => 0), /labels/],
    [
      () =>
        Switch(0).Case(...Array(MAX_SHADER_GRAPH_NODES + 1).fill(1), () => 2),
      /labels/,
    ],
    [() => Switch(0).Case(1, true), /callback/],
    [
      () => {
        const chain = If(true, () => 1);
        chain.Else(() => 0);
        return chain.Else(() => 2);
      },
      /closed/,
    ],
    [
      () => {
        const chain = Switch(1);
        return If(true, () => chain.Default(() => 1)).Else(() => 0);
      },
      /declaring branch/,
    ],
  ])
    expect(() => compile(Fn(body)())).toThrow(pattern);
  let stale;
  compile(
    Fn(() => {
      stale = If(true, () => 1);
      return 1;
    })(),
  );
  expect(() => stale.Else(() => 2)).toThrow(/active Fn/);
  expect(() => compile(Fn(() => stale.Else(() => 2))())).toThrow(/closed/);
});

it("bounds nesting and the generated graph before constructing oversized chains", () => {
  const recurse = () => If(true, recurse);
  expect(() => compile(Fn(recurse)())).toThrow(/nesting/);
  const long = Fn(() => {
    const test = If(true, () => 0);
    for (let i = 0; i < MAX_SHADER_GRAPH_NODES; i++)
      test.ElseIf(false, () => 0);
    return test.Else(() => 0);
  });
  expect(() => compile(long())).toThrow(/nodes exceed the limit/);
});
