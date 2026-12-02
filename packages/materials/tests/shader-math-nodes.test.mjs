import { expect, it } from "vitest";
import { EPSILON, HALF_PI, INFINITY, PI, PI2, TWO_PI } from "three/tsl";
import {
  TSL_SHADER_EPSILON,
  TSL_SHADER_HALF_PI,
  TSL_SHADER_INFINITY,
  TSL_SHADER_PI,
  TSL_SHADER_PI2,
  TSL_SHADER_TWO_PI,
} from "../src/index.js";

const pairs = [
  ["EPSILON", EPSILON, TSL_SHADER_EPSILON],
  ["HALF_PI", HALF_PI, TSL_SHADER_HALF_PI],
  ["INFINITY", INFINITY, TSL_SHADER_INFINITY],
  ["PI", PI, TSL_SHADER_PI],
  ["PI2", PI2, TSL_SHADER_PI2],
  ["TWO_PI", TWO_PI, TSL_SHADER_TWO_PI],
];

it("matches r187 numeric shader constants from three/tsl", () => {
  for (const [name, ref, scalar] of pairs) {
    expect(ref.value, name).toBe(scalar);
    expect(ref.isConstNode, name).toBe(true);
    const exported = {
      EPSILON: TSL_SHADER_EPSILON,
      HALF_PI: TSL_SHADER_HALF_PI,
      INFINITY: TSL_SHADER_INFINITY,
      PI: TSL_SHADER_PI,
      PI2: TSL_SHADER_PI2,
      TWO_PI: TSL_SHADER_TWO_PI,
    }[name];
    expect(exported, name).toBe(scalar);
  }
});
