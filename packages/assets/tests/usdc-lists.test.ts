import { crateValues } from "../src/usdc-values.js";
import { CrateReader } from "../src/usdc-reader.js";
import { ModelBudget } from "../src/model-package.js";
import { composeUsd } from "../src/usd-compose.js";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { applyUsdListEdit } from "../src/usd-list.js";
import { createUsdLoader } from "../src/usd.js";
const load = (name: string) =>
  createUsdLoader().load(
    new Response(
      new Uint8Array(
        readFileSync(new URL("./fixtures/usd/" + name, import.meta.url)),
      ),
    ),
    name,
  );
it("preserves all non-explicit Sdf list buckets and matches OpenUSD target composition", async () => {
  const weak = (await load("list-base.usdc")).prims.get("/Model")!;
  const strong = (await load("list-strong.usdc")).prims.get("/Model")!;
  const original = weak.properties.get("links")!,
    links = strong.properties.get("links")!;
  expect(original.listOp).toEqual({
    explicit: ["/One", "/Two", "/Three", "/Four"],
  });
  expect(links.listOp).toEqual({
    added: ["/Five"],
    prepended: ["/Alpha"],
    appended: ["/Omega"],
    deleted: ["/Two"],
    ordered: ["/Three", "/One"],
  });
  expect(links.value).toEqual(["/Alpha", "/Five", "/Omega"]);
  expect(applyUsdListEdit(original.listOp!.explicit!, links.listOp!)).toEqual([
    "/Alpha",
    "/Three",
    "/Four",
    "/Five",
    "/Omega",
    "/One",
  ]);
  expect(strong.properties.get("empty")?.listOp).toEqual({ explicit: [] });
  expect(strong.properties.get("input.connect")?.listOp).toEqual({
    deleted: ["/Other.output"],
    appended: ["/New.output"],
  });
  expect(strong.metadataListOps?.get("references")).toEqual({
    deleted: [
      new Map([
        ["assetPath", "ghost.usdc"],
        ["primPath", "/Ref"],
      ]),
    ],
  });
});

it("composes binary sublayer targets in the same order as OpenUSD", async () => {
  const strong = await load("list-strong.usdc");
  const opened: string[] = [];
  const stage = await composeUsd(strong, {
    readExternalLayer: async (id) => {
      opened.push(id);
      return new Uint8Array(
        await readFile(
          new URL("./fixtures/usd/list-base.usdc", import.meta.url),
        ),
      );
    },
  });
  expect(opened).toEqual(["list-base.usdc"]);
  expect(stage.prims.get("/Model")?.properties.get("links")?.value).toEqual([
    "/Alpha",
    "/Three",
    "/Four",
    "/Five",
    "/Omega",
    "/One",
  ]);
});

it("decodes numeric and string list buckets and rejects contradictory explicit edits", () => {
  const bytes = new Uint8Array(48),
    v = new DataView(bytes.buffer),
    at = 8;
  // Appended vector, containing one scalar element.
  bytes[at] = 64;
  v.setBigUint64(at + 1, 1n, true);
  v.setBigInt64(at + 9, -5n, true);
  const decode = crateValues(
    new CrateReader(bytes, new ModelBudget(4096, "usd")),
    8,
    ["label"],
    [0],
    [],
  );
  expect(decode(at, 37 << 16)).toEqual([-5]);
  bytes[at] = 5;
  expect(() => decode(at, 37 << 16)).toThrow(/list edit flags/);
  bytes[at] = 2;
  v.setUint32(at + 9, 0, true);
  expect(decode(at, 33 << 16)).toEqual(["label"]);
});

it("preserves legacy scalar payload arcs and validates their path indices", () => {
  const bytes = new Uint8Array(24),
    v = new DataView(bytes.buffer);
  const decode = crateValues(
    new CrateReader(bytes, new ModelBudget(4096, "usd")),
    7,
    ["layer.usdc"],
    [0],
    ["/Root"],
  );
  expect(decode(8, 47 << 16)).toEqual(
    new Map([
      ["assetPath", "layer.usdc"],
      ["primPath", "/Root"],
    ]),
  );
  v.setUint32(12, 500, true);
  expect(() => decode(8, 47 << 16)).toThrow(/arc path/);
  expect(decode(0, (31 << 16) | 0x40000000)).toEqual(new Map());
});
