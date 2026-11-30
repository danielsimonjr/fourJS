import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { serveFixture } from "./fixture-server.js";

/** Verifies presentation on the HTML placeholder after worker drawing and resize. */
export function registerOffscreenTest() {
  test("presents resized worker frames on a transferred canvas", async ({
    page,
  }, info) => {
    const bundle = await build({
      logLevel: "error",
      build: {
        write: false,
        lib: {
          entry: fileURLToPath(new URL("offscreen-worker.ts", import.meta.url)),
          formats: ["es"],
        },
      },
    });
    const result = Array.isArray(bundle) ? bundle[0] : bundle;
    if (!("output" in result)) throw new Error("Missing worker bundle");
    const fixture = await serveFixture(result.output[0].code, true);
    try {
      await page.goto(fixture.url);
      await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.id = "display";
        document.body.append(canvas);
        const worker = new Worker("/fixture.js", { type: "module" });
        Object.assign(window, { frameWorker: worker });
      });
      for (const green of [false, true]) {
        const size = green ? 48 : 32;
        const reply = await page.evaluate(
          ({ green, size, backend }) => {
            const worker = (window as Window & { frameWorker?: Worker })
              .frameWorker!;
            const canvas = green
              ? undefined
              : document.querySelector("canvas")!.transferControlToOffscreen();
            const completion = green
              ? new Int32Array(new SharedArrayBuffer(4))
              : undefined;
            return new Promise((resolve, reject) => {
              worker.onmessage = (event) => resolve(event.data);
              worker.onerror = (event) => resolve(event.message);
              worker.postMessage(
                { canvas, size, green, backend, completion },
                canvas ? [canvas] : [],
              );
              if (completion) {
                // The main thread cannot dispatch events until the worker signals frame completion.
                const deadline = performance.now() + 5000;
                while (Atomics.load(completion, 0) === 0) {
                  if (performance.now() >= deadline) {
                    reject(
                      new Error(
                        "Worker did not render while the main thread was busy",
                      ),
                    );
                    break;
                  }
                }
              }
            });
          },
          {
            green,
            size,
            backend: info.project.name === "webgpu" ? "webgpu" : "webgl",
          },
        );
        expect(reply).toBe("drawn");
        await expect
          .poll(async () => {
            const png = await page.locator("#display").screenshot();
            return page.evaluate(
              async (bytes) => {
                const image = await createImageBitmap(
                  new Blob([new Uint8Array(bytes)], { type: "image/png" }),
                );
                const copy = document.createElement("canvas").getContext("2d")!;
                copy.drawImage(image, 0, 0);
                const sampled = [
                  image.width,
                  ...copy.getImageData(16, 16, 1, 1).data,
                ];
                image.close();
                return sampled;
              },
              [...png],
            );
          })
          .toEqual([size, green ? 0 : 255, green ? 255 : 0, 0, 255]);
      }
    } finally {
      await page.close();
      await fixture.close();
    }
  });
}
