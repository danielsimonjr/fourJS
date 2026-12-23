import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { createRhinoLoader, type RhinoAsset } from "../src/rhino.js";
import { rhinoFixture } from "./rhino-fixture.js";

/** Assets decoded from the same archives by rhino3dm, with long arrays as hashes. */
const reference = recorded(import.meta.url);

/** Arc points and vertex colors use functions that vary between platforms. */
const isRounded = (name: string, key: string) =>
  key === "colors" || /^(arc|circle)/.test(name);

function sha256(array: ArrayBufferView): string {
  const { buffer, byteOffset, byteLength } = array;
  const bytes = new Uint8Array(buffer as ArrayBuffer, byteOffset, byteLength);
  return createHash("sha256").update(bytes).digest("hex");
}

/** Describes an asset as plain data without identifiers, which old archives omit. */
function describe(asset: RhinoAsset) {
  return {
    layers: asset.layers.map(({ index, name, visible, parentId }) => ({
      index,
      name,
      visible,
      parent: asset.layers.findIndex((layer) => layer.id === parentId),
    })),
    skipped: asset.skipped.length,
    definitions: asset.definitions?.size,
    objects: asset.objects.map(({ id: _id, primitives, ...object }) => ({
      ...object,
      primitives: primitives.map((primitive) =>
        Object.fromEntries(
          Object.entries(primitive).map(([key, value]) => [
            key,
            typeof value === "object" &&
            value.byteLength > 128 &&
            !isRounded(object.name, key)
              ? `${value.length} values ${sha256(value)}`
              : value,
          ]),
        ),
      ),
    })),
  };
}

function expectSame(actual: unknown, expected: unknown, path: string): void {
  if (typeof expected === "number") {
    // Colors, cone angles and arcs pass through pow, acos, sin or cos.
    const difference = Math.abs((actual as number) - expected);
    const allowed = /\.(positions|colors)\./.test(path) ? 1e-6 : 1e-12;
    expect(difference, path).toBeLessThanOrEqual(allowed);
  } else if (typeof expected === "object" && expected !== null) {
    expect(actual?.constructor, path).toBe(expected.constructor);
    expect(Object.keys(actual as object), path).toEqual(Object.keys(expected));
    for (const [key, value] of Object.entries(expected))
      expectSame(
        (actual as Record<string, unknown>)[key],
        value,
        `${path}.${key}`,
      );
  } else expect(actual, path).toBe(expected);
}

it.each(["variants_v2", "variants_v4", "variants_v5", "variants_v8"])(
  "decodes every geometry, attribute, layer and material form of %s like rhino3dm",
  (name) => {
    const asset = createRhinoLoader().parse(rhinoFixture(name));
    expectSame(describe(asset), reference(name), name);
    const ids = [...asset.objects.map((object) => object.id), ...asset.skipped];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  },
);
