import { expect, it } from "vitest";
import { ExternalTexture } from "../src/external-texture.js";

it("exposes a stable sampling record only to its owner during the wrapper lifetime", () => {
  const owner = {},
    record = {};
  expect(() => new ExternalTexture(2, 0, owner, record)).toThrow(RangeError);
  const texture = new ExternalTexture(4, 2, owner, record);
  expect([
    texture.width,
    texture.height,
    texture.version,
    texture.data,
  ]).toEqual([4, 2, 0, null]);
  expect(texture.externalRecord(owner)).toBe(record);
  expect(() => texture.externalRecord({})).toThrow(/another graphics context/);
  texture.dispose();
  texture.dispose();
  expect(texture.disposed).toBe(true);
  expect(texture.version).toBe(1);
  expect(texture.externalRecord({})).toBeNull();
});
