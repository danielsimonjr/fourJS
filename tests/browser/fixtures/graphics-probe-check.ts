import { fileURLToPath } from "node:url";
import { build } from "vite";
import { expect, test } from "@playwright/test";
export function registerGraphicsProbeTest(requireWebgpu: boolean) {
  test("graphics context and adapter probes agree with r187 on a secure origin", async ({
    page,
  }) => {
    const bundle = await build({
      logLevel: "error",
      build: {
        target: "esnext",
        write: false,
        lib: {
          entry: fileURLToPath(
            new URL("./graphics-probe-page.ts", import.meta.url),
          ),
          formats: ["es"],
        },
      },
    });
    const output = Array.isArray(bundle) ? bundle[0] : bundle;
    if (!("output" in output) || output.output[0].type !== "chunk")
      throw new Error("Missing capability fixture");
    const code = output.output[0].code;
    await page.route("https://probe.test/**", (route) =>
      route.request().url().endsWith(".js")
        ? route.fulfill({ contentType: "application/javascript", body: code })
        : route.fulfill({
            contentType: "text/html",
            body: '<body><script type="module" src="/probe.js"></script></body>',
          }),
    );
    await page.goto("https://probe.test/");
    await expect(page.locator("body")).toContainText("reference");
    const { native, reference, messages, upstreamMessages } = JSON.parse(
      await page.locator("body").innerText(),
    ) as {
      native: boolean[];
      reference: boolean[];
      messages: string[];
      upstreamMessages: string[];
    };
    expect(messages).toEqual(upstreamMessages);
    expect(native).toEqual(reference);
    expect(native[0]).toBe(true);
    expect(native[1]).toBe(true);
    if (requireWebgpu) expect(native[3]).toBe(true);
  });
}
