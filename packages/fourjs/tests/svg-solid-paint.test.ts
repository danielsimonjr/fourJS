import { parseSvgDocument } from "@fourjs/geometry";
import { expect, it } from "vitest";
import { createSvgSolidPaintMaterial } from "../src/svg-solid-paint.js";

it("maps inherited SVG paint channels to solid material parameters", () => {
  const xml =
    '<svg opacity=".5"><style>.ink{stroke-opacity:.4;fill-opacity:.6}</style><g class="ink"><line fill="red" stroke="blue" style="fill-opacity:.8"/><line fill="none"/><line fill="url(#g)" opacity="0"/><line opacity="0" fill-opacity="-1" stroke="green" stroke-opacity="1.7"/><line opacity="bad"/></g></svg>';
  const [line, none, gradient, zero, invalid] = parseSvgDocument(xml).paths;
  const fill = createSvgSolidPaintMaterial(line, "fill")!,
    stroke = createSvgSolidPaintMaterial(line, "stroke")!;
  expect(fill.opacity).toBe(0.4);
  expect(stroke.opacity).toBe(0.2);
  expect(fill.color).toEqual([1, 0, 0, 1]);
  expect(stroke.color).toEqual([0, 0, 1, 1]);
  expect(fill).toMatchObject({
    side: "double",
    depthWrite: false,
    transparent: true,
  });
  expect(createSvgSolidPaintMaterial(none, "fill")).toBeUndefined();
  expect(createSvgSolidPaintMaterial(none, "stroke")).toBeUndefined();
  expect(createSvgSolidPaintMaterial(gradient, "fill")).toBeUndefined();
  const opaque = createSvgSolidPaintMaterial(zero, "stroke")!,
    clear = createSvgSolidPaintMaterial(zero, "fill")!;
  expect(opaque.opacity).toBe(1);
  expect(clear.opacity).toBe(0);
  expect(invalid.opacity).toBe(0.5);
  const fallback = createSvgSolidPaintMaterial(
    {
      path: line.path,
      strokeStyle: line.strokeStyle,
      fill: undefined,
      stroke: undefined,
    },
    "fill",
  )!;
  expect(fallback.color).toEqual([0, 0, 0, 1]);
  expect(fallback.opacity).toBe(1);
  for (const material of [fill, stroke, opaque, clear, fallback])
    material.dispose();
});
