import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  ShaderFunction,
  shaderCotangentFrame,
  shaderParallaxDirection,
  shaderParallaxUv,
  shaderAnisotropicBentNormal,
} from "../src/index.js";

it("inlines matrices composed from dynamic columns without losing their width or argument bindings", () => {
  for (const width of [2, 3, 4] as const) {
    const b = new ShaderGraphBuilder("screen");
    const column = b.uniform("column", `vec${width}`);
    const matrix = b.matrixFromColumns(
      ...Array.from({ length: width }, () => column),
    );
    b.output.color = b.constant([0, 0, 0, 1]);
    const fn = new ShaderFunction({
      graph: b.graph(),
      name: "basis",
      parameters: ["column"],
      result: matrix.nodeId,
    });
    const receiver = new ShaderGraphBuilder("screen");
    const copy = fn.call(receiver, receiver.uniform("axis", `vec${width}`));
    expect(receiver.typeOf(copy)).toBe(`mat${width}`);
  }
  const b = new ShaderGraphBuilder("screen");
  expect(() => b.matrixFromColumns([1, 2])).toThrow(/columns/);
  expect(() => b.typeOf(b.matrixFromColumns([1, 2], [1, 2], [1, 2]))).toThrow(
    /columns/,
  );
  expect(() =>
    b.typeOf(b.matrixFromColumns([1, 2, 3], [1, 2, 3], [1, 2, 3], [1, 2, 3])),
  ).toThrow(/columns/);
});

it("builds tangent-frame and anisotropy expressions from shared surface inputs", () => {
  const b = new ShaderGraphBuilder("surface");
  const normal = b.attribute("normal"),
    position = b.attribute("position");
  const frame = shaderCotangentFrame(b, position, normal);
  const direction = shaderParallaxDirection(frame, position.normalize());
  const uv = shaderParallaxUv(b.uv(), direction, 0.1);
  const bent = shaderAnisotropicBentNormal(
    b,
    normal,
    position,
    frame.multiply([0, 1, 0]),
    0.7,
    0.1,
  );
  b.output.color = b.vec4(uv, bent.swizzle("xy"));
  expect(b.graph().nodes).toContainEqual(
    expect.objectContaining({ kind: "compose", type: "mat3" }),
  );
});
