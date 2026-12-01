import { expect, it, vi } from "vitest";
import {
  INSPECTOR_GRADE_PRESETS,
  ParameterInspector,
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

it("applies cubic master mapping before channel curves and keeps snapshots independent", () => {
  const host = new Element();
  const master = [
    { x: 0, y: 0 },
    { x: 0.5, y: 1 },
    { x: 1, y: 0 },
  ];
  const red = [
    { x: 0.25, y: 1 },
    { x: 0.75, y: 0 },
  ];
  const inspector = new ColorGradingInspector(
    host,
    [
      {
        kind: "curves",
        curves: { rgb: master, red, green: [], blue: [{ x: 0.5, y: 0.2 }] },
      },
    ],
    5,
  );
  // Master curve at 1/4 is 5/8. The descending red curve then returns 1/4.
  expect(sample(inspector, 1, 2, 4)).toEqual([0.25, 1, Math.fround(0.2)]);
  expect(inspector.stages[0].curves?.rgb).toEqual(master);
  master[1].y = 0;
  const saved = inspector.stages[0].curves!.red![0] as { x: number; y: number };
  saved.y = 0;
  expect(inspector.stages[0].curves?.red![0].y).toBe(1);
  expect(inspector.stages[0].curves?.rgb![1].y).toBe(1);
  const data = inspector.exportLut().rgb;
  for (const bad of [
    { kind: "brightness" as const, curves: {} },
    {
      kind: "curves" as const,
      curves: {
        rgb: [
          { x: 0.2, y: 0 },
          { x: 0.2, y: 1 },
        ],
      },
    },
    { kind: "curves" as const, curves: { red: [{ x: -0.1, y: 0 }] } },
    { kind: "curves" as const, curves: { blue: [{ x: 1, y: NaN }] } },
    { kind: "curves" as const, curves: { red: [], alpha: [] } },
  ])
    expect(() => inspector.setStages([bad])).toThrow(RangeError);
  expect(inspector.exportLut().rgb).toEqual(data);
  inspector.setStages([
    {
      kind: "curves",
      curves: {
        rgb: [
          { x: 0, y: 0 },
          { x: 0.499999, y: 0.1 },
          { x: 0.500001, y: 0.4 },
          { x: 1, y: 1 },
        ],
      },
    },
  ]);
  expect(sample(inspector, 2, 2, 2)).toEqual(Array(3).fill(Math.fround(0.1)));
  inspector.dispose();
});

it("edits normalized curve points per channel, preserves their order and resets the complete stage", () => {
  const host = new Element(),
    inspector = new ColorGradingInspector(host, [{ kind: "curves" }], 5),
    tex = inspector.effect.textures.lut;
  const root = host.children[0],
    panel = () => root.find("summary", "Curves").parent!;
  const channel = panel().find("select");
  const version = tex.version;
  channel.value = channel.find("option", "Red").value;
  channel.dispatchEvent(new Event("change"));
  expect(tex.version).toBe(version);
  panel().click("Add point");
  const edit = (label: string, value: string) => {
    const input = panel().find("label", label).find("input");
    input.value = value;
    input.dispatchEvent(new Event("change"));
  };
  edit("Input 2", "0.25");
  edit("Output 2", "0.75");
  expect(sample(inspector, 1, 1, 1)).toEqual([0.75, 0.25, 0.25]);
  edit("Input 2", "1");
  expect(inspector.stages[0].curves!.red![1]).toEqual({ x: 0.25, y: 0.75 });
  panel().click("Remove point 2");
  expect(sample(inspector, 1, 1, 1)).toEqual([0.25, 0.25, 0.25]);
  edit("Output 2", "0.5");
  const toggle = panel().find("label", "Enabled").find("input");
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  expect(sample(inspector, 4, 4, 4)).toEqual([1, 1, 1]);
  panel().click("Reset stage");
  expect(inspector.stages[0].curves!.red).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ]);
  expect(inspector.stages[0].enabled).toBe(false);
  inspector.dispose();
});

