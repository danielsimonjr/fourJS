import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { build } from "vite";
import { serveFixture } from "./fixture-server.js";

async function displayedPixel(page: Page) {
  const png = await page.locator("#display").screenshot();
  return page.evaluate(
    async (bytes) => {
      const image = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: "image/png" }),
      );
      const copy = document.createElement("canvas").getContext("2d")!;
      copy.drawImage(image, 0, 0);
      const sampled = [image.width, ...copy.getImageData(16, 16, 1, 1).data];
      image.close();
      return sampled;
    },
    [...png],
  );
}

async function captureMouseEvent(
  target: Locator,
  type: "wheel" | "contextmenu",
  dispatch: () => Promise<void>,
) {
  // Return the holder immediately, so the listener is installed before input is sent.
  const pending = await target.evaluateHandle(
    (el, type) => ({
      result: new Promise<number[]>((resolve) => {
        el.addEventListener(
          type,
          (raw) => {
            const event = raw as MouseEvent;
            const bounds = el.getBoundingClientRect();
            resolve([
              event.button,
              event.clientX - bounds.left,
              event.clientY - bounds.top,
              Number(event.defaultPrevented),
            ]);
          },
          { once: true },
        );
      }),
    }),
    type,
  );
  try {
    await dispatch();
    return await pending.evaluate(({ result }) => result);
  } finally {
    await pending.dispose();
  }
}

