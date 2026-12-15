import { expect, it } from "vitest";
import { Node } from "@fourjs/scene";
import {
  serializeShaderObjectTransform,
  deserializeShaderObjectTransform,
} from "../src/shader-transform.js";

it("resolves a live explicit node even when the submitted draw has a different pose", () => {
  const source = new Node();
  const draw = { item: { worldMatrix: new Node().transform.worldMatrix } };
  for (const member of ["position", "world"]) {
    const doc = serializeShaderObjectTransform(member, "child");
    const binding = deserializeShaderObjectTransform(
      JSON.parse(JSON.stringify(doc)),
      source,
    );
    expect(binding.uniformNode).toBe("child");
    for (const x of [2, 8]) {
      source.position.set(x, 0, 0);
      const actual = binding.read(draw);
      expect(member === "position" ? actual.x : actual[12]).toBe(x);
    }
  }
});
it("rejects missing object and child bindings and unsupported object metrics", () => {
  const source = new Node();
  expect(() =>
    deserializeShaderObjectTransform(
      { type: "Object3DNode", scope: "position" },
      source,
    ),
  ).toThrow(/uniform/);
  expect(() =>
    deserializeShaderObjectTransform(
      {
        type: "Object3DNode",
        scope: "position",
        inputNodes: { uniformNode: "" },
      },
      source,
    ),
  ).toThrow(/uniform/);
  expect(() => serializeShaderObjectTransform("world", null)).toThrow(
    /uniform/,
  );
  const record = serializeShaderObjectTransform("world", "id");
  for (const scope of ["world", "toString", "modelView", null]) {
    expect(() =>
      deserializeShaderObjectTransform({ ...record, scope }, source),
    ).toThrow(/scope/);
  }
  expect(() =>
    deserializeShaderObjectTransform({ ...record, type: "ModelNode" }, source),
  ).toThrow(/type/);
  expect(() =>
    deserializeShaderObjectTransform({ ...record, inputNodes: {} }, source),
  ).toThrow(/uniform/);
  expect(() => deserializeShaderObjectTransform(record, null)).toThrow(
    /scene node/,
  );
  expect(() => serializeShaderObjectTransform("position", "")).toThrow(
    /uniform/,
  );
  expect(() => serializeShaderObjectTransform("normal", "id")).toThrow(
    /member/,
  );
  expect(() => serializeShaderObjectTransform("worldMatrix", "id")).toThrow(
    /member/,
  );
});
