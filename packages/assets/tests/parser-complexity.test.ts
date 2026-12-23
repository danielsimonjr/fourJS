import { isFourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import {
  createAmfLoader,
  createUsdLoader,
  type FetchResponse,
} from "../src/index.js";

function textResponse(text: string): FetchResponse {
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(text),
    json: () => Promise.resolve(null),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  };
}

/** Runs a load and reports how long it took and what it produced or threw. */
async function timed(
  work: () => Promise<unknown>,
): Promise<{ milliseconds: number; outcome: unknown }> {
  const started = performance.now();
  const outcome = await work().catch((error: unknown) => error);
  return { milliseconds: performance.now() - started, outcome };
}

describe("parser running time on hostile text", () => {
  it("scans a long run of unterminated XML entity starts once", async () => {
    const text =
      '<?xml version="1.0"?><amf><metadata type="name">' +
      "&".repeat(400_000) +
      "</metadata></amf>";
    const { milliseconds, outcome } = await timed(() =>
      createAmfLoader().load(textResponse(text), "entities.amf"),
    );
    expect(isFourError(outcome)).toBe(true);
    expect(milliseconds).toBeLessThan(3000);
  }, 120_000);

  it("still decodes XML entities and refuses unknown ones", async () => {
    const amf = (name: string): string =>
      `<?xml version="1.0"?><amf><metadata type="name">${name}</metadata>` +
      '<object id="0"><mesh><vertices>' +
      [0, 1, 2]
        .map(
          (i) =>
            `<vertex><coordinates><x>${i}</x><y>${i % 2}</y><z>0</z></coordinates></vertex>`,
        )
        .join("") +
      "</vertices><volume><triangle><v1>0</v1><v2>1</v2><v3>2</v3></triangle></volume></mesh></object></amf>";
    await expect(
      createAmfLoader().load(
        textResponse(amf("a &amp; b &#65;&#x42; &lt;c&gt; d & e")),
        "ok.amf",
      ),
    ).resolves.toBeDefined();
    const refused: unknown = await createAmfLoader()
      .load(textResponse(amf("&bogus;")), "bad.amf")
      .catch((error: unknown) => error);
    expect(isFourError(refused)).toBe(true);
  });

  it.each([
    [
      "a bare token",
      (digits: string) => `def Xform "a" {\n int x = ${digits}\n}\n`,
    ],
    [
      "a malformed number",
      (digits: string) => `def Xform "a" {\n int x = ${digits}x\n}\n`,
    ],
  ])(
    "reads a very long USDA digit run as %s in linear time",
    async (_name, body) => {
      const text = "#usda 1.0\n" + body("1".repeat(300_000));
      const { milliseconds } = await timed(() =>
        createUsdLoader().load(textResponse(text), "digits.usda"),
      );
      expect(milliseconds).toBeLessThan(3000);
    },
    120_000,
  );

  it("keeps reading USDA numbers and time-sample keys", async () => {
    const layer = await createUsdLoader().load(
      textResponse(
        '#usda 1.0\ndef Xform "a" {\n float x = 1.5e2\n float y = 3.\n float z = .25\n double w.timeSamples = { 0: 1, 2.5: 2 }\n}\n',
      ),
      "numbers.usda",
    );
    const properties = layer.prims.get("/a")?.properties;
    expect(properties?.get("x")?.value).toBe(150);
    expect(properties?.get("y")?.value).toBe(3);
    expect(properties?.get("z")?.value).toBe(0.25);
    expect(properties?.get("w.timeSamples")?.value).toEqual(
      new Map([
        ["0", 1],
        ["2.5", 2],
      ]),
    );
  });
});
