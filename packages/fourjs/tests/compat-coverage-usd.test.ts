import { describe, expect, it } from "vitest";
import type { UsdLayer, UsdPrim } from "@fourjs/assets";
import { USDAParser } from "../src/compat/addons/loaders/usd/USDAParser.js";
import { USDComposer } from "../src/compat/addons/loaders/usd/USDComposer.js";

const compose = (text: string) =>
  new USDComposer().compose(new USDAParser().parseText("#usda 1.0\n" + text));

const legacy = (value: unknown): UsdLayer => {
  const prim = {
    name: "p",
    typeName: "Xform",
    properties: new Map([["xformOp:transform", { value }]]),
    children: [],
  } as unknown as UsdPrim;
  return { roots: [prim] } as unknown as UsdLayer;
};

describe("USDComposer", () => {
  it("accepts a matrix as a number array", () => {
    const composer = new USDComposer();
    const group = composer.compose(legacy([]));
    composer.applyTransform(
      group,
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 5, 6, 1],
    );
    expect(group.position.toArray()).toEqual([4, 5, 6]);
  });

  it("reads a flat legacy matrix and ignores a short one", () => {
    const composer = new USDComposer();
    const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, 0, 0, 1];
    expect(composer.compose(legacy(flat)).children[0]?.position.x).toBe(7);
    expect(composer.compose(legacy([1, 2])).children[0]?.position.x).toBe(0);
  });

  it("makes a group for a mesh whose faces are all holes", () => {
    const group = compose(`def Mesh "m" {
  int[] faceVertexCounts = [3]
  int[] faceVertexIndices = [0, 1, 2]
  point3f[] points = [(0,0,0), (1,0,0), (0,1,0)]
  int[] holeIndices = [0]
}`);
    const node = group.children[0];
    expect(node?.name).toBe("m");
    expect(node && "geometry" in node).toBe(false);
  });

  it("drops the parent transform for a reset stack", () => {
    const group = compose(`def Xform "a" {
  double3 xformOp:translate = (5, 0, 0)
  uniform token[] xformOpOrder = ["xformOp:translate"]
  def Xform "b" {
    double3 xformOp:translate = (1, 0, 0)
    uniform token[] xformOpOrder = ["!resetXformStack!", "xformOp:translate"]
  }
}`);
    expect(group.children[0]?.children[0]?.position.x).toBeCloseTo(-4);
  });

  it("preserves a reset stack below rotated nonuniform scale", () => {
    const group = compose(`def Xform "parent" {
  float xformOp:rotateZ = 45
  float3 xformOp:scale = (2, 1, 1)
  uniform token[] xformOpOrder = ["xformOp:rotateZ", "xformOp:scale"]
  def Xform "child" {
    double3 xformOp:translate = (1, 0, 0)
    uniform token[] xformOpOrder = ["!resetXformStack!", "xformOp:translate"]
  }
}`);
    group.updateMatrixWorld(true);
    const matrix = group.children[0].children[0].matrixWorld;
    const expected = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1];
    expect(matrix.toArray()).toEqual(
      expected.map((value) => expect.closeTo(value, 5)),
    );
  });
});
