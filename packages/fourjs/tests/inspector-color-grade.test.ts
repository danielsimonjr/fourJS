import { expect, it, vi } from "vitest";
import {
  ColorGradingInspector,
  type InspectorGradeStage,
} from "../src/diagnostics.js";

// Exercise the same listeners and mounted controls as the browser inspector.
class Element extends EventTarget {
  constructor(readonly tag = "div") {
    super();
  }
  readonly ownerDocument = { createElement: (tag: string) => new Element(tag) };
  children: Element[] = [];
  parent?: Element;
  #text = "";
  get textContent(): string {
    return (
      this.#text + this.children.map((child) => child.textContent).join("")
    );
  }
  set textContent(value: string | null) {
    this.#text = value ?? "";
    this.children = [];
  }
  value = "";
  checked = false;
  readonly attributes = new Map<string, string>();
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  append(...elements: Element[]) {
    for (const element of elements) {
      element.parent = this;
      this.children.push(element);
    }
  }
  remove() {
    if (this.parent)
      this.parent.children = this.parent.children.filter(
        (child) => child !== this,
      );
  }
  find(tag: string, text?: string): Element {
    const queue = [...this.children];
    while (queue.length) {
      const child = queue.shift()!;
      if (
        child.tag === tag &&
        (text === undefined || child.textContent === text)
      )
        return child;
      queue.push(...child.children);
    }
    throw new Error("Missing " + tag + " " + (text ?? ""));
  }
  click(label: string) {
    this.find("button", label).dispatchEvent(new Event("click"));
  }
}

function sample(
  inspector: ColorGradingInspector,
  r: number,
  g: number,
  b: number,
) {
  const { size, rgb } = inspector.exportLut(),
    i = 3 * (r + size * (g + size * b));
  return Array.from(rgb.subarray(i, i + 3));
}

it("grades red-fastest samples with each supported stage", () => {
  const inspector = new ColorGradingInspector(new Element(), [], 5);
  const cases: [InspectorGradeStage, number[]][] = [
    [
      { kind: "whiteBalance", params: { temperature: 50, tint: -50 } },
      [0.3, 0.55, 0.7],
    ],
    [{ kind: "exposure", params: { exposure: -1 } }, [0.125, 0.25, 0.375]],
    [
      { kind: "brightness", params: { brightness: -0.125 } },
      [0.125, 0.375, 0.625],
    ],
    [{ kind: "hue", params: { hue: 120 } }, [0.75, 0.25, 0.5]],
    [
      { kind: "contrast", params: { contrast: 1.5, pivot: 0.25 } },
      [0.25, 0.625, 1],
    ],
    [{ kind: "saturation", params: { saturation: 0.5 } }, [0.5, 0.625, 0.75]],
    [{ kind: "vibrance", params: { vibrance: 0.8 } }, [0.15, 0.45, 0.75]],
    [{ kind: "vibrance", params: { vibrance: -0.5 } }, [0.375, 0.5625, 0.75]],
    [
      { kind: "lift", params: { red: 0.25, master: -0.125 } },
      [0.34375, 0.4375, 0.71875],
    ],
    [{ kind: "gamma", params: { red: 1, green: -1 } }, [0.5, 0.25, 0.75]],
    [
      { kind: "gain", params: { red: 0.5, master: -0.25 } },
      [0.3125, 0.375, 0.5625],
    ],
    [{ kind: "offset", params: { red: -0.5, blue: 0.5 } }, [0, 0.5, 1]],
  ];
  for (const [stage, expected] of cases) {
    inspector.setStages([stage]);
    const actual = sample(inspector, 1, 2, 3);
    for (const [i, channel] of expected.entries())
      expect(actual[i], stage.kind).toBeCloseTo(channel, 6);
  }
  inspector.setStages([
    { kind: "exposure", params: { exposure: 1 } },
    { kind: "hue", params: { hue: 120 } },
    { kind: "exposure", params: { exposure: -1 } },
  ]);
  expect(sample(inspector, 1, 2, 3)).toEqual([0.75, 0.25, 0.5]);
  // A negative intermediate remains negative through gamma.
  inspector.setStages([
    { kind: "offset", params: { master: -0.5 } },
    { kind: "gamma", params: { red: 1 } },
    { kind: "offset", params: { master: 0.5 } },
  ]);
  expect(sample(inspector, 1, 2, 3)).toEqual([0.25, 0.5, 0.75]);
  inspector.dispose();
});

