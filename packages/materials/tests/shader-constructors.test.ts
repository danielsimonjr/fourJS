import { Matrix3, Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderBool,
  shaderBvec2,
  shaderBvec3,
  shaderBvec4,
  shaderColor,
  shaderConvert,
  shaderDefined,
  shaderElement,
  shaderFloat,
  shaderInt,
  shaderIvec2,
  shaderIvec3,
  shaderIvec4,
  shaderMat2,
  shaderMat3,
  shaderMat4,
  shaderSplit,
  shaderUint,
  shaderUvec2,
  shaderUvec3,
  shaderUvec4,
  shaderVec2,
  shaderVec3,
  shaderVec4,
} from "../src/index.js";

function screenBuilder(): ShaderGraphBuilder {
  return new ShaderGraphBuilder("screen");
}

it("matches r187 defined() on host values and embedded constant nodes", () => {
  // Answers from three r187's defined()
  for (const [value, answer] of [
    [0, false],
    [0.25, true],
    [false, false],
    [true, true],
    ["", false],
  ] as const) {
    expect(shaderDefined(value)).toBe(answer);
  }
  const builder = screenBuilder();
  const live = shaderFloat(builder, 0);
  expect(shaderDefined(live, builder)).toBe(false);
  const nonzero = shaderFloat(builder, 0.125);
  expect(shaderDefined(nonzero, builder)).toBe(true);
  expect(shaderDefined({ isNode: true })).toBe(true);
  const zeroConst = shaderFloat(builder, 0);
  expect(shaderDefined(zeroConst, builder)).toBe(false);
});

it("covers TSL scalar and vector constructors", () => {
  const b = screenBuilder();
  const checks: Array<[string, ReturnType<typeof b.typeOf>]> = [
    [b.typeOf(shaderFloat(b)), "float"],
    [b.typeOf(shaderFloat(b, 2.5)), "float"],
    [b.typeOf(shaderFloat(b, shaderInt(b, 3))), "float"],
    [b.typeOf(shaderInt(b)), "int"],
    [b.typeOf(shaderInt(b, -4)), "int"],
    [b.typeOf(shaderInt(b, 1, 2)), "ivec2"],
    [b.typeOf(shaderInt(b, 1, 2, 3)), "ivec3"],
    [b.typeOf(shaderInt(b, 1, 2, 3, 4)), "ivec4"],
    [b.typeOf(shaderUint(b)), "uint"],
    [b.typeOf(shaderUint(b, 7)), "uint"],
    [b.typeOf(shaderUint(b, 2, 3)), "uvec2"],
    [b.typeOf(shaderBool(b)), "float"],
    [b.typeOf(shaderBool(b, true)), "float"],
    [b.typeOf(shaderBool(b, shaderFloat(b, 0))), "float"],
    [b.typeOf(shaderColor(b)), "vec3"],
    [b.typeOf(shaderColor(b, 1, 0, 0)), "vec3"],
    [b.typeOf(shaderColor(b, shaderVec4(b, 1, 0.5, 0.25, 1))), "vec3"],
    [b.typeOf(shaderColor(b, shaderFloat(b, 0.5))), "vec3"],
    [b.typeOf(shaderVec2(b, 0.1, 0.2)), "vec2"],
    [b.typeOf(shaderIvec2(b)), "ivec2"],
    [b.typeOf(shaderIvec2(b, 1)), "ivec2"],
    [b.typeOf(shaderUvec2(b, 2, 3)), "uvec2"],
    [b.typeOf(shaderBvec2(b, true, false)), "vec2"],
    [b.typeOf(shaderBvec2(b, shaderFloat(b, 1))), "vec2"],
    [b.typeOf(shaderVec3(b, 1, 2, 3)), "vec3"],
    [b.typeOf(shaderIvec3(b, -1, 0, 2)), "ivec3"],
    [b.typeOf(shaderUvec3(b, 1, 1, 1)), "uvec3"],
    [b.typeOf(shaderBvec3(b)), "vec3"],
    [b.typeOf(shaderVec4(b, 1, 2, 3, 4)), "vec4"],
    [b.typeOf(shaderIvec4(b, 0, 0, 0, 0)), "ivec4"],
    [b.typeOf(shaderUvec4(b, 5)), "uvec4"],
    [b.typeOf(shaderBvec4(b, shaderFloat(b, 1))), "vec4"],
    [b.typeOf(shaderBvec4(b, false, true, false, true)), "vec4"],
  ];
  for (const [type, expected] of checks) expect(type).toBe(expected);
  expect(() => shaderFloat(b, 1, 2)).toThrow(/at most one/);
  expect(b.typeOf(shaderFloat(b, shaderFloat(b, 1)))).toBe("float");
  expect(b.typeOf(shaderFloat(b, shaderUint(b, 4)))).toBe("float");
  expect(b.typeOf(shaderFloat(b, shaderVec2(b, 1, 2)))).toBe("vec2");
  expect(b.typeOf(shaderBool(b, shaderVec2(b, 1, 0)))).toBe("vec2");
  expect(b.typeOf(shaderColor(b, shaderVec3(b, 0.2, 0.3, 0.4)))).toBe("vec3");
  expect(b.typeOf(shaderIvec2(b, 4, 5))).toBe("ivec2");
  expect(b.typeOf(shaderUvec2(b))).toBe("uvec2");
  expect(b.typeOf(shaderUvec2(b, 9))).toBe("uvec2");
  expect(b.typeOf(shaderBvec2(b))).toBe("vec2");
  expect(b.typeOf(shaderBvec2(b, true))).toBe("vec2");
  expect(b.typeOf(shaderIvec3(b))).toBe("ivec3");
  expect(b.typeOf(shaderIvec3(b, 2))).toBe("ivec3");
  expect(b.typeOf(shaderUvec3(b))).toBe("uvec3");
  expect(b.typeOf(shaderUvec3(b, 4))).toBe("uvec3");
  expect(b.typeOf(shaderBvec3(b, true))).toBe("vec3");
  expect(b.typeOf(shaderBvec3(b, 1))).toBe("vec3");
  expect(b.typeOf(shaderIvec4(b))).toBe("ivec4");
  expect(b.typeOf(shaderIvec4(b, 2))).toBe("ivec4");
  expect(b.typeOf(shaderUvec4(b))).toBe("uvec4");
  expect(b.typeOf(shaderBvec4(b))).toBe("vec4");
  expect(b.typeOf(shaderBvec4(b, true))).toBe("vec4");
});

