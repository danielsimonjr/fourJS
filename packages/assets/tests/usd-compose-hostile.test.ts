import { expect, it } from "vitest";
import { composeUsd, createUsdLoader } from "../src/index.js";

const load = (body: string, url = "root.usda") =>
  createUsdLoader().load(new Response("#usda 1.0\n" + body), url);
const bytes = (body: string) => new TextEncoder().encode("#usda 1.0\n" + body);
const refused = { code: "UNTRUSTED_INPUT_REJECTED" };

it("reads only layers relative to a standalone layer's URL unless absolute URIs are allowed", async () => {
  const base = "https://assets.example/models/scene.usda";
  const compose = async (reference: string, allowAbsoluteUris?: boolean) => {
    const asked: string[] = [];
    await composeUsd(
      await load(`def "A" (references = @${reference}@) {}`, base),
      {
        allowAbsoluteUris,
        readExternalLayer: (identifier) => {
          asked.push(identifier);
          return Promise.resolve(bytes('(defaultPrim = "P")\ndef "P" {}'));
        },
      },
    );
    return asked;
  };
  expect(await compose("parts/wheel.usda")).toEqual([
    "https://assets.example/models/parts/wheel.usda",
  ]);
  expect(await compose("../shared/wheel.usda")).toEqual([
    "https://assets.example/shared/wheel.usda",
  ]);
  for (const reference of [
    "https://other.example/wheel.usda",
    "http://169.254.169.254/latest/meta-data",
    "//other.example/wheel.usda",
    "\\\\other.example\\wheel.usda",
    "file:///etc/passwd",
    "data:text/plain,x",
    "/etc/passwd",
    "HTTPS:other.example/wheel.usda",
  ])
    await expect(compose(reference), reference).rejects.toMatchObject(refused);
  expect(await compose("https://cdn.example/wheel.usda", true)).toEqual([
    "https://cdn.example/wheel.usda",
  ]);
});

it("applies the same rule to sublayers and to layers that referenced layers name", async () => {
  const base = "https://assets.example/models/scene.usda";
  await expect(
    composeUsd(
      await load("(subLayers = [@https://other.example/s.usda@])", base),
      {
        readExternalLayer: () => Promise.resolve(bytes("")),
      },
    ),
  ).rejects.toMatchObject(refused);
  const asked: string[] = [];
  await expect(
    composeUsd(await load('def "A" (references = @inner/b.usda@) {}', base), {
      readExternalLayer: (identifier) => {
        asked.push(identifier);
        return Promise.resolve(
          bytes(
            '(defaultPrim = "P")\ndef "P" (references = @//other.example/c.usda@) {}',
          ),
        );
      },
    }),
  ).rejects.toMatchObject(refused);
  expect(asked).toEqual(["https://assets.example/models/inner/b.usda"]);
});

it("refuses a chain of layers that grafts prims ever deeper", async () => {
  const levels = 120,
    layers = 60;
  const body = (next: string) =>
    '(defaultPrim = "a")\n' +
    'def "a" {\n'.repeat(levels) +
    `def "a" (references = @${next}@) {}\n` +
    "}\n".repeat(levels);
  await expect(
    composeUsd(await load(body("layer1.usda"), "layer0.usda"), {
      readExternalLayer: (identifier) => {
        const index = Number(/\d+/.exec(identifier)![0]);
        return Promise.resolve(
          bytes(
            index < layers
              ? body(`layer${index + 1}.usda`)
              : '(defaultPrim = "a")\ndef "a" {}',
          ),
        );
      },
    }),
  ).rejects.toMatchObject({
    ...refused,
    message: expect.stringContaining("nested too deeply"),
  });
});

it("composes a reference under a prim that also selects a 64-bit or dictionary variant value", async () => {
  const stage = await composeUsd(
    await load(
      'def "A" (variants = { int64 wide = 9223372036854775807\n dictionary d = { int x = 1 }\n string look = "red" }\n references = @b.usda@) {}\n' +
        'def "B" (variants = { dictionary d = { int x = 2 }\n string look = "blue" }\n references = @b.usda@) {}',
    ),
    {
      readExternalLayer: () =>
        Promise.resolve(
          bytes(
            '(defaultPrim = "P")\ndef "P" {\nvariantSet "look" = {\n"red" { int v = 1 }\n"blue" { int v = 2 }\n}\n}',
          ),
        ),
    },
  );
  expect(stage.prims.get("/A")?.properties.get("v")?.value).toBe(1);
  expect(stage.prims.get("/B")?.properties.get("v")?.value).toBe(2);
});
