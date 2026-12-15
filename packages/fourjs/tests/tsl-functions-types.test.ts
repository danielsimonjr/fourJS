import { expect, expectTypeOf, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  atan,
  clamp,
  dot,
  greaterThan,
  min,
  normalize,
  select,
  sin,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../src/compat/tsl.js";

it("types named TSL inputs and composes a deferred fragment across functions and methods", () => {
  expectTypeOf(dot).parameters.toEqualTypeOf<[TslInput, TslInput]>();
  expectTypeOf(normalize).parameters.toEqualTypeOf<[TslInput]>();
  expectTypeOf(atan).parameters.toEqualTypeOf<[TslInput, TslInput?]>();
  expectTypeOf(clamp).parameters.toEqualTypeOf<
    [TslInput, TslInput?, TslInput?]
  >();
  expectTypeOf(min).parameters.toEqualTypeOf<
    [TslInput, TslInput, ...TslInput[]]
  >();
  const n = normalize(vec3(0, 1, 0));
  const amount = dot(n, vec3(1, 0, 0));
  const result = vec4(n.mul(select(greaterThan(amount, 0), sin(amount), 0)), 1);
  expectTypeOf(result).toEqualTypeOf<TslNode>();
  const b = new ShaderGraphBuilder("screen");
  expect(b.typeOf(result.build(b))).toBe("vec4");
});