it("removes a failed custom editor mount without detaching its sibling controls", () => {
  const host = new Element(),
    panel = new ParameterInspector(host, "Editor");
  panel.addAction("Existing action", () => {});
  const original = host.children[0].children.slice();
  expect(() =>
    panel.addCustom(() => {
      throw new Error("mount failed");
    }),
  ).toThrow("mount failed");
  expect(host.children[0].children).toEqual(original);
  panel.dispose();
});

it("selects editable preset stages, marks edits custom and restores a fresh neutral pipeline", () => {
  const host = new Element(),
    grade = new ColorGradingInspector(host, [], 5);
  const atlas = grade.effect.textures.lut;
  const initial = grade.exportLut().rgb;
  const pipeline = () => host.find("summary", "Color grading").parent!;
  const select = pipeline().find("option", "Neutral (Default)").parent!;
  expect(select.children.map((o) => o.textContent)).toEqual([
    "Custom",
    ...INSPECTOR_GRADE_PRESETS,
  ]);
  select.value = select.find("option", "High Contrast B&W").value;
  select.dispatchEvent(new Event("change"));
  const bw = grade.exportLut().rgb;
  expect(grade.preset).toBe("High Contrast B&W");
  expect(grade.stages.map((s) => s.kind)).toEqual([
    "curves",
    "contrast",
    "saturation",
  ]);
  const channels = sample(grade, 1, 2, 3);
  expect(channels[0]).toBe(channels[1]);
  expect(channels[1]).toBe(channels[2]);
  const input = host
    .find("summary", "Contrast")
    .parent!.find("label", "Contrast")
    .find("input");
  input.value = "1";
  input.dispatchEvent(new Event("change"));
  expect(grade.preset).toBeUndefined();
  expect(grade.exportLut().rgb).not.toEqual(bw);
  grade.applyPreset("High Contrast B&W");
  expect(grade.exportLut().rgb).toEqual(bw);
  const version = atlas.version;
  expect(() =>
    grade.applyPreset("missing" as (typeof INSPECTOR_GRADE_PRESETS)[number]),
  ).toThrow(RangeError);
  expect(atlas.version).toBe(version);
  expect(grade.preset).toBe("High Contrast B&W");
  pipeline().click("Reset grade");
  expect(grade.preset).toBe("Neutral (Default)");
  expect(grade.exportLut().rgb).toEqual(initial);
  expect(grade.stages.map((s) => s.kind)).toEqual([
    "whiteBalance",
    "lift",
    "gamma",
    "gain",
    "offset",
    "curves",
    "saturation",
    "vibrance",
  ]);
  expect(grade.effect.textures.lut).toBe(atlas);
  for (const name of INSPECTOR_GRADE_PRESETS) grade.applyPreset(name);
  grade.setStages([]);
  expect(grade.preset).toBeUndefined();
  grade.dispose();
  expect(() => grade.applyPreset("Cyberpunk Neon")).toThrow(/disposed/);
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

it("updates live wheel values, keeps master separate, and disconnects the old wheel on removal", () => {
  const host = new Element(),
    grade = new ColorGradingInspector(
      host,
      [{ kind: "gain", params: { master: 0.15 } }],
      4,
    );
  const card = host.children[0].children[1];
  const wheel = card.children
    .flatMap((row) => row.children)
    .find((el) => el.attributes.get("aria-label") === "Gain color wheel")!;
  let width = 110;
  const captured = vi.fn();
  Object.assign(wheel, {
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height: width }),
    setPointerCapture: captured,
  });
  const handle = wheel.children[1];
  const texture = grade.effect.textures.lut;
  const version = texture.version;
  function fire(
    type: string,
    clientX: number,
    clientY: number,
    pointerId = 5,
    button = 0,
  ) {
    wheel.dispatchEvent(
      Object.assign(new Event(type), { clientX, clientY, pointerId, button }),
    );
  }
  fire("pointerdown", 55, 55, 6, 1);
  fire("pointermove", 80, 55, 5);
  expect(texture.version).toBe(version);
  fire("pointerdown", 96, 55);
  expect(captured).toHaveBeenCalledWith(5);
  expect(grade.stages[0].params).toEqual({
    red: 0.5,
    green: -0.25,
    blue: -0.25,
    master: 0.15,
  });
  expect(card.find("label", "Red").find("input").value).toBe("0.5");
  expect(handle.attributes.get("style")).toContain("100% - 18px");
  const changedVersion = texture.version;
  fire("pointerdown", 55, -100, 4);
  fire("pointermove", 55, -100, 4);
  fire("pointerup", 0, 0, 4);
  expect(texture.version).toBe(changedVersion);
  fire("pointermove", 55, -100);
  expect(grade.stages[0].params?.blue).toBeCloseTo(Math.sqrt(3) / 4);
  fire("pointercancel", 55, -100);
  fire("pointermove", 55, 500);
  expect(grade.stages[0].params?.blue).toBeCloseTo(Math.sqrt(3) / 4);
  width = 24;
  fire("pointerdown", 12, 12);
  expect(grade.stages[0].params?.blue).toBeCloseTo(Math.sqrt(3) / 4);
  fire("lostpointercapture", 12, 12);
  width = 140;
  fire("pointerdown", 70, 70);
  fire("pointerup", 70, 70);
  const input = card.find("label", "Green").find("input");
  input.value = "0.24";
  input.dispatchEvent(new Event("change"));
  expect(handle.attributes.get("style")).not.toContain("left:calc(50% - 0px)");
  card.click("Reset color balance");
  expect(grade.stages[0].params).toEqual({
    red: 0,
    green: 0,
    blue: 0,
    master: 0.15,
  });
  expect(grade.effect.textures.lut).toBe(texture);
  card.click("Remove stage");
  const removedVersion = texture.version;
  fire("pointerdown", 10, 10);
  expect(texture.version).toBe(removedVersion);
  grade.dispose();
});

