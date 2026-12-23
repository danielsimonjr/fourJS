import type { Page } from "@playwright/test";

type TouchType = "touchStart" | "touchMove" | "touchEnd";
type Point = readonly [x: number, y: number];

/**
 * Sends touch input and waits until the page has handled it.
 *
 * Chromium can answer `Input.dispatchTouchEvent` before the page receives the
 * pointer events. A comparison with recorded r187 poses must start from the
 * same input every time.
 */
export async function touchscreen(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
  let last: readonly Point[] = [];
  return {
    async send(type: TouchType, points: readonly Point[]): Promise<void> {
      const moved = points.filter(
        ([x, y], i) => x !== last[i]?.[0] || y !== last[i]?.[1],
      );
      // Each new, moved or lifted finger raises one pointer event.
      const count =
        type === "touchMove"
          ? moved.length
          : Math.abs(points.length - last.length);
      if (count === 0) throw new Error(`${type} changes no touch point.`);
      const event = {
        touchStart: "pointerdown",
        touchMove: "pointermove",
        touchEnd: "pointerup",
      }[type];
      await page.evaluate(
        ([name, expected]) => {
          let seen = 0;
          window.touchHandled = new Promise((resolve) => {
            const listener = () => {
              if (++seen < expected) return;
              window.removeEventListener(name, listener);
              resolve();
            };
            window.addEventListener(name, listener);
          });
        },
        [event, count] as const,
      );
      await session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      });
      await page.evaluate(() => window.touchHandled);
      last = points;
    },
    detach: () => session.detach(),
  };
}

declare global {
  interface Window {
    touchHandled: Promise<void>;
  }
}
