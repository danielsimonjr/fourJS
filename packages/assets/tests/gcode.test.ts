import { expect, it } from "vitest";
import { createGcodeLoader } from "../src/index.js";

const read = (text: string, options = {}) =>
  createGcodeLoader(options).load(new Response(text), "print.gcode");
it("splits print layers and travel while honoring coordinate resets and modal movement", async () => {
  const out = await read(
    "N1 G0 X2 (approach)*31\r\nG1X4E1 ; outline\nG92 X0 E0\n X2E1\nM83\nG0Z1\nG1X3E.25\nG1E-1",
  );
  expect(Array.from(out.extrusion.positions)).toEqual([
    2, 0, 0, 4, 0, 0, 4, 0, 0, 6, 0, 0, 6, 0, 1, 7, 0, 1,
  ]);
  expect(Array.from(out.travel.positions)).toEqual([
    0, 0, 0, 2, 0, 0, 6, 0, 0, 6, 0, 1,
  ]);
  expect(Array.from(out.layers.z)).toEqual([0, 1]);
  expect(Array.from(out.layers.travelStart)).toEqual([0, 4]);
  expect(Array.from(out.layers.extrusionStart)).toEqual([0, 4]);
});
it("converts inch and relative moves and ignores non-motion machine commands", async () => {
  const out = await read(
    "G20\nG91\ng1x1e1\nM82\nG1X1E1\nG21\nG90\nM104 S180\nM117 print ready\n;end",
  );
  expect(out.extrusion.positions[3]).toBeCloseTo(25.4);
  expect(out.travel.positions[3]).toBeCloseTo(50.8);
  expect((await read("M104 S180")).layers.z.length).toBe(0);
});
it("rejects malformed moves, arcs, and excessive geometry before allocation", async () => {
  for (const src of [
    "G2 X1",
    "G3 X1",
    "G1X",
    "G1X1G0",
    "G1 X" + "9".repeat(40),
    "G1 X" + "9".repeat(400),
  ])
    await expect(read(src)).rejects.toThrow();
  await expect(read("G1 X2 E1", { maximumDecodedBytes: 35 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
  await expect(read("G1 X2", { maximumBytes: 2 })).rejects.toThrow(
    /maximumBytes/,
  );
});

it("classifies G0 deposition, retraction and subsequent modal moves by extruder travel", async () => {
  const out = await read("G0 X2 E1\nX3 E2\nG0 X4 E1\nG0 X5");
  expect([...out.extrusion.positions]).toEqual([
    0, 0, 0, 2, 0, 0, 2, 0, 0, 3, 0, 0,
  ]);
  expect([...out.travel.positions]).toEqual([
    3, 0, 0, 4, 0, 0, 4, 0, 0, 5, 0, 0,
  ]);
  expect([...out.layers.z]).toEqual([0]);
});

it("parses caller-owned toolpath text with the configured geometry budget", async () => {
  const text = "G0 X2\nG1 X3 E1";
  expect(createGcodeLoader().parse(text)).toEqual(await read(text));
  expect(() =>
    createGcodeLoader({ maximumDecodedBytes: 59 }).parse(text),
  ).toThrow(/maximumDecodedBytes/);
});
