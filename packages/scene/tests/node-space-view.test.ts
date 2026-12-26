import { Matrix4, Vector3 } from "@fourjs/math";
import { describe, expect, it } from "vitest";
import { Group, NodeSpace, NodeSpaceView } from "../src/index.js";

describe("NodeSpaceView (§8)", () => {
  const frame = {
    cameraWorld: new Matrix4().makeRotationY(Math.PI / 2),
    viewProjection: new Matrix4().makeRotationY(-Math.PI / 2),
    projection: new Matrix4(),
    x: 20,
    y: 10,
    width: 200,
    height: 100,
  };
  const resolver = new NodeSpaceView();
  it("maps screen and viewport pixels from distinct origins without moving a child", () => {
    const parent = new Group(),
      child = new Group();
    parent.add(child);
    const declaration = parent.addComponent(new NodeSpace({ space: "screen" }));
    const authored = new Matrix4().makeTranslation(120, 60, 0),
      out = new Matrix4();
    expect(resolver.project(child, authored, frame, out)).toBe(out);
    expect(out.elements[12]).toBeCloseTo(0);
    expect(out.elements[13]).toBeCloseTo(0);
    declaration.space = "viewport";
    resolver.project(child, authored, frame, out);
    expect(out.elements[12]).toBeCloseTo(0.2);
    expect(out.elements[13]).toBeCloseTo(-0.2);
    expect(authored.elements[12]).toBe(120);
    expect(() =>
      resolver.project(child, authored, { ...frame, width: 0 }, out),
    ).toThrow(RangeError);
  });
  it("lets a nearer world declaration override a screen-space ancestor", () => {
    const root = new Group(),
      branch = new Group(),
      child = new Group();
    root.addComponent(new NodeSpace({ space: "screen" }));
    const declaration = branch.addComponent(new NodeSpace({ space: "world" }));
    root.add(branch);
    branch.add(child);
    const authored = new Matrix4().makeTranslation(120, 60, 0);
    const out = new Matrix4();
    resolver.project(child, authored, frame, out);
    expect(
      out.equalsApprox(frame.viewProjection.clone().multiply(authored)),
    ).toBe(true);
    declaration.space = "camera";
    resolver.project(child, authored, frame, out);
    expect(out.equals(authored)).toBe(true);
    declaration.space = "screen";
    resolver.project(child, authored, frame, out);
    expect(out.elements[12]).toBeCloseTo(0);
    expect(out.elements[13]).toBeCloseTo(0);
  });

  it("distinguishes world, camera, local plane and billboard in two views", () => {
    const node = new Group(),
      matrix = new Matrix4(),
      out = new Matrix4();
    expect(
      resolver.project(node, matrix, frame, out).equals(frame.viewProjection),
    ).toBe(true);
    const declaration = node.addComponent(new NodeSpace({ space: "camera" }));
    expect(resolver.project(node, matrix, frame, out).equals(matrix)).toBe(
      true,
    );
    declaration.space = "local-plane";
    declaration.planeNormal.copy(new Vector3(1, 0, 0));
    expect(
      resolver.project(node, matrix, frame, out).equalsApprox(matrix),
    ).toBe(true);
    declaration.space = "billboard";
    declaration.planeNormal.set(0, 0, 1);
    matrix.makeScale(2, 3, 4).setPosition(2, 3, 4);
    const first = resolver.project(node, matrix, frame, out).clone();
    expect(
      first.equalsApprox(
        new Matrix4().makeScale(2, 3, 4).setPosition(-4, 3, 2),
      ),
    ).toBe(true);
    const identity = new Matrix4();
    expect(
      resolver
        .project(
          node,
          matrix,
          { ...frame, cameraWorld: identity, viewProjection: identity },
          out,
        )
        .equalsApprox(matrix),
    ).toBe(true);
    declaration.planeNormal.set(0, 0, 0);
    expect(() => resolver.project(node, matrix, frame, out)).toThrow(
      RangeError,
    );
  });
  it("validates construction as well as subsequent edits", () => {
    expect(() => new NodeSpace({ space: "bad" as NodeSpace["space"] })).toThrow(
      RangeError,
    );
  });
});
