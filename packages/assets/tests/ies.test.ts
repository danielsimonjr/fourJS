import { expect, it } from "vitest";
import { createIesLoader } from "../src/ies.js";

const fixture = (angles: string, samples: string, n = 1, tilt = "NONE") =>
  "IESNA:LM-63-2002\nTILT=" +
  tilt +
  "\n1 1000 2 3 " +
  n +
  " 1 2 0 0 0\n1 1 10\n0 90 180\n" +
  angles +
  "\n" +
  samples;
const read = (s: string, limit?: number) =>
  createIesLoader({ maximumDecodedBytes: limit }).load(
    new Response(s),
    "lamp.ies",
  );
it("preserves peak candela and interpolates axial samples", async () => {
  const p = await read(fixture("0", "100 50 0"));
  expect(p.height).toBe(1);
  expect(p.peakCandela).toBe(200);
  expect(p.data[0]).toBe(1);
  expect(p.data[179]).toBe(0);
  expect(p.data[90]).toBeCloseTo(1 - 90 / 179);
});
it("mirrors measured quadrants and wraps an omitted final plane", async () => {
  const p = await read(fixture("0 90", "0 0 0 100 100 100", 2));
  expect(p.height).toBe(360);
  for (const y of [45, 135, 225, 315]) expect(p.data[180 * y + 100]).toBe(0.5);
  const w = await read(fixture("20 110 200 290", "0 0 0 1 1 1 1 1 1 2 2 2", 4));
  expect(w.data[315 * 180]).toBe(0.5);
});
it("reads embedded tilt records and zeros unmeasured vertical angles", async () => {
  const p = await read(
    fixture("0", "3 2 1", 1, "INCLUDE\n1 2\n0 90\n1 0.5").replace(
      "0 90 180",
      "0 45 90",
    ),
  );
  expect(p.tilt?.multipliers).toEqual(Float64Array.of(1, 0.5));
  expect(p.data[179]).toBe(0);
  const black = await read(fixture("0", "0 0 0"));
  expect(black.data.every((v) => v === 0)).toBe(true);
});
it("rejects malformed or oversized angular tables", async () => {
  const s = fixture("0", "0 1 2");
  for (const [value, message] of [
    ["garbage", /TILT/],
    [s + " 1", /Unexpected/],
    [s.replace("0 90 180", "0 90 90"), /increase/],
    [s.replace("NONE", "external.tlt"), /External/],
    [s.slice(0, -1), /missing/],
    [s.replace("0 1 2", "0 -1 2"), /candela/],
  ] as const)
    await expect(read(value)).rejects.toThrow(message);
  await expect(read(s, 20)).rejects.toThrow(/maximumDecodedBytes/);
  await expect(
    createIesLoader({ maximumBytes: 1 }).load(new Response(s), "lamp.ies"),
  ).rejects.toThrow(/maximumBytes/);
});

it("validates photometric types, tilt orientations and angle counts", async () => {
  const profile = fixture("0", "5 6 7");
  for (const [from, to, message] of [
    ["2 3 1 1", "2 3 1 9", /photometric/],
    ["2 3 1 1", "2 3 0 1", /count/],
    ["TILT=NONE", "TILT=INCLUDE\n4 1\n0\n1", /geometry/],
  ] as const)
    await expect(read(profile.replace(from, to))).rejects.toThrow(message);
  await expect(read(fixture("0 361", "1 2 3 4 5 6", 2))).rejects.toThrow(/360/);
});

it("parses decoded LM-63 text within the same limits as managed requests", async () => {
  const input = fixture("0", "10 20 30");
  const parser = createIesLoader();
  expect(parser.parse(input)).toEqual(await read(input));
  expect(() => createIesLoader({ maximumBytes: 10 }).parse(input)).toThrow(
    /maximumBytes/,
  );
  expect(() =>
    createIesLoader({ maximumDecodedBytes: 32 }).parse(input),
  ).toThrow(/maximumDecodedBytes/);
});