it("restores ordered editable projects, imported domains, resolution and bound output settings atomically", async () => {
  const host = new Element(),
    grade = new ColorGradingInspector(host, [], 5);
  grade.applyPreset("Cyberpunk Neon");
  grade.importCube(
    [
      'TITLE "Grade"',
      "LUT_3D_SIZE 2",
      "DOMAIN_MIN -1 0 0",
      "DOMAIN_MAX 1 1 2",
      "0 0 0",
      "1 0 0",
      "0 1 0",
      "1 1 0",
      "0 0 1",
      "1 0 1",
      "0 1 1",
      "1 1 1",
    ].join("\n"),
    0.67,
  );
  grade.setStages([
    ...grade.stages,
    {
      kind: "contrast",
      enabled: false,
      params: { contrast: 1.6, pivot: 0.42 },
    },
    { kind: "hue", params: { hue: -17 } },
  ]);
  const mode = host.find("option", "AgX").parent!;
  mode.value = mode.find("option", "AgX").value;
  mode.dispatchEvent(new Event("change"));
  const exposure = host.find("label", "Renderer exposure").find("input");
  exposure.value = "1.55";
  exposure.dispatchEvent(new Event("change"));
  const project = grade.exportProject();
  const lattice = grade.exportLut().rgb;
  const secondHost = new Element(),
    restored = new ColorGradingInspector(secondHost, [], 3);
  const effect = restored.effect,
    texture = effect.textures.lut,
    output = restored.outputEffect;
  restored.importProject(project);
  expect(restored.outputEffect).toBe(output);
  expect(output).toEqual({
    kind: "output-transform",
    toneMapping: "agx",
    exposure: 1.55,
  });
  expect(restored.size).toBe(5);
  expect(restored.effect).toBe(effect);
  expect(restored.effect.textures.lut).toBe(texture);
  expect(restored.exportLut().rgb).toEqual(lattice);
  expect(restored.exportProject()).toBe(project);
  const json = JSON.parse(project);
  const badCube = JSON.parse(project);
  const cubeId = badCube.pipelineOrder.find((id: string) =>
    id.startsWith("importedCube_"),
  );
  badCube.modules[cubeId].params.dataLines[0] = [1, 2];
  const invalids = [
    null,
    { ...json, version: 1 },
    { ...json, lutSize: 1 },
    { ...json, lutSize: 65 },
    { ...json, pipelineOrder: ["missing"] },
    { ...json, pipelineOrder: ["renderer", "renderer"] },
    badCube,
  ];
  const badCard = (card: object) => ({
    ...json,
    pipelineOrder: ["example"],
    modules: { example: card },
  });
  invalids.push(
    badCard({ type: "colorWheel", mode: "tint", params: {} }),
    badCard({ type: "fake", params: {} }),
    badCard({ type: "curves", params: { curves: { rgb: 23 } } }),
    badCard({
      type: "curves",
      params: { curves: { rgb: [{ x: 0.5, y: 2 }] } },
    }),
    badCard({ type: "importedCube", params: { size: 2, dataLines: [] } }),
    badCard({
      type: "importedCube",
      params: { ...json.modules[cubeId].params, title: 'bad"' },
    }),
    badCard({ type: "exposure", params: { exposure: "1" } }),
    badCard({ type: "gain", enabled: 12, params: {} }),
    {
      ...json,
      modules: {
        ...json.modules,
        renderer: { params: { toneMapping: 5, exposure: 1 } },
      },
    },
    {
      ...json,
      modules: {
        ...json.modules,
        renderer: { params: { toneMapping: 2, exposure: 6 } },
      },
    },
  );
  invalids.push(
    { ...json, modules: [] },
    { ...json, pipelineOrder: null },
    { ...json, pipelineOrder: [1] },
    { ...json, pipelineOrder: ["output"], modules: { output: null } },
    {
      ...json,
      pipelineOrder: ["renderer"],
      modules: { renderer: { params: null } },
    },
    badCard({ type: "brightness", params: null }),
    badCard({ type: "cube", params: {} }),
    badCard({
      type: "importedCube",
      params: {
        size: 2,
        dataLines: Array(8).fill([0, 0, 0]),
        domainMax: [1, null, 1],
      },
    }),
  );
  const version = texture.version;
  for (const bad of invalids)
    expect(() => restored.importProject(JSON.stringify(bad))).toThrow();
  expect(texture.version).toBe(version);
  expect(restored.exportProject()).toBe(project);
  const change = secondHost.find("label", "LUT resolution").find("input");
  change.value = "6";
  change.dispatchEvent(new Event("change"));
  expect(restored.size).toBe(6);
  expect(texture.width).toBe(18);
  const none = secondHost.find("option", "None").parent!;
  none.value = none.find("option", "None").value;
  none.dispatchEvent(new Event("change"));
  expect(output.exposure).toBe(1);
  expect(
    JSON.parse(restored.exportProject()).modules.renderer.params.exposure,
  ).toBe(1.55);
  const open = secondHost.find("label", "Open grade project").find("input");
  Object.assign(open, { files: [new Blob([project])] });
  open.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(restored.exportProject()).toBe(project));
  const minimal = {
    version: 2,
    lutSize: 2,
    pipelineOrder: ["renderer", "importedCube_1", "gammaBal"],
    modules: {
      renderer: { params: {} },
      importedCube_1: {
        type: "importedCube",
        params: { size: 2, dataLines: Array(8).fill([0, 0, 0]) },
      },
      gammaBal: { type: "colorWheel", mode: "gammaBal", params: { r: 0.1 } },
    },
  };
  restored.importProject(JSON.stringify(minimal));
  expect(restored.outputEffect).toEqual({
    kind: "output-transform",
    toneMapping: "none",
    exposure: 1,
  });
  expect(restored.stages[0].params?.weight).toBe(1);
  expect(restored.stages[1].params?.red).toBe(0.1);
  expect(
    JSON.parse(restored.exportProject()).modules.importedCube_0.params.title,
  ).toBe("Imported LUT");
  restored.dispose();
  expect(() => restored.importProject(project)).toThrow(/disposed/);
  grade.dispose();
});

