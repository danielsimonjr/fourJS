import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface GraphProbe {
  beginGraphComparisons(gpu: boolean): Promise<void>;
  captureGraph(
    color: number[],
    multiplier?: number[],
    mix?: number,
  ): Promise<{
    pixel: number[];
    reference: number[];
    nodeCount: number;
    selected: number;
    upstreamSaved: number[];
  }>;
  beginGraphUniforms(): void;
  captureGraphUniforms(
    color: number[],
    strength: number,
  ): Promise<{
    pixel: number[];
    reference: number[];
    rebuilds: number;
    versionChanged: boolean;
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

  test("reconnects individual components and a mixing factor and renders the edited graph", async ({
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
    const graph = {
      domain: "screen",
      nodes: [
        { kind: "constant", type: "float", value: [0.25] },
        { kind: "constant", type: "float", value: [0.75] },
        { kind: "constant", type: "float", value: [1] },
        { kind: "compose", type: "vec4", parts: [0, 0, 1, 2] },
        { kind: "constant", type: "vec4", value: [0, 1, 0, 1] },
        { kind: "mix", a: 3, b: 4, t: 0 },
      ],
      color: 5,
    };
    try {
      await page.getByLabel("Shader graph JSON").fill(JSON.stringify(graph));
      await page.getByRole("button", { name: "Apply graph JSON" }).click();
      const capture = async (components: number[], factor: number) => {
        const data = await page.evaluate(
          ({ components, factor }) =>
            (window as unknown as GraphProbe).captureGraph(
              components,
              undefined,
              factor,
            ),
          { components, factor },
        );
        expect(data.pixel).toEqual(data.reference);
      };
      await capture([0.25, 0.25, 0.75, 1], 0.25);
      await page
        .getByLabel("Selected node")
        .selectOption({ label: "3 · compose" });
      await page.getByLabel("Part 2").selectOption({ label: "1 · constant" });
      await capture([0.25, 0.75, 0.75, 1], 0.25);
      await page.getByLabel("Selected node").selectOption({ label: "5 · mix" });
      await page.getByLabel("T input").selectOption({ label: "1 · constant" });
      await capture([0.25, 0.75, 0.75, 1], 0.75);
    } finally {
      await page.evaluate(() => (window as unknown as GraphProbe).endGraph());
    }
  });

  test("updates bound scalar and vector uniforms against the r187 editor without rebuilding the graph", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-graph-editor.mjs",
      "[data-graph-editor='ready']",
    );
    await page.evaluate(async (gpu) => {
      const probe = window as unknown as GraphProbe;
      await probe.beginGraphComparisons(gpu);
      probe.beginGraphUniforms();
    }, info.project.name === "webgpu");
    try {
      const color = [0.8, 0.4, 0.2, 1];
      let gain = 1;
      const capture = async () => {
        const data = await page.evaluate(
          ({ color, gain }) =>
            (window as unknown as GraphProbe).captureGraphUniforms(color, gain),
          { color, gain },
        );
        expect(data.pixel).toEqual(data.reference);
        expect(data.rebuilds).toBe(0);
        expect(data.versionChanged).toBe(false);
        for (const [i, value] of color.entries())
          expect(
            Math.abs(data.pixel[i] - Math.round(value * gain * 255)),
          ).toBeLessThanOrEqual(1);
      };
      await capture();
      for (const [name, value] of [
        ["tint.y", 0.75],
        ["gain", 0.5],
        ["tint.x", 0.125],
        ["tint.w", 0.25],
      ] as const) {
        const field = page.getByLabel(name, { exact: true });
        await field.fill(String(value));
        await field.press("Tab");
        if (name === "gain") gain = value;
        else color["xyzw".indexOf(name.slice(-1))] = value;
        await capture();
      }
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

  test("draws linked graph nodes and selects a distant node after panning the graph", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "inspector-graph-editor.mjs",
      "[data-graph-editor='ready']",
    );
    const nodes: unknown[] = [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "vec4", value: [0, 1, 0, 1] },
    ];
    for (let i = 2; i < 6; i++)
      nodes.push({ kind: "binary", op: "max", left: i - 1, right: 0 });
    await page
      .getByLabel("Shader graph JSON")
      .fill(JSON.stringify({ domain: "screen", nodes, color: 5 }));
    await page.getByRole("button", { name: "Apply graph JSON" }).click();
    const canvas = page.getByRole("img", { name: "Shader graph connections" });
    const edge = await canvas.evaluate((el) =>
      Array.from(
        (el as HTMLCanvasElement).getContext("2d")!.getImageData(165, 29, 1, 1)
          .data,
      ),
    );
    expect(edge[1]).toBeGreaterThan(55);
    const b = await canvas.boundingBox();
    if (!b) throw new Error("Missing graph diagram.");
    const xy = (x: number, y: number): [number, number] => [
      b.x + (x * b.width) / 640,
      b.y + (y * b.height) / 220,
    ];
    await page.mouse.click(...xy(40, 78));
    await expect(page.getByLabel("Selected node")).toHaveValue("1");
    await page.mouse.move(...xy(540, 160));
    await page.mouse.down();
    await page.mouse.move(...xy(40, 160));
    await page.mouse.up();
    await page.mouse.click(...xy(570, 26));
    await expect(page.getByLabel("Selected node")).toHaveValue("5");
    await expect(page.getByLabel("Left input")).toHaveValue("4");
    await page
      .getByLabel("Selected node")
      .selectOption({ label: "0 · constant" });
    await page.mouse.click(...xy(40, 78));
    await expect(page.getByLabel("Selected node")).toHaveValue("1");
  });
}