it("validates the complete edit before changing the mounted grade and isolates saved snapshots", () => {
  const host = new Element();
  for (const size of [1, 65, 2.5, NaN])
    expect(() => new ColorGradingInspector(host, [], size)).toThrow(RangeError);
  expect(host.children).toHaveLength(0);
  const authored = {
    kind: "brightness" as const,
    params: { brightness: 0.25 },
  };
  const inspector = new ColorGradingInspector(host, [authored], 3);
  const stages = inspector.stages,
    saved = inspector.exportLut(),
    initial = saved.rgb.slice();
  authored.params.brightness = 1;
  (stages[0].params as Record<string, number>).brightness = -1;
  saved.rgb.fill(0);
  expect(inspector.stages[0].params).toEqual({ brightness: 0.25 });
  expect(inspector.exportLut().rgb).toEqual(initial);
  const panel = host.children[0].children[1],
    tex = inspector.effect.textures.lut,
    version = tex.version;
  const invalid: InspectorGradeStage[] = [
    { kind: "invalid" as InspectorGradeStage["kind"] },
    { kind: "brightness", params: { unknown: 0 } },
    { kind: "gamma", params: { master: NaN } },
    { kind: "whiteBalance", params: { temperature: 101 } },
    { kind: "saturation", params: { saturation: -1 } },
  ];
  for (const stage of invalid) {
    expect(() => inspector.setStages([{ kind: "gain" }, stage])).toThrow(
      RangeError,
    );
    expect(inspector.stages.map((s) => s.kind)).toEqual(["brightness"]);
    expect(inspector.exportLut().rgb).toEqual(initial);
    expect(host.children[0].children[1]).toBe(panel);
    expect(tex.version).toBe(version);
  }
  inspector.effect.dispose();
  expect(() => inspector.setStages([])).toThrow(/live/);
  expect(inspector.stages.map((s) => s.kind)).toEqual(["brightness"]);
  expect(inspector.exportLut().rgb).toEqual(initial);
  inspector.dispose();
  inspector.dispose();
  expect(tex.disposed).toBe(true);
  expect(host.children).toHaveLength(0);
  expect(() => inspector.setStages([])).toThrow(/disposed/);
});

it("edits, reorders, resets, disables, removes and adds stages through mounted controls", () => {
  const host = new Element(),
    sibling = new Element();
  host.append(sibling);
  const inspector = new ColorGradingInspector(
    host,
    [
      { kind: "exposure", params: { exposure: -1 } },
      { kind: "brightness", params: { brightness: 0.25 } },
    ],
    3,
  );
  const effect = inspector.effect,
    tex = effect.textures.lut,
    root = host.children[1];
  const kinds = () => inspector.stages.map((s) => s.kind);
  const panel = (title: string) => root.find("summary", title).parent!;
  expect(sample(inspector, 1, 1, 1)).toEqual([0.5, 0.5, 0.5]);
  panel("Brightness").click("Move up");
  expect(kinds()).toEqual(["brightness", "exposure"]);
  expect(sample(inspector, 1, 1, 1)).toEqual([0.375, 0.375, 0.375]);
  panel("Brightness").click("Move down");
  expect(kinds()).toEqual(["exposure", "brightness"]);
  const brightness = panel("Brightness")
    .find("label", "Brightness")
    .find("input");
  brightness.value = "0.125";
  brightness.dispatchEvent(new Event("change"));
  expect(sample(inspector, 1, 1, 1)).toEqual([0.375, 0.375, 0.375]);
  const toggle = panel("Brightness").find("label", "Enabled").find("input");
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  expect(sample(inspector, 1, 1, 1)).toEqual([0.25, 0.25, 0.25]);
  panel("Brightness").click("Reset stage");
  expect(inspector.stages[1]).toEqual({
    kind: "brightness",
    enabled: false,
    params: { brightness: 0 },
  });
  panel("Brightness").click("Remove stage");
  expect(kinds()).toEqual(["exposure"]);
  const select = panel("Color grading").find("select");
  select.value = select.find("option", "Gamma").value;
  select.dispatchEvent(new Event("change"));
  panel("Color grading").click("Add stage");
  expect(kinds()).toEqual(["exposure", "gamma"]);
  expect(inspector.effect).toBe(effect);
  expect(inspector.effect.textures.lut).toBe(tex);
  const version = tex.version;
  brightness.value = "1";
  brightness.dispatchEvent(new Event("change"));
  expect(tex.version).toBe(version);
  inspector.dispose();
  expect(host.children).toEqual([sibling]);
});