it("covers matrix constructors, convert, split, and element", () => {
  const b = screenBuilder();
  const m2 = shaderMat2(b, [1, 0], [0, 1]);
  const m3 = shaderMat3(b);
  const m3literal = shaderMat3(b, 2);
  const m3cols = shaderMat3(
    b,
    shaderVec3(b, 1, 0, 0),
    shaderVec3(b, 0, 1, 0),
    shaderVec3(b, 0, 0, 1),
  );
  const m3nine = shaderMat3(
    b,
    ...Array.from({ length: 9 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
  );
  const m3matrix = shaderMat3(b, [...new Matrix3().elements]);
  const m4 = shaderMat4(b);
  const m4literal = shaderMat4(b, 1);
  const m4cols = shaderMat4(
    b,
    shaderVec4(b, 1, 0, 0, 0),
    shaderVec4(b, 0, 1, 0, 0),
    shaderVec4(b, 0, 0, 1, 0),
    shaderVec4(b, 0, 0, 0, 1),
  );
  expect(b.typeOf(shaderMat4(b, [...new Matrix4().elements]))).toBe("mat4");
  const m3array = shaderMat3(b, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const m3diag = shaderMat3(b, 0.5);
  const m3expr = shaderMat3(b, m3);
  const m4sixteen = shaderMat4(
    b,
    ...Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0)),
  );
  const m4array = shaderMat4(b, Array.from(new Matrix4().elements));
  const m4expr = shaderMat4(b, m4);
  expect(b.typeOf(m2)).toBe("mat2");
  expect(b.typeOf(m3)).toBe("mat3");
  expect(b.typeOf(m3literal)).toBe("mat3");
  expect(b.typeOf(m3cols)).toBe("mat3");
  expect(b.typeOf(m3nine)).toBe("mat3");
  expect(b.typeOf(m3matrix)).toBe("mat3");
  expect(b.typeOf(m4)).toBe("mat4");
  expect(b.typeOf(m4literal)).toBe("mat4");
  expect(b.typeOf(m4cols)).toBe("mat4");
  expect(b.typeOf(m3array)).toBe("mat3");
  expect(b.typeOf(m3diag)).toBe("mat3");
  expect(b.typeOf(m3expr)).toBe("mat3");
  expect(b.typeOf(m4sixteen)).toBe("mat4");
  expect(b.typeOf(m4array)).toBe("mat4");
  expect(b.typeOf(m4expr)).toBe("mat4");
  expect(() => shaderMat3(b, 1, 2)).toThrow(/mat3 requires/);
  expect(() => shaderMat4(b, 1, 2, 3)).toThrow(/mat4 requires/);

  const source = shaderVec4(b, 0.2, 0.45, 0.7, 0.15);
  expect(b.typeOf(shaderConvert(b, source, "vec3|color"))).toBe("vec3");
  expect(b.typeOf(shaderConvert(b, shaderInt(b, 2), "float"))).toBe("float");
  expect(b.typeOf(shaderConvert(b, shaderUint(b, 1), "float"))).toBe("float");
  expect(b.typeOf(shaderConvert(b, shaderIvec2(b, 1, 2), "vec2"))).toBe("vec2");
  expect(b.typeOf(shaderConvert(b, shaderFloat(b, 0.5), "int"))).toBe("int");
  expect(b.typeOf(shaderConvert(b, shaderVec2(b, 0.1, 0.2), "ivec2"))).toBe(
    "ivec2",
  );
  expect(() => shaderConvert(b, shaderVec4(b, 1, 2, 3, 4), "float")).toThrow(
    /cannot map/,
  );
  expect(b.typeOf(shaderConvert(b, shaderFloat(b, 1), "float"))).toBe("float");
  expect(b.typeOf(shaderConvert(b, shaderFloat(b, 1.5), "uint"))).toBe("uint");
  expect(b.typeOf(shaderConvert(b, shaderVec2(b, 1, 2), "uvec2"))).toBe(
    "uvec2",
  );
  expect(
    b.typeOf(shaderConvert(b, shaderVec3(b, 1, 2, 3), "ivec3|uvec3")),
  ).toBe("uvec3");
  expect(b.typeOf(shaderConvert(b, shaderVec3(b, 1, 2, 3), "uvec3"))).toBe(
    "uvec3",
  );
  expect(b.typeOf(shaderConvert(b, shaderVec4(b, 1, 2, 3, 4), "uvec4"))).toBe(
    "uvec4",
  );
  expect(b.typeOf(shaderMat4(b, 2))).toBe("mat4");
  expect(b.typeOf(shaderMat4(b, new Matrix4()))).toBe("mat4");
  expect(shaderDefined(shaderFloat(b, 0.25).add(0.25), b)).toBe(true);
  expect(shaderDefined(null)).toBe(false);

  const split = shaderSplit(b, source, "zx");
  expect(b.typeOf(split)).toBe("vec2");
  const table = [shaderVec4(b, 1, 0, 0, 1), shaderVec4(b, 0, 1, 0, 1)];
  expect(b.typeOf(shaderElement(b, table, shaderFloat(b, 0)))).toBe("vec4");

  b.output.color = b.vec4(
    split.swizzle("x"),
    split.swizzle("y"),
    shaderConvert(b, shaderInt(b, -2), "float"),
    m2.determinant(),
  );
  expect(() => b.graph()).not.toThrow();
});

it("checks all lanes of vector constants without changing the output", () => {
  const b = screenBuilder();
  const output = b.constant([1, 1, 1, 1]);
  b.output.color = output;
  expect(shaderDefined(b.constant([0, 0, 0]), b)).toBe(false);
  expect(shaderDefined(b.constant([0, 0, 0, 1]), b)).toBe(true);
  expect(b.output.color).toBe(output);
});