async function workerFixture() {
  if (process.env["FOURJS_BUILT_BROWSER_PROBES"] === "1") {
    const directory = fileURLToPath(
      new URL(
        "../../../examples/first-2d-scene/dist/__probes/",
        import.meta.url,
      ),
    );
    return serveFixture(
      'import "./offscreen-worker-page.ts.js";',
      true,
      directory,
    );
  }
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("offscreen-worker-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw new Error("Missing worker bundle");
  return serveFixture(result.output[0].code, true);
}

/** Verifies presentation on the HTML placeholder after worker drawing and resize. */
export function registerOffscreenTest() {
  test("presents resized worker frames on a transferred canvas", async ({
    page,
  }, info) => {
    const fixture = await workerFixture();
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
            const worker = (
              window as unknown as Window & { frameWorker?: Worker }
            ).frameWorker!;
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
          .poll(() => displayedPixel(page))
          .toEqual([size, green ? 0 : 255, green ? 255 : 0, 0, 255]);
      }
      await page.evaluate(() => {
        const canvas = document.querySelector("canvas")!;
        const environment = window as unknown as Window & {
          frameWorker: Worker;
          connectCanvasInput(
            canvas: HTMLCanvasElement,
            worker: Worker,
          ): unknown[];
          routed: unknown[];
        };
        canvas.tabIndex = 0;
        environment.routed = environment.connectCanvasInput(
          canvas,
          environment.frameWorker,
        );
        // Change position and CSS scale after connecting; the backing store stays 48 × 48.
        canvas.style.cssText =
          "position:absolute;left:35px;top:28px;width:128px;height:96px";
        canvas.focus();
      });
      const routed = () =>
        page.evaluate(
          () => (window as unknown as Window & { routed: unknown[] }).routed,
        );
      await expect.poll(routed).toContainEqual(["ready"]);
      const display = page.locator("#display");
      await display.click({ position: { x: 2, y: 2 } });
      await page.keyboard.press("a");
      await expect.poll(routed).toContainEqual(["key", "KeyA", "a", false]);
      expect(await routed()).toContainEqual([
        "r187",
        -0.96875,
        1 - (2 / 96) * 2,
        false,
      ]);
      expect(await routed()).not.toContainEqual(
        expect.arrayContaining(["click"]),
      );
      await expect
        .poll(() => displayedPixel(page))
        .toEqual([128, 0, 255, 0, 255]);
      await display.click({ position: { x: 96, y: 24 } });
      await expect.poll(routed).toContainEqual(["click", 0.5, 0.5, "mouse"]);
      expect(await routed()).toContainEqual(["r187", 0.5, 0.5, true]);
      await expect
        .poll(() => displayedPixel(page))
        .toEqual([128, 0, 0, 255, 255]);
      // Capture keeps the release on this surface when the pointer leaves the element.
      await page.mouse.move(99, 76);
      await page.mouse.down();
      await page.mouse.move(179, 76);
      await page.mouse.up();
      await expect.poll(routed).toContainEqual(["release", 1.125]);
      expect(
        (await routed()).filter(
          (row) => Array.isArray(row) && row[0] === "click",
        ),
      ).toHaveLength(1);
      await page.mouse.move(99, 76);
      await page.keyboard.press("Shift+KeyK");
      const key = (await routed()).find(
        (row): row is unknown[] =>
          Array.isArray(row) && row[0] === "dom-key" && row[1] === "KeyK",
      );
      expect(key).toEqual(["dom-key", "KeyK", expect.any(String), true]);
      await expect.poll(routed).toContainEqual(["key", ...key!.slice(1)]);
      await page.mouse.wheel(3, 37);
      await expect.poll(routed).toContainEqual(["wheel", 3, 37, 0]);
      expect(await routed()).toContainEqual(["dom-wheel", 3, 37, 0]);
      for (const mode of ["map", "trackball"] as const) {
        await page.evaluate((mode) => {
          const env = window as unknown as {
            frameWorker: Worker;
            compareWorkerControls(
              canvas: HTMLCanvasElement,
              worker: Worker,
              mode: "map" | "trackball",
            ): unknown;
            motion: unknown;
          };
          env.motion = env.compareWorkerControls(
            document.querySelector<HTMLCanvasElement>("#display")!,
            env.frameWorker,
            mode,
          );
        }, mode);
        const sample = () =>
          page.evaluate(() =>
            (
              window as unknown as {
                motion: {
                  sample(): Promise<{
                    direct: number[];
                    worker: number[];
                    upstream: number[];
                  }>;
                };
              }
            ).motion.sample(),
          );
        await expect
          .poll(() =>
            display.evaluate(
              (canvas) => (canvas as HTMLCanvasElement).style.touchAction,
            ),
          )
          .toBe("none");
        const initial = await sample();
        expect(initial.worker).toEqual(initial.direct);
        let workerPose = initial.worker;
        // Sample before moving focus to the other canvas: blur clears pending trackball motion.
        // Both physical gestures have identical coordinates relative to their displayed canvas.
        for (const [selector, left] of [
          ["#display", 35],
          ["#direct-control", 205],
          ["#r187-control", 375],
        ] as const) {
          await page.locator(selector).focus();
          if (mode === "trackball") await page.keyboard.down("d");
          await page.mouse.move(left + 52, 67);
          await page.mouse.down();
          await page.mouse.move(left + 77, 82, { steps: 3 });
          await page.mouse.up();
          if (mode === "trackball") await page.keyboard.up("d");
          await captureMouseEvent(page.locator(selector), "wheel", () =>
            page.mouse.wheel(0, 42),
          );
          if (selector === "#display") workerPose = (await sample()).worker;
        }
        const moved = await sample();
        expect(
          Math.max(
            ...workerPose.map((v, i) => Math.abs(v - initial.worker[i])),
          ),
        ).toBeGreaterThan(0.01);
        for (const [i, value] of workerPose.entries()) {
          expect(value, mode + " DOM component " + i).toBeCloseTo(
            moved.direct[i],
            9,
          );
          expect(value, mode + " r187 component " + i).toBeCloseTo(
            moved.upstream[i],
            7,
          );
        }
        for (const selector of ["#display", "#r187-control"]) {
          const target = page.locator(selector);
          const menu = await captureMouseEvent(target, "contextmenu", () =>
            target.click({ button: "right", position: { x: 52, y: 39 } }),
          );
          expect(menu).toEqual([2, 52, 39, 1]);
          const forwarded = await page.evaluate(() =>
            (
              window as unknown as {
                motion: { menu(): Promise<number[]> };
              }
            ).motion.menu(),
          );
          expect(forwarded, mode + " secondary-button menu").toEqual(menu);
        }
        await page.evaluate(() =>
          (
            window as unknown as { motion: { close(): Promise<void> } }
          ).motion.close(),
        );
        await expect
          .poll(() =>
            display.evaluate(
              (canvas) => (canvas as HTMLCanvasElement).style.touchAction,
            ),
          )
          .toBe("pan-y");
      }
      expect(page.workers()).toHaveLength(1);
      const closed = new Promise<void>((resolve) =>
        page.workers()[0].once("close", () => resolve()),
      );
      await page.evaluate(() =>
        (window as unknown as { frameWorker: Worker }).frameWorker.terminate(),
      );
      await closed;
      expect(page.workers()).toHaveLength(0);
    } finally {
      await page.close();
      await fixture.close();
    }
  });
}