it("exports the current grade and surfaces unavailable file encoders", async () => {
  const host = new Element();
  const inspector = new ColorGradingInspector(
    host,
    [{ kind: "brightness", params: { brightness: 0.25 } }],
    2,
  );
  const cube = inspector.exportCube("Custom grade");
  expect(cube.split("\n").slice(0, 5)).toEqual([
    'TITLE "Custom grade"',
    "LUT_3D_SIZE 2",
    "",
    "0.250000 0.250000 0.250000",
    "1.000000 0.250000 0.250000",
  ]);
  for (const invalid of ['a"b', "a\nb", "a\rb"])
    expect(() => inspector.exportCube(invalid)).toThrow(RangeError);
  const doc = host.ownerDocument;
  const create = doc.createElement;
  let clicked = false;
  let pixels = new Uint8ClampedArray(0);
  let blob: Blob | null = new Blob(["PNG"], { type: "image/png" });
  const canvas = Object.assign(new Element("canvas"), {
    getContext: () => ({
      createImageData: (width: number, height: number) => ({
        data: (pixels = new Uint8ClampedArray(4 * width * height)),
      }),
      putImageData() {},
    }),
    toBlob: (respond: (value: Blob | null) => void) => respond(blob),
  });
  const anchor = Object.assign(new Element("a"), {
    click: () => {
      clicked = true;
    },
  });
  // All child nodes in the mounted panel share the editor's document.
  const panelDoc = host.children[0].ownerDocument;
  panelDoc.createElement = (tag: string) =>
    tag === "canvas" ? canvas : tag === "a" ? anchor : create(tag);
  expect(await inspector.exportPng()).toBe(blob);
  expect(Array.from(pixels.slice(0, 12))).toEqual([
    64, 64, 64, 255, 255, 64, 64, 255, 64, 64, 255, 255,
  ]);
  host.click("Save CUBE");
  expect(clicked).toBe(true);
  expect(anchor.attributes.get("download")).toBe("Color Grade_2x2.cube");
  host.click("Save PNG");
  await vi.waitFor(() =>
    expect(anchor.attributes.get("download")).toBe("Color Grade_2x2.png"),
  );
  blob = null;
  await expect(inspector.exportPng()).rejects.toThrow(/encode/);
  host.click("Save PNG");
  await vi.waitFor(() =>
    expect(host.find("output").textContent).toMatch(/encode/),
  );
  panelDoc.createElement = () =>
    Object.assign(new Element("canvas"), { getContext: () => null });
  await expect(inspector.exportPng()).rejects.toThrow(/2D canvas/);
  inspector.dispose();
});

const swappedCube = [
  'TITLE "Blue and red"',
  "LUT_3D_SIZE 2",
  "DOMAIN_MIN 0 0 0",
  "DOMAIN_MAX 2 1 1",
  "0 0 0",
  "0 0 1",
  "0 1 0",
  "0 1 1",
  "1 0 0",
  "1 0 1",
  "1 1 0",
  "1 1 1",
].join("\n");
it("mixes imported LUT domains, retains the table when resetting and rejects malformed imports atomically", () => {
  const host = new Element(),
    inspector = new ColorGradingInspector(host, [], 3);
  inspector.importCube(swappedCube, 0.5);
  expect(sample(inspector, 2, 1, 0)).toEqual([0.5, 0.5, 0.25]);
  const panel = host.find("summary", "Blue and red").parent!;
  panel.click("Reset stage");
  expect(inspector.stages).toEqual([
    { kind: "cube", enabled: true, params: { weight: 1 }, cube: swappedCube },
  ]);
  expect(sample(inspector, 2, 1, 0)).toEqual([0, 0.5, 0.5]);
  const version = inspector.effect.textures.lut.version;
  expect(() => inspector.importCube("no table")).toThrow();
  expect(() => inspector.importCube(swappedCube, 2)).toThrow();
  expect(() => inspector.setStages([{ kind: "cube" }])).toThrow(/contents/);
  expect(() =>
    inspector.setStages([{ kind: "lift", cube: swappedCube }]),
  ).toThrow(/imported/);
  expect(inspector.effect.textures.lut.version).toBe(version);
  inspector.setStages([
    { kind: "cube", cube: swappedCube, params: { weight: 0 } },
  ]);
  expect(sample(inspector, 2, 1, 0)).toEqual([1, 0.5, 0]);
  inspector.dispose();
  expect(() => inspector.importCube(swappedCube)).toThrow(/disposed/);
});

it("uses the latest picked CUBE and ignores pending reads after disposal", async () => {
  const host = new Element(),
    inspector = new ColorGradingInspector(host, [], 2);
  const input = host.find("label", "Import CUBE").find("input") as Element & {
    files?: ArrayLike<{ size: number; text(): Promise<string> }>;
  };
  const choose = (file?: { size: number; text(): Promise<string> }) => {
    input.files = file ? [file] : [];
    input.dispatchEvent(new Event("change"));
  };
  choose();
  choose({ size: 100_000_000, text: () => Promise.resolve("") });
  expect(host.find("output").textContent).toMatch(/size limit/);
  let complete!: (value: string) => void;
  choose({
    size: 10,
    text: () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  });
  choose(new Blob([swappedCube]));
  await vi.waitFor(() => expect(inspector.stages).toHaveLength(1));
  complete("malformed old file");
  await Promise.resolve();
  expect(host.find("output").textContent).toBe("");
  choose(new Blob(["bad cube"]));
  await vi.waitFor(() => expect(host.find("output").textContent).not.toBe(""));
  choose({
    size: 10,
    text: () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  });
  inspector.dispose();
  complete(swappedCube);
  await Promise.resolve();
  expect(inspector.stages).toHaveLength(1);
});
