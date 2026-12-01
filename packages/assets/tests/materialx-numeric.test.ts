import { expect, it } from "vitest";
import { createMaterialXLoader } from "../src/index.js";

function readNode(
  tag: string,
  type: string,
  ports: Record<string, string> = {},
  attrs = "",
  comparisonType = "",
) {
  const p = Object.entries(ports)
    .map(
      ([name, value]) =>
        `<input name="${name}" type="${comparisonType}" value="${value}"/>`,
    )
    .join("");
  const xml = `<materialx version="1.39"><${tag} name="a" type="${type}" ${attrs}>${p}</${tag}><surface_unlit name="unlit"><input name="emission_color" nodename="a"/></surface_unlit><surfacematerial name="m"><input name="surfaceshader" nodename="unlit"/></surfacematerial></materialx>`;
  return createMaterialXLoader()
    .load(new Response(xml), "numeric.mtlx")
    .then((asset) => asset.materials[0].inputs.get("emission_color"));
}
it("folds numeric and selected constant values with the typed node defaults", async () => {
  expect(await readNode("atan2", "float")).toEqual([0]);
  expect(
    await readNode("safepower", "float", { in1: "-4", in2: ".5" }),
  ).toEqual([-2]);
  expect(
    await readNode("contrast", "color3", { in: ".25,.5,.75", amount: "0,1,2" }),
  ).toEqual([0.5, 0.25, 0]);
  expect(
    await readNode("smoothstep", "vector3", {
      in: ".25,.5,.75",
      low: "0,.5,1",
      high: "1,.5,0",
    }),
  ).toEqual([0.15625, 1, 1]);
  for (const tag of ["ifgreater", "ifgreatereq", "ifequal"]) {
    expect(await readNode(tag, "color3", { in1: "1,2,3" })).toEqual([1, 2, 3]);
  }
  expect(await readNode("ifequal", "boolean")).toEqual([0]);
  expect(await readNode("ifgreatereq", "boolean")).toEqual([1]);
  await expect(
    readNode("ifgreater", "float", { value1: "0,1" }),
  ).rejects.toThrow(/component/);
  await expect(readNode("contrast", "matrix44")).rejects.toThrow(/type/);
});

it("resolves the standard boolean and numeric equality NodeDef defaults", async () => {
  for (const [def, expected] of [
    ["ND_ifequal_boolean", 0],
    ["ND_ifequal_booleanI", 0],
    ["ND_ifequal_booleanB", 1],
  ] as const) {
    expect(
      await readNode("ifequal", "boolean", {}, `nodedef="${def}"`),
    ).toEqual([expected]);
  }
  expect(
    await readNode("ifequal", "boolean", { value2: "false" }, "", "boolean"),
  ).toEqual([1]);
  expect(
    await readNode("ifequal", "boolean", { value2: "0" }, "", "integer"),
  ).toEqual([0]);
});
