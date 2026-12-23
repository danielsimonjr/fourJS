import { readFileSync } from "node:fs";
import { FourError } from "@fourjs/core";
import { expect, it } from "vitest";
import { createSplatLoader } from "../src/gaussian-splat.js";
import { createKsplatLoader } from "../src/ksplat.js";
import { createSpzLoader } from "../src/spz.js";

/** Loads hostile bytes; whatever is refused must carry the typed code. */
async function refusal(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return false;
  } catch (error) {
    if (
      !(error instanceof FourError) ||
      error.code !== "UNTRUSTED_INPUT_REJECTED"
    )
      throw error;
    return true;
  }
}

it("refuses damaged KSPLAT files with the typed untrusted-input error", async () => {
  let refused = 0;
  for (const level of [0, 1, 2]) {
    const bytes = new Uint8Array(
      readFileSync(
        new URL(`./fixtures/ksplat/level-${level}.ksplat`, import.meta.url),
      ),
    );
    const load = (b: Uint8Array<ArrayBuffer>) =>
      createKsplatLoader().load(new Response(b), "cloud.ksplat");
    for (const length of [0, 48, 4095, 4096, 5119, bytes.length - 1])
      refused += Number(await refusal(() => load(bytes.slice(0, length))));
    for (const value of [0, 1, 0xffff, 0x7fffffff, 0xffffffff])
      for (const at of [
        0, 4, 8, 12, 16, 20, 36, 40, 4096, 4100, 4104, 4108, 4112, 4116, 4120,
        4128, 4132, 4136,
      ]) {
        const b = bytes.slice();
        new DataView(b.buffer).setUint32(at, value, true);
        refused += Number(await refusal(() => load(b)));
      }
    refused += Number(
      await refusal(() =>
        createKsplatLoader({ maximumBytes: 4096 }).load(
          new Response(bytes),
          "cloud.ksplat",
        ),
      ),
    );
  }
  expect(refused).toBeGreaterThan(100);
});

it("refuses damaged SPZ and .splat files with the typed untrusted-input error", async () => {
  const header = (version: number, count: number, size = 16) => {
    const b = new Uint8Array(size),
      v = new DataView(b.buffer);
    v.setUint32(0, 0x5053474e, true);
    v.setUint32(4, version, true);
    v.setUint32(8, count, true);
    return b;
  };
  const table = header(4, 1, 36);
  table[15] = 1;
  new DataView(table.buffer).setUint32(16, 20, true);
  const cases: Uint8Array<ArrayBuffer>[] = [
    new Uint8Array(12),
    new Uint8Array(64),
    header(9, 1),
    header(2, 1),
    header(2, 0xffffffff),
    header(4, 1),
    header(4, 1, 20),
    table,
  ];
  for (const bytes of cases)
    expect(
      await refusal(() =>
        createSpzLoader({ decompressZstd: (b) => b }).load(
          new Response(bytes),
          "cloud.spz",
        ),
      ),
    ).toBe(true);
  expect(
    await refusal(() =>
      createSpzLoader({ maximumBytes: 8 }).load(
        new Response(header(2, 1)),
        "cloud.spz",
      ),
    ),
  ).toBe(true);
  const record = new Uint8Array(32);
  new DataView(record.buffer).setFloat32(0, Infinity, true);
  for (const [bytes, options] of [
    [new Uint8Array(31), {}],
    [record, {}],
    [new Uint8Array(64), { maximumBytes: 32 }],
    [new Uint8Array(64), { maximumDecodedBytes: 40 }],
  ] as const)
    expect(
      await refusal(() =>
        createSplatLoader(options).load(new Response(bytes), "cloud.splat"),
      ),
    ).toBe(true);
});