it("composes resolved effect passes in place, preserves rects and restores the previous draw on teardown", async () => {
  const { RenderGraph, RenderTarget, NullRenderer, COPY_EFFECT } =
    await import("@fourjs/render");
  const { Scene } = await import("@fourjs/scene");
  const host = new Element(),
    grade = new ColorGradingInspector(host, [], 3);
  const graph = new RenderGraph(),
    renderer = new NullRenderer();
  const draw = vi.spyOn(renderer, "renderEffect").mockImplementation(() => {});
  const source = new RenderTarget({ width: 2, height: 3 }),
    target = new RenderTarget({ width: 9, height: 5, colorSpace: "srgb" });
  const original = {
    kind: "effect" as const,
    source: source.colorTexture,
    target,
    effect: {
      kind: "output-transform" as const,
      toneMapping: "linear" as const,
      exposure: 1.4,
    },
    rect: { x: 2, y: 1, width: 4.9, height: 3 },
  };
  graph.addPass(
    "world",
    { root: new Scene(), views: [] },
    { transient: { width: 5, height: 3 } },
  );
  graph.addPass("screen", original, {
    inputs: ["world"],
    sourceTransient: "world",
  });
  expect(() => grade.connect(graph, "missing")).toThrow();
  expect(() => grade.connect(graph, "world")).toThrow();
  grade.connect(graph, "screen");
  grade.connect(graph, "screen");
  expect(grade.outputEffect).toEqual(original.effect);
  expect(grade.sceneGradingEnabled).toBe(true);
  expect(() => graph.bindEffectPass("screen", () => {})).toThrow();
  graph.execute(renderer);
  const [first, last] = draw.mock.calls.map(([call]) => call);
  const scratch = first.target!;
  expect([scratch.width, scratch.height, scratch.format]).toEqual([
    5,
    3,
    "rgba16float",
  ]);
  expect(first.source).toBe(graph.transientTarget("world")!.colorTexture);
  expect(first.rect).toBeUndefined();
  expect(first.effect).toBe(original.effect);
  expect(last.rect).toBe(original.rect);
  expect(last.source).toBe(scratch.colorTexture);
  expect(last.target).toBe(target);
  expect(last.effect).toBe(grade.effect);
  host.find("label", "Grade scene").find("input").checked = false;
  host
    .find("label", "Grade scene")
    .find("input")
    .dispatchEvent(new Event("change"));
  expect(grade.sceneGradingEnabled).toBe(false);
  expect(scratch.disposed).toBe(true);
  draw.mockClear();
  graph.execute(renderer);
  expect(draw).toHaveBeenCalledTimes(1);
  expect(draw.mock.calls[0][0].effect).toBe(original.effect);
  grade.sceneGradingEnabled = true;
  original.rect.height = 0;
  draw.mockClear();
  graph.execute(renderer);
  expect(draw).toHaveBeenCalledTimes(1);
  original.rect.height = 3;
  graph.addPass("copy", {
    kind: "effect",
    source: source.colorTexture,
    effect: COPY_EFFECT,
  });
  grade.connect(graph, "copy");
  draw.mockClear();
  graph.execute(renderer);
  const copied = draw.mock.calls.at(-1)![0];
  expect(copied.effect).toBe(grade.effect);
  expect(copied.source).toBe(source.colorTexture);
  expect(graph.removePass("copy")).toBe(true);
  expect(grade.sceneGradingEnabled).toBe(false);
  const plain = {
    kind: "effect" as const,
    source: source.colorTexture,
    effect: { kind: "grade" as const, exposure: 1.1 },
  };
  graph.addPass("custom", plain);
  grade.connect(graph, "custom");
  draw.mockClear();
  graph.execute(renderer);
  const custom = draw.mock.calls.at(-2)![0];
  expect(custom.effect).toBe(plain.effect);
  expect(custom.target!.width).toBe(source.width);
  source.resize(8, 6);
  graph.execute(renderer);
  expect(custom.target!.height).toBe(6);
  const encoded = new RenderTarget({ width: 2, height: 2, colorSpace: "srgb" });
  plain.source = encoded.colorTexture;
  graph.execute(renderer);
  expect(custom.target!.disposed).toBe(true);
  const converted = draw.mock.calls.at(-2)![0].target!;
  expect(converted.colorSpace).toBe("srgb");
  grade.disconnect();
  grade.disconnect();
  expect(custom.target!.disposed).toBe(true);
  draw.mockClear();
  graph.execute(renderer);
  expect(draw.mock.calls.at(-1)![0]).toBe(plain);
  grade.connect(graph, "screen");
  graph.execute(renderer);
  graph.dispose();
  expect(grade.sceneGradingEnabled).toBe(false);
  grade.connect(graph, "screen");
  grade.dispose();
  expect(() => grade.connect(graph, "screen")).toThrow(/disposed/);
  encoded.dispose();
  graph.dispose();
  source.dispose();
  target.dispose();
});

