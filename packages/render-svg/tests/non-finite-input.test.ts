/**
 * Geometry and material values come from loaded files. A non-finite vertex,
 * colour or opacity must never be written into an SVG attribute.
 */
import { describe, expect, it } from "vitest";

import { SvgRenderer } from "../src/index.js";
import {
  FakeElement,
  FakeSurface,
  TestGeometry,
  sceneOf,
  triangle,
  views,
} from "./helpers.js";

async function make(): Promise<{ s: FakeSurface; r: SvgRenderer }> {
  const s = new FakeSurface();
  const r = new SvgRenderer();
  await r.initialize({ canvas: s });
  return { s, r };
}

function everyAttribute(element: FakeElement, out: string[] = []): string[] {
  for (const value of element.attrs.values()) out.push(value);
  for (const child of element.children) everyAttribute(child, out);
  return out;
}

function expectFiniteMarkup(s: FakeSurface): void {
  for (const value of everyAttribute(s))
    expect(value).not.toMatch(/NaN|Infinity/);
}

const hostile = [NaN, Infinity, -Infinity];

describe("SvgRenderer with non-finite scene data", () => {
  it.each(hostile)("skips a triangle with a %s vertex", async (bad) => {
    const { s, r } = await make();
    const broken = triangle(
      undefined,
      new TestGeometry(new Float32Array([-1, -1, 0, bad, -1, 0, 0, 1, 0])),
    );
    r.render(sceneOf(broken, triangle()), views());
    const polygons = s.children[1].children;
    expect(polygons).toHaveLength(1);
    expect(polygons[0].attrs.get("points")).toBe("25,75 75,75 50,25");
    expectFiniteMarkup(s);
  });

  it.each(hostile)("skips a line segment with a %s end", async (bad) => {
    const { s, r } = await make();
    const geometry = new TestGeometry(new Float32Array([-1, 0, 0, 1, bad, 0]));
    geometry.mode = "lines";
    r.render(sceneOf(triangle(undefined, geometry)), views());
    expect(s.children[1].children).toHaveLength(0);
    expectFiniteMarkup(s);
  });

  it.each(hostile)("skips a point at %s", async (bad) => {
    const { s, r } = await make();
    const geometry = new TestGeometry(new Float32Array([bad, 0, 0, 0, 0, 0]));
    geometry.mode = "points";
    r.render(sceneOf(triangle(undefined, geometry)), views());
    expect(s.children[1].children).toHaveLength(1);
    expectFiniteMarkup(s);
  });

  it("writes a valid fill and opacity for non-finite colours", async () => {
    const { s, r } = await make();
    r.render(
      sceneOf(triangle({ color: [NaN, Infinity, 0, NaN], opacity: NaN })),
      views([NaN, 0, 0, NaN]),
    );
    const [background, polygon] = s.children[1].children;
    expect(background.attrs.get("fill")).toBe("rgb(0,0,0)");
    expect(polygon.attrs.get("fill")).toBe("rgb(0,255,0)");
    expect(polygon.attrs.get("fill-opacity")).toBe("0");
    expectFiniteMarkup(s);
  });

  it("writes a valid stroke opacity for a non-finite line opacity", async () => {
    const { s, r } = await make();
    const geometry = new TestGeometry(new Float32Array([-1, 0, 0, 1, 0, 0]));
    geometry.mode = "lines";
    r.render(sceneOf(triangle({ color: [1, 0, 0, NaN] }, geometry)), views());
    const [path] = s.children[1].children;
    expect(path.attrs.get("style")).toContain("stroke-opacity:0;");
    expectFiniteMarkup(s);
  });
});
