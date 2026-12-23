import { expect, it } from "vitest";
import {
  TSL_SHADER_EPSILON,
  TSL_SHADER_HALF_PI,
  TSL_SHADER_INFINITY,
  TSL_SHADER_PI,
  TSL_SHADER_PI2,
  TSL_SHADER_TWO_PI,
} from "../src/index.js";

// ConstNode values from three/tsl r187
const pairs = [
  ["EPSILON", 1e-6, TSL_SHADER_EPSILON],
  ["HALF_PI", Math.PI / 2, TSL_SHADER_HALF_PI],
  ["INFINITY", 1e6, TSL_SHADER_INFINITY],
  ["PI", Math.PI, TSL_SHADER_PI],
  ["PI2", Math.PI * 2, TSL_SHADER_PI2],
  ["TWO_PI", Math.PI * 2, TSL_SHADER_TWO_PI],
];

it("matches r187 numeric shader constants from three/tsl", () => {
  for (const [name, value, scalar] of pairs) expect(scalar, name).toBe(value);
});
