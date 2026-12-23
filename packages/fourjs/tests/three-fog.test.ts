import { getSceneFog } from "@fourjs/render";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { parseThreeObject } from "../src/index.js";

const reference = recorded(import.meta.url);

it("restores both Three scene fog equations and linear color", () => {
  // Three r187 scene documents, with the linear channels of fog color 0x3562af.
  const clear = reference("no fog");
  expect(getSceneFog(parseThreeObject(clear.document).root)).toBeUndefined();
  for (const [source, expected] of [
    [reference("Fog"), { kind: "linear", near: 1.5, far: 23 }],
    [reference("FogExp2"), { kind: "exp2", density: 0.071 }],
  ]) {
    const fog = getSceneFog(parseThreeObject(source.document).root)!;
    expect(fog.name).toBe("mountain");
    expect(fog).toMatchObject(expected);
    (source.color as number[]).forEach((channel, i) =>
      expect(fog.color[i]).toBeCloseTo(channel, 7),
    );
  }
});
it("rejects invalid fog types and colors", () => {
  const read = (type: string, color: number) =>
    parseThreeObject({
      object: { type: "Scene", uuid: "scene", fog: { type, color } },
    });
  expect(() => read("CustomFog", 0)).toThrow(/fog type/);
  expect(() => read("Fog", -1)).toThrow(/fog.color/);
});
