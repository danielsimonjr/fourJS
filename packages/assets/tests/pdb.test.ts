import { expect, it } from "vitest";
import { createPdbLoader } from "../src/index.js";
function atom(
  id: number,
  name: string,
  x: string,
  symbol = "",
  record = "ATOM",
) {
  return (
    (record.padEnd(6) + String(id).padStart(5) + " " + name.padEnd(4)).padEnd(
      30,
    ) +
    x.padStart(8) +
    "   1.500  -0.250" +
    " ".repeat(22) +
    symbol.padStart(2)
  );
}
const a = atom(42, " CA ", "-1.0"),
  b = atom(9, "CL", "2.0", "", "HETATM");
const bond = "CONECT   42    9    9    0";
const read = (
  text: string,
  options: Parameters<typeof createPdbLoader>[0] = {},
) => createPdbLoader(options).load(new Response(text), "shape.pdb");
it("resolves unordered atom serials, CPK colors, zero placeholders and reciprocal bonds", async () => {
  const asset = await read([bond, b, a, "CONECT    9   42"].join("\r\n"));
  expect([...asset.serials]).toEqual([9, 42]);
  expect(asset.elements).toEqual(["Cl", "C"]);
  expect(asset.bonds.positions).toBe(asset.atoms.positions);
  expect([...asset.atoms.positions]).toEqual([2, 1.5, -0.25, -1, 1.5, -0.25]);
  expect([...asset.bonds.indices]).toEqual([1, 0]);
  expect(asset.atoms.colors[0]).toBeCloseTo(0.013702);
  expect(asset.atoms.colors[1]).toBeCloseTo(0.871367);
});
it("selects individual model coordinates and common connectivity", async () => {
  const text = [
    "MODEL        1",
    a,
    b,
    "ENDMDL",
    "MODEL        2",
    atom(42, "1H", "4.0", "H"),
    b,
    "ENDMDL",
    bond,
  ].join("\n");
  expect((await read(text)).atoms.positions[0]).toBe(-1);
  expect((await read(text, { model: 2 })).atoms.positions[0]).toBe(4);
  await expect(read(text, { model: 3 })).rejects.toThrow(/model/);
  expect(() => createPdbLoader({ model: -1 })).toThrow(/positive/);
});
it("rejects malformed geometry and enforces both file and decoded budgets", async () => {
  for (const [text, message] of [
    [a + "\n" + a, /Duplicate/],
    [bond, /missing atom/],
    [atom(1, "C", "1junk"), /coordinate/],
    [atom(0, "C", "1"), /serial/],
    [atom(2, "", "0"), /element/],
  ] as const)
    await expect(read(text)).rejects.toThrow(message);
  await expect(read(a, { maximumBytes: 2 })).rejects.toThrow(/maximumBytes/);
  await expect(read(a, { maximumDecodedBytes: 31 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
});

it("reads an implicit first model and ignores connections belonging to an unselected explicit model", async () => {
  expect((await read(a, { model: 1 })).serials[0]).toBe(42);
  await expect(read(a, { model: 2 })).rejects.toThrow(/model/);
  const text = [
    "MODEL        1",
    a,
    "ENDMDL",
    "MODEL        2",
    b,
    bond,
    "ENDMDL",
  ].join("\n");
  expect((await read(text)).bonds.indices).toHaveLength(0);
  expect((await read(atom(3, " D", "0"))).elements).toEqual(["D"]);
});

it("shares model selection, native colors and encoded limits with synchronous parsing", async () => {
  const text = [a, b, bond].join("\n");
  expect(createPdbLoader().parse(text)).toEqual(await read(text));
  expect(() =>
    createPdbLoader({ maximumBytes: text.length - 1 }).parse(text),
  ).toThrow(/maximumBytes/);
  for (const symbol of ["é", "∑", "🌍"]) {
    const annotated = text + "\nREMARK " + symbol;
    expect(() =>
      createPdbLoader({ maximumBytes: annotated.length }).parse(annotated),
    ).toThrow(/maximumBytes/);
    expect(
      createPdbLoader({
        maximumBytes: new TextEncoder().encode(annotated).length,
      }).parse(annotated).elements,
    ).toEqual(["C", "Cl"]);
  }
});
