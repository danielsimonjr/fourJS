import { readFileSync } from "node:fs";

import { isFourError } from "@fourjs/core";
import { expect, it } from "vitest";

import { createFbxLoader, createUsdLoader } from "../src/index.js";

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL("./fixtures/" + name, import.meta.url)));

/** Loads `bytes` with one byte inverted at each of many offsets and collects failures that are not typed refusals. */
async function untypedFailures(
  bytes: Uint8Array,
  step: number,
  load: (body: Response) => Promise<unknown>,
): Promise<string[]> {
  const untyped: string[] = [];
  for (let at = 0; at < bytes.length; at += step) {
    const copy = bytes.slice();
    copy[at] ^= 0xff;
    try {
      await load(new Response(copy));
    } catch (error) {
      if (!isFourError(error)) untyped.push(`${String(at)}: ${String(error)}`);
    }
  }
  return untyped;
}

it("refuses a corrupt deflated FBX array with the loader's own error", async () => {
  const loader = createFbxLoader();
  expect(
    await untypedFailures(fixture("fbx/vCube.fbx"), 23, (body) =>
      loader.load(body, "cube.fbx"),
    ),
  ).toEqual([]);
});

it("refuses malformed UTF-8 in a USD crate with the loader's own error", async () => {
  const loader = createUsdLoader();
  expect(
    await untypedFailures(fixture("usd/quad.usdc"), 1, (body) =>
      loader.load(body, "quad.usdc"),
    ),
  ).toEqual([]);
});
