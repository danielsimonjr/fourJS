import { afterEach, describe, expect, it, vi } from "vitest";
import { ColorGrading } from "../src/compat/addons/inspector/extensions/color-grading/ColorGrading.js";
import { BrightnessModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/BrightnessModule.js";
import { ColorWheelModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js";
import { ContrastModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ContrastModule.js";
import { CurvesModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/CurvesModule.js";
import { ExposureHueModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ExposureHueModule.js";
import { ExposureModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ExposureModule.js";
import { HueModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/HueModule.js";
import { ImportedCubeModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js";
import { Module } from "../src/compat/addons/inspector/extensions/color-grading/modules/Module.js";
import { SaturationModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/SaturationModule.js";
import { SatVibranceModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/SatVibranceModule.js";
import { VibranceModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/VibranceModule.js";
import { WhiteBalanceModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js";

type Rgb = [number, number, number];
const pixel: Rgb = [0.2, 0.4, 0.6];
const invert =
  "LUT_3D_SIZE 2\n" +
  [0, 1, 2, 3, 4, 5, 6, 7]
    .map((i) => `${1 - (i & 1)} ${1 - ((i >> 1) & 1)} ${1 - (i >> 2)}`)
    .join("\n");

function expectRgb(actual: ArrayLike<number>, expected: Rgb) {
  expected.forEach((value, index) =>
    expect(actual[index]).toBeCloseTo(value, 5),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("grade module parameters", () => {
  it.each([
    new SaturationModule({ saturation: 0.5 }),
    new VibranceModule({ vibrance: -1 }),
    new SatVibranceModule({ saturation: 0.5 }),
  ])("preserves HDR value through %s", (module) => {
    const lift = new ExposureModule({ exposure: 1 });
    const lower = new ExposureModule({ exposure: -1 });
    expectRgb(lower.apply(module.apply(lift.apply([1, 0, 0]))), [1, 0.5, 0.5]);
  });

  it.each([
    ["brightness", new BrightnessModule()],
    ["contrast", new ContrastModule()],
    ["exposure", new ExposureModule()],
    ["exposure and hue", new ExposureHueModule()],
    ["hue", new HueModule()],
    ["cube", new ImportedCubeModule()],
    ["saturation", new SaturationModule()],
    ["saturation and vibrance", new SatVibranceModule()],
    ["vibrance", new VibranceModule()],
    ["white balance", new WhiteBalanceModule()],
    ["lift", new ColorWheelModule()],
    ["gamma", new ColorWheelModule({ mode: "gamma" })],
    ["gain", new ColorWheelModule({ mode: "gain" })],
    ["offset", new ColorWheelModule({ mode: "offset" })],
  ])("treats missing %s parameters as identity", (_name, module) => {
    module.params = {};
    expectRgb(module.apply(pixel), pixel);
  });

  it("applies every wheel mode with initial values", () => {
    const apply = (mode: "lift" | "gamma" | "gain" | "offset", rgb = pixel) =>
      new ColorWheelModule({
        mode,
        red: 1,
        green: 0,
        blue: 0,
        master: 0,
      }).apply(rgb);
    expectRgb(apply("lift"), [1, 0.4, 0.6]);
    expectRgb(apply("gamma"), [Math.sqrt(0.2), 0.4, 0.6]);
    expectRgb(apply("gamma", [-1, 0, 0]), [-1, 0, 0]);
    expectRgb(apply("gain"), [0.4, 0.4, 0.6]);
    expectRgb(apply("offset"), [1.2, 0.4, 0.6]);
  });

  it("scales vibrance by saturation in both directions", () => {
    for (const make of [
      (vibrance: number) => new VibranceModule({ vibrance }),
      (vibrance: number) => new SatVibranceModule({ vibrance }),
    ]) {
      expectRgb(make(-1).apply([1, 0.5, 0.5]), [1, 0.75, 0.75]);
      expectRgb(make(1).apply([1, 0.5, 0.5]), [1, 0.25, 0.25]);
    }
    expectRgb(
      new SatVibranceModule({ saturation: 0 }).apply([1, 0.5, -1]),
      [1, 1, 1],
    );
  });

  it("keeps HDR luminance while it rotates hue", () => {
    expectRgb(new HueModule({ hue: 120 }).apply([2, -1, 0]), [0, 2, 0]);
    expectRgb(new HueModule({ hue: 120 }).apply([1, 0, 0]), [0, 1, 0]);
    expectRgb(
      new ExposureHueModule({ exposure: 1, hue: 120 }).apply([1, -1, 0]),
      [0, 2, 0],
    );
    expectRgb(new ExposureHueModule({ hue: 120 }).apply([1, 0, 0]), [0, 1, 0]);
  });

  it("blends, bypasses and resets an imported cube", () => {
    const module = new ImportedCubeModule({ cube: invert, weight: 0.5 });
    expectRgb(module.apply(pixel), [0.5, 0.5, 0.5]);
    module.params["weight"] = 0;
    expectRgb(module.apply(pixel), pixel);
    delete module.params["weight"];
    expectRgb(module.apply(pixel), [0.8, 0.6, 0.4]);
    module.params["cube"] = "  ";
    module.updateUI();
    expectRgb(module.apply(pixel), pixel);
    module.params["cube"] = 5;
    expectRgb(module.apply(pixel), pixel);
    module.fromJSON({ params: { cube: invert } });
    module.reset();
    expectRgb(module.apply(pixel), pixel);
  });

  it("reads curves through copies", () => {
    const module = new CurvesModule({ curves: { rgb: [{ x: 0, y: 1 }] } });
    expectRgb(module.apply(pixel), [1, 1, 1]);
    module.reset();
    expectRgb(module.apply(pixel), pixel);
  });
});

describe("grade module controls", () => {
  const document = () => {
    const created: { tag: string; element: ReturnType<typeof element> }[] = [];
    const element = () =>
      Object.assign(new EventTarget(), {
        className: "",
        textContent: "",
        value: "",
        setAttribute() {},
        append() {},
      });
    return {
      created,
      createElement(tag: string) {
        const value = element();
        created.push({ tag, element: value });
        return value;
      },
    };
  };

  it("creates nothing without a document", () => {
    const module = new Module();
    expect(module.createCardHeader()).toBeNull();
    expect(module.createSliderControl("L", "k", 0, 1, 0.1, 0)).toBeNull();
    expectRgb(module.applyPixel([1, 2, 3]), [1, 2, 3]);
  });

  it("binds a slider from the global document to its parameter", () => {
    const doc = document();
    vi.stubGlobal("document", doc);
    const module = new Module("m", "M", { k: 0 });
    const changed = vi.fn();
    module.onChange = changed;
    expect(module.createCardHeader()?.textContent).toBe("M");
    module.createSliderControl("L", "k", 0, 1, 0.1, 0.5);
    const input = doc.created.find((item) => item.tag === "input")!.element;
    expect(input.value).toBe("0.5");
    input.value = "0.75";
    input.dispatchEvent(new Event("input"));
    input.value = "x";
    input.dispatchEvent(new Event("input"));
    expect(module.params["k"]).toBe(0.75);
    expect(changed).toHaveBeenCalledOnce();
    module.reset();
    expect(input.value).toBe("0");
    module.params = {};
    input.value = "kept";
    module.updateUI();
    expect(input.value).toBe("kept");
  });

  it("ignores state that is not an object", () => {
    const module = new ExposureModule({ exposure: 1 });
    module.fromJSON(null);
    module.fromJSON({});
    expect(module.toJSON()).toMatchObject({
      enabled: true,
      params: { exposure: 1 },
    });
    module.fromJSON({ enabled: false });
    expectRgb(module.apply(pixel), pixel);
  });
});

describe("ColorGrading stacks", () => {
  const ids = [
    "whiteBalance",
    "exposure",
    "contrast",
    "lift",
    "gamma",
    "gain",
    "offset",
    "curves",
    "saturation",
    "vibrance",
    "brightness",
    "exposureHue",
    "hue",
    "cube",
    "output",
    "renderer",
    "satVibrance",
    "module",
  ];
  const stack = (names: string[]) =>
    names.map((id) => ({ id, name: id, enabled: true, params: {} }));

  it("builds every known module in the saved order", () => {
    const grading = new ColorGrading([]);
    grading.load(JSON.stringify({ lutSize: 2, modules: stack(ids) }));
    expect(grading.toJSON().modules.map((module) => module.id)).toEqual(ids);
    expectRgb(grading.lutData.subarray(21), [1, 1, 1]);
    grading.onLayoutChange();
    grading.onOrientationChange();
    expect(grading.serialize()).toMatchObject({ lutSize: 2, active: false });
  });

  it("keeps its state when a saved stack is invalid", () => {
    const grading = new ColorGrading([new ExposureModule({ exposure: 1 })]);
    const before = grading.serialize();
    const saved = {
      id: "exposure",
      name: "Exposure",
      enabled: false,
      params: { exposure: 3 },
    };
    expect(() =>
      grading.deserialize({ modules: [saved, ...stack(["nope"])] }),
    ).toThrow("Unknown color grading module: nope");
    expect(() => grading.load({ modules: [saved, null!] })).toThrow(
      "Expected a color grading module ID.",
    );
    expect(() => grading.load('{"modules":[{}]}')).toThrow(TypeError);
    expect(() => grading.load('{"modules":{}}')).toThrow(
      "Expected an ordered color grading module stack.",
    );
    expect(grading.serialize()).toEqual(before);
  });

  it("ignores empty state and keeps modules when none are saved", () => {
    const grading = new ColorGrading([new ExposureModule()]);
    const module = grading.modules[0];
    grading.deserialize(null);
    grading.load("5");
    grading.load({ active: true });
    expect(grading.active).toBe(true);
    expect(grading.modules[0]).toBe(module);
  });

  it("binds and releases the renderer effect", () => {
    const release = vi.fn();
    const bind = vi.fn(() => release);
    const grading = new ColorGrading();
    grading.init({ renderer: { bindColorGrading: bind } });
    grading.setActive(true);
    grading.update();
    expect(bind).toHaveBeenCalledOnce();
    grading.setActive(false);
    expect(release).toHaveBeenCalledOnce();
    grading.setActive(true);
    grading.dispose();
    expect(release).toHaveBeenCalledTimes(2);
    expect(grading.inspector).toBeNull();
  });
});
