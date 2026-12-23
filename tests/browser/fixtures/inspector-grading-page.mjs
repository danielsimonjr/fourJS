import { ColorGradingInspector } from "fourJS/diagnostics";
import { RenderTarget } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-grading-page.json" with { type: "json" };

const recorded = recordedPage(recording);
const stages = [
  { kind: "whiteBalance", params: { temperature: 20, tint: -15 } },
  { kind: "exposure", params: { exposure: 0.6 } },
  { kind: "brightness", params: { brightness: -0.16 } },
  { kind: "hue", params: { hue: -75 } },
  { kind: "lift", params: { red: -0.14, blue: 0.09 } },
  { kind: "gamma", params: { green: 0.12, master: -0.04 } },
  { kind: "gain", params: { blue: 0.1, master: 0.12 } },
  { kind: "offset", params: { red: -0.13, green: 0.04 } },
  { kind: "contrast", params: { contrast: 0.7, pivot: 0.44 } },
  { kind: "saturation", params: { saturation: 1.4 } },
  { kind: "vibrance", params: { vibrance: 0.34 } },
];
let wheelEditors;
// The pose and marker of each color wheel after every edit, in order.
const wheelReadings = [0, 1, 2, 3].map((index) =>
  recorded.inOrder(`wheel ${index}`),
);
window.mountGradeWheels = () => {
  const kinds = ["lift", "gamma", "gain", "offset"];
  const host = document.createElement("div");
  host.style.cssText =
    "display:grid;grid-template-columns:1fr 1fr;align-items:start";
  const native = document.createElement("section");
  host.append(native);
  document.body.append(host);
  const panel = new ColorGradingInspector(
    native,
    kinds.map((kind) => ({ kind, params: { master: 0.14 } })),
    8,
  );
  wheelEditors = { host, panel };
};
window.readGradeWheel = (index) => {
  const { panel } = wheelEditors;
  const disc = wheelEditors.host.querySelectorAll(
    '[aria-label$=" color wheel"]',
  )[index];
  const bounds = disc.getBoundingClientRect();
  const marker = disc.lastElementChild.getBoundingClientRect();
  const { channels, center } = wheelReadings[index]("wheel");
  return {
    channels: [panel.stages[index].params, channels],
    centers: [
      [
        marker.left + marker.width / 2 - bounds.left,
        marker.top + marker.height / 2 - bounds.top,
      ],
      center,
    ],
  };
};
document.body.dataset.gradeInspector = "ready";
window.inspectGradeProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const host = document.createElement("section"),
    panel = new ColorGradingInspector(host, [], 8),
    scene = new Scene();
  document.body.append(host);
  const src = new RenderTarget({ width: 1, height: 1, depth: false }),
    dest = new RenderTarget({ width: 1, height: 1, depth: false });
  const input = [64, 113, 191, 170],
    rows = [],
    effect = panel.effect,
    texture = effect.textures.lut;
  renderer.render(
    scene,
    [
      {
        ...createFullscreenViewport(new OrthographicCamera()),
        clearColor: input.map((v) => v / 255),
      },
    ],
    undefined,
    src,
  );
  const snap = async (expected, source = src) => {
    const actual = panel.exportLut().rgb;
    let max = 0;
    for (let i = 0; i < actual.length; i += 3) {
      const j = (i / 3) * 4;
      for (let c = 0; c < 3; c++)
        max = Math.max(max, Math.abs(expected[j + c] - actual[i + c]));
    }
    renderer.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target: dest,
      effect,
    });
    const pixel = Array.from(new Uint8Array(await renderer.readPixels(dest)));
    const oracle = r187("oracle");
    rows.push({
      max,
      pixel,
      oracle,
      stable: effect === panel.effect && texture === panel.effect.textures.lut,
    });
  };
  try {
    await snap(recorded("LUT identity"));
    panel.setStages(stages);
    await snap(recorded("LUT stages"));
    const reversed = [...stages]
      .reverse()
      .map((s) =>
        s.kind === "vibrance" ? { ...s, params: { vibrance: -0.84 } } : s,
      );
    panel.setStages(reversed);
    await snap(recorded("LUT reversed"));
    const toggle = [...host.querySelectorAll("label")]
      .find((l) => l.textContent === "Enabled")
      .querySelector("input");
    toggle.click();
    await snap(recorded("LUT first stage off"));
    const points = (...pairs) => pairs.map(([x, y]) => ({ x, y }));
    const curves = {
      rgb: points(
        [0, 0.06],
        [0.18, 0.36],
        [0.49, 0.28],
        [0.67, 0.84],
        [1, 0.96],
      ),
      red: points([0.13, 0.23], [0.47, 0.89], [0.87, 0.3]),
      green: points([0, 1], [0.36, 0.4], [1, 0]),
      blue: points([0.4, 0.31]),
    };
    const includeCurves = [
      { kind: "exposure", params: { exposure: 0.6 } },
      { kind: "curves", curves },
      { kind: "brightness", params: { brightness: -0.05 } },
    ];
    panel.setStages(includeCurves);
    await snap(recorded("LUT curves"));
    const stage = [...host.querySelectorAll("details")].find(
      (el) => el.querySelector("summary")?.textContent === "Curves",
    );
    const control = (el, text) =>
      [...el.querySelectorAll("label")]
        .find((label) => label.textContent === text)
        .querySelector("input");
    const selector = stage.querySelector("select");
    selector.value = [...selector.options].find(
      (o) => o.textContent === "Green",
    ).value;
    selector.dispatchEvent(new Event("change"));
    const editedStage = [...host.querySelectorAll("details")].find(
      (el) => el.querySelector("summary")?.textContent === "Curves",
    );
    const edited = control(editedStage, "Output 2");
    edited.value = ".79";
    edited.dispatchEvent(new Event("change"));
    curves.green[1].y = 0.79;
    await snap(recorded("LUT edited curve"));
    for (const [name, params] of recorded("presets")) {
      panel.applyPreset(name);
      const expectedOrder = recorded(`order ${name}`);
      const order = panel.stages.map((s) => s.kind);
      if (order.join() !== expectedOrder.join())
        throw Error("Mismatched preset order: " + name);
      const expected = recorded(`LUT ${name}`);
      await snap(expected);
      panel.importProject(JSON.stringify({ params }));
      if (panel.stages.map((s) => s.kind).join() !== expectedOrder.join())
        throw Error("Mismatched legacy preset order: " + name);
      await snap(expected);
    }
    if (wheelEditors) {
      const expected = recorded("LUT wheels");
      panel.setStages(wheelEditors.panel.stages);
      await snap(expected);
    }
    const converted = new RenderTarget({
      width: 1,
      height: 1,
      depth: false,
      format: "rgba16float",
    });
    try {
      const oneCorner = Array.from({ length: 8 }, (_, i) =>
        i === 3 ? [1, 1, 1] : [0, 0, 0],
      );
      const centerPanel = new ColorGradingInspector(
        document.createElement("div"),
        [],
        3,
      );
      try {
        centerPanel.importCube(
          ["LUT_3D_SIZE 2", ...oneCorner.map((v) => v.join(" "))].join("\n"),
        );
        const native = centerPanel.exportLut().rgb[3 * (1 + 3 * (1 + 3))];
        // three r187 returns 0 here: its sampler skips this corner.
        if (native !== 0.125)
          throw Error("Unexpected imported CUBE corner weights: " + native);
      } finally {
        centerPanel.dispose();
      }
      panel.applyPreset("Vintage Warm Film");
      // r187 reads the low-green corner twice at high red on the lower blue plane.
      // Equal high-red corners isolate project serialization from that interpolation bug.
      panel.importCube(
        [
          'TITLE "Mixer"',
          "LUT_3D_SIZE 2",
          "0 0.5 0",
          "0.5 0 1",
          "0.2 0.6 0",
          "0.5 0 1",
          "0.1 1 0.3",
          "0 0.1 0.9",
          "0.6 0.5 1",
          "0 0.1 0.9",
        ].join("\n"),
        0.42,
      );
      panel.setStages([
        ...panel.stages,
        { kind: "exposure", enabled: false, params: { exposure: 1.1 } },
      ]);
      const portable = panel.exportProject();
      // r187 opened exactly this project before the edits recorded below.
      if (portable !== recorded("project opened by r187"))
        throw Error("The exported grading project changed: " + portable);
      const expected = recorded("LUT edited project");
      // Force a resize of a texture already used by the renderer.
      panel.importProject(
        JSON.stringify({ ...JSON.parse(portable), lutSize: 3 }),
      );
      panel.setStages([{ kind: "brightness", params: { brightness: 1 } }]);
      renderer.renderEffect({
        kind: "effect",
        source: src.colorTexture,
        target: dest,
        effect,
      });
      const resized = new Uint8Array(await renderer.readPixels(dest));
      if (!resized.slice(0, 3).every((v) => v === 255))
        throw Error("Stale resized grading LUT: " + resized);
      for (const mode of [
        0, // NoToneMapping
        1, // LinearToneMapping
        2, // ReinhardToneMapping
        3, // CineonToneMapping
        4, // ACESFilmicToneMapping
        6, // AgXToneMapping
        7, // NeutralToneMapping
      ]) {
        panel.importProject(
          recorded(`edited project with tone mapping ${mode}`),
        );
        renderer.renderEffect({
          kind: "effect",
          source: src.colorTexture,
          target: converted,
          effect: panel.outputEffect,
        });
        await snap(expected, converted);
        rows.at(-1).mode = mode;
      }
    } finally {
      converted.dispose();
    }
    return rows;
  } finally {
    panel.dispose();
    host.remove();
    wheelEditors?.panel.dispose();
    wheelEditors?.host.remove();
    wheelEditors = undefined;
    src.dispose();
    dest.dispose();
    renderer.dispose();
  }
};

window.mountCurveEditor = () => {
  const wrap = document.createElement("div");
  wrap.style.cssText = "display:flex;align-items:flex-start;gap:40px";
  const box = document.createElement("section");
  box.id = "native-curve";
  box.style.width = "256px";
  wrap.appendChild(box);
  document.body.appendChild(wrap);
  const grade = new ColorGradingInspector(box, [{ kind: "curves" }], 5);
  const r187 = recorded.inOrder("curve editor");
  window.curveEditorState = () => [grade.stages[0].curves.rgb, r187("points")];
  window.resizeCurveEditor = (width) => {
    box.style.width = width + "px";
  };
};
