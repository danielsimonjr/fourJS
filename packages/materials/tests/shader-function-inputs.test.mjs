import { expect, it } from "vitest";
import { ShaderFunction, ShaderGraphBuilder } from "../src/index.js";

it("exposes an immutable signature used for overload selection and repeated numeric calls", () => {
  const b = new ShaderGraphBuilder();
  const weight = b.uniform("weight", "float");
  const index = b.integer("int", 0);
  const value = b.packed("intToFloat", index).multiply(weight);
  b.output.color = b.vec4(value, value, value, 1);
  const parameters = ["index", "weight"];
  const fn = new ShaderFunction({
    name: "weightedIndex",
    parameters,
    integerParameters: { index: index.nodeId },
    graph: b.graph(),
    result: value.nodeId,
  });
  parameters.reverse();
  expect(fn.inputs).toEqual([
    { name: "index", type: "int" },
    { name: "weight", type: "float" },
  ]);
  expect(Object.isFrozen(fn.inputs)).toBe(true);
  expect(fn.inputs.every(Object.isFrozen)).toBe(true);
  const caller = new ShaderGraphBuilder();
  const signed = caller.integer("int", -2),
    scale = caller.constant(0.5);
  expect(ShaderFunction.overload(fn)(caller, signed, scale)).toBe(
    fn.call(caller, signed, scale),
  );
  expect(() => fn.call(caller, caller.integer("uint", 2), scale)).toThrow(
    /argument 0 must be int/,
  );
});