it("opens wrapped and flat legacy grades while preserving unmentioned renderer settings", () => {
  const grade = new ColorGradingInspector(new Element(), [], 3);
  grade.importProject(
    JSON.stringify({
      lutSize: 4,
      selectedToneMapping: 4,
      params: {
        temperature: 20,
        tint: -5,
        exposure: 0.2,
        brightness: 0.1,
        hueShift: 20,
        lift: { r: 0.2, y: 0 },
        gammaBal: { y: 0.2 },
        gain: { r: 0, g: 0, b: 0 },
        offset: { b: -0.1 },
        curves: {
          green: [
            { x: 0, y: 0.1 },
            { x: 1, y: 1 },
          ],
        },
        contrast: 1.1,
        contrastPivot: 0.4,
        saturation: 0.7,
        vibrance: 0.1,
        rendererToneMapping: 2,
        rendererExposure: 1.7,
        importedCubes: {
          custom: {
            size: 2,
            dataLines: Array(8).fill([0.5, 0.2, 0.1]),
            weight: 0.8,
          },
        },
      },
    }),
  );
  expect(grade.size).toBe(4);
  expect(grade.outputEffect).toMatchObject({
    toneMapping: "reinhard",
    exposure: 1.7,
  });
  expect(grade.stages.map((s) => s.kind)).toEqual([
    "whiteBalance",
    "exposure",
    "brightness",
    "hue",
    "lift",
    "gamma",
    "offset",
    "curves",
    "contrast",
    "saturation",
    "vibrance",
    "cube",
  ]);
  expect(grade.stages[5].params).toMatchObject({ master: 0.2 });
  expect(grade.stages[7].curves?.green?.[0]).toEqual({ x: 0, y: 0.1 });
  expect(grade.stages.at(-1)?.params).toEqual({ weight: 0.8 });
  grade.importProject(
    JSON.stringify({
      temperature: 0,
      curves: {
        rgb: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      },
    }),
  );
  expect(grade.stages.map((s) => s.kind)).toEqual([
    "whiteBalance",
    "lift",
    "gamma",
    "gain",
    "offset",
    "curves",
    "saturation",
    "vibrance",
  ]);
  expect(grade.size).toBe(4);
  expect(grade.outputEffect).toMatchObject({
    toneMapping: "reinhard",
    exposure: 1.7,
  });
  grade.importProject(
    JSON.stringify({
      selectedToneMapping: 7,
      params: {
        curves: {
          rgb: [
            { x: 0, y: 0 },
            { x: 0.5, y: 0.5 },
            { x: 1, y: 1 },
          ],
        },
      },
    }),
  );
  expect(grade.stages.map((s) => s.kind)).toEqual(["curves"]);
  expect(grade.outputEffect).toMatchObject({
    toneMapping: "neutral",
    exposure: 1.7,
  });
  const before = grade.exportProject(),
    version = grade.effect.textures.lut.version;
  for (const bad of [
    {},
    { params: [] },
    { params: null },
    { temperature: null },
    { params: { lift: 3 } },
    { params: { importedCubes: [] } },
    { params: { rendererExposure: 7 } },
    { params: { curves: { blue: 42 } } },
    { temperature: "warm" },
  ]) {
    expect(() => grade.importProject(JSON.stringify(bad))).toThrow();
  }
  expect(grade.exportProject()).toBe(before);
  expect(grade.effect.textures.lut.version).toBe(version);
  grade.dispose();
});
