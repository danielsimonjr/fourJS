import { composeUsd } from "../src/usd-compose.js";
import { readFileSync } from "node:fs";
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
        readFileSync(new URL("./fixtures/usd/list-base.usdc", import.meta.url)),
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
