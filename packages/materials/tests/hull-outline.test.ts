import { expect, it } from "vitest";
import { HullOutlineMaterial, ShaderGraphBuilder } from "../src/index.js";

it("retains an editable ink and thickness on back faces", () => {
  const material = new HullOutlineMaterial(),
    blend = new HullOutlineMaterial({
      opacity: 0.5,
      color: [1, 0, 0],
      thickness: 0,
    });
  expect(material.side).toBe("back");
  expect(material.thickness).toBeCloseTo(0.003);
  expect(blend.transparent).toBe(true);
  expect(Array.from(blend.getUniform("ink"))).toEqual([1, 0, 0]);
  blend.thickness = 0.125;
  blend.setColor([0, 1, 0]);
  expect(blend.thickness).toBe(0.125);
  expect(Array.from(blend.getUniform("ink"))).toEqual([0, 1, 0]);
  expect(() => {
    blend.thickness = NaN;
  }).toThrow(RangeError);
  expect(() => new HullOutlineMaterial({ thickness: -1 })).toThrow(RangeError);
  material.dispose();
  blend.dispose();
});

it("restricts the model-to-clip matrix to native surface draws", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.modelViewProjection().multiply(b.vec4(1, 1, 1, 1));
  expect(() => b.graph()).toThrow(/surface/);
});
