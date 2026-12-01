import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface GraphProbe {
  beginGraphComparisons(gpu: boolean): Promise<void>;
  captureGraph(
    color: number[],
    multiplier?: number[],
  ): Promise<{
    pixel: number[];
    reference: number[];
    nodeCount: number;
    selected: number;
    upstreamSaved: number[];
  }>;
  reopenGraph(): void;
  endGraph(): void;
}
export function registerGraphEditorTest() {
  test("applies edited graph nodes and output connections, persists and resets against the r187 graph loader", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-graph-editor.mjs",
      "[data-graph-editor='ready']",
    );
    await page.evaluate(
      (gpu) => (window as unknown as GraphProbe).beginGraphComparisons(gpu),
      info.project.name === "webgpu",
    );
    const capture = async (
      color: number[],
      nodes: number,
      id: number,
      multiplier?: number[],
    ) => {
      const data = await page.evaluate(
        ({ color, multiplier }) =>
          (window as unknown as GraphProbe).captureGraph(color, multiplier),
        { color, multiplier },
      );
      expect(data.pixel).toEqual(data.reference);
      expect(data.upstreamSaved).toEqual(
        multiplier ? color.map((v, i) => v * multiplier[i]) : color,
      );
      expect([data.nodeCount, data.selected]).toEqual([nodes, id]);
    };
    const first = [0.1, 0.2, 0.4, 1],
      second = [0.8, 0.1, 0.35, 1],
      third = [0.3, 0.9, 0.4, 0.7];
    const input = page.getByLabel("Shader node JSON");
    try {
      await capture(first, 1, 0);
      await input.fill(
        JSON.stringify({ kind: "constant", type: "vec4", value: second }),
      );
      await page.getByRole("button", { name: "Replace node" }).click();
      await capture(second, 1, 0);
      await input.fill(
        JSON.stringify({ kind: "constant", type: "vec4", value: third }),
      );
      await page.getByRole("button", { name: "Append node" }).click();
      await page
        .getByLabel("Fragment color")
        .selectOption({ label: "1 · constant" });
      await capture(third, 2, 1);
      await page
        .getByLabel("Shader graph JSON")
        .fill('{"domain":"screen","nodes":[],"color":0}');
      await page.getByRole("button", { name: "Apply graph JSON" }).click();
      await expect(page.getByRole("status")).toContainText("node");
      await capture(third, 2, 1);
      await page.evaluate(() =>
        (window as unknown as GraphProbe).reopenGraph(),
      );
      await capture(third, 2, 1);
      await input.fill(
        JSON.stringify({ kind: "binary", op: "multiply", left: 0, right: 1 }),
      );
      await page.getByRole("button", { name: "Append node" }).click();
      await page
        .getByLabel("Fragment color")
        .selectOption({ label: "2 · binary" });
      await capture(second, 3, 2, third);
      await page
        .getByLabel("Left input")
        .selectOption({ label: "1 · constant" });
      await capture(third, 3, 2, third);
      await page.getByRole("button", { name: "Reset graph" }).click();
      await capture(first, 1, 0);
    } finally {
      await page.evaluate(() => (window as unknown as GraphProbe).endGraph());
    }
  });

  test("picks graph materials through the scene canvas like the r187 editor", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "inspector-graph-pick.mjs",
      "[data-graph-picker='ready']",
    );
    const check = async (name: string | null) => {
      const data = await page.evaluate(() =>
        (
          window as unknown as {
            graphPickResult(): {
              selected: string | null;
              expected: string | null;
              object: string | null;
              highlighted: boolean;
            };
          }
        ).graphPickResult(),
      );
      expect(data.selected).toBe(name);
      expect(data.selected).toBe(data.expected);
      expect(data.object).toBe(name);
      expect(data.highlighted).toBe(name !== null);
    };
    await page.mouse.click(120, 115);
    await check("Left");
    await page.mouse.move(120, 115);
    await page.mouse.down();
    await page.mouse.move(320, 115);
    await page.mouse.up();
    await check("Left");
    await page.mouse.click(320, 115);
    await check("Right");
    await page.mouse.click(220, 115);
    await check(null);
    await page.mouse.click(120, 115);
    await check("Left");
    await page.mouse.click(27, 27);
    await check(null);
    await page.evaluate(() =>
      (window as unknown as { endGraphPick(): void }).endGraphPick(),
    );
  });
}
