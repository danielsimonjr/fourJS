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
import { Inspector } from "three/addons/inspector/Inspector.js";
import {
  LUT_PRESETS,
  sample3DLUT,
} from "three/addons/inspector/extensions/color-grading/LUTMath.js";
import { ColorGrading } from "three/addons/inspector/extensions/color-grading/ColorGrading.js";
import * as T from "three/webgpu";
import { vec4, texture3D, renderOutput } from "three/tsl";
import { lut3D } from "three/addons/tsl/display/Lut3DNode.js";
import { WhiteBalanceModule } from "three/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js";
import { ExposureModule } from "three/addons/inspector/extensions/color-grading/modules/ExposureModule.js";
import { BrightnessModule } from "three/addons/inspector/extensions/color-grading/modules/BrightnessModule.js";
import { HueModule } from "three/addons/inspector/extensions/color-grading/modules/HueModule.js";
import { ContrastModule } from "three/addons/inspector/extensions/color-grading/modules/ContrastModule.js";
import { SaturationModule } from "three/addons/inspector/extensions/color-grading/modules/SaturationModule.js";
import { VibranceModule } from "three/addons/inspector/extensions/color-grading/modules/VibranceModule.js";
import { CurveEditor } from "three/addons/inspector/extensions/color-grading/CurveEditor.js";
import { CurvesModule } from "three/addons/inspector/extensions/color-grading/modules/CurvesModule.js";
import { ColorWheelModule } from "three/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js";
const classes = {
  curves: CurvesModule,
  whiteBalance: WhiteBalanceModule,
  exposure: ExposureModule,
  brightness: BrightnessModule,
  hue: HueModule,
  contrast: ContrastModule,
  saturation: SaturationModule,
  vibrance: VibranceModule,
};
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
function reference(entries, size) {
  const modules = entries.map(
    ({ kind, params = {}, enabled = true, curves }) => {
      const Factory = classes[kind];
      const mod = Factory
        ? new Factory({
            ...params,
            curves,
            hueShift: params.hue,
            contrastPivot: params.pivot,
          })
        : new ColorWheelModule(kind === "gamma" ? "gammaBal" : kind, kind, {
            r: params.red ?? 0,
            g: params.green ?? 0,
            b: params.blue ?? 0,
            y: params.master ?? 0,
          });
      mod.enabled = enabled;
      return mod;
    },
  );
  return ColorGrading.prototype.generate3DLUTData.call(
    {
      pipelineOrder: modules.map((_, i) => i),
      modulesMap: new Map(modules.map((mod, i) => [i, mod])),
    },
    size,
  );
}
let wheelEditors;
window.mountGradeWheels = () => {
  const kinds = ["lift", "gamma", "gain", "offset"];
  const host = document.createElement("div");
  host.style.cssText =
    "display:grid;grid-template-columns:1fr 1fr;align-items:start";
  const native = document.createElement("section");
  const other = document.createElement("section");
  host.append(native, other);
  document.body.append(host);
  const panel = new ColorGradingInspector(
    native,
    kinds.map((kind) => ({ kind, params: { master: 0.14 } })),
    8,
  );
  const upstream = kinds.map((kind) => {
    const stage = new ColorWheelModule(
      kind === "gamma" ? "gammaBal" : kind,
      kind,
      { y: 0.14 },
    );
    stage.updateUI();
    stage.domElement.dataset.referenceWheel = kind;
    other.append(stage.domElement);
    return stage;
  });
  wheelEditors = { host, panel, upstream };
};
window.readGradeWheel = (index) => {
  const { panel, upstream } = wheelEditors;
  const { r, g, b, y } = upstream[index].params;
  const disc = wheelEditors.host.querySelectorAll(
    '[aria-label$=" color wheel"]',
  )[index];
  const bounds = disc.getBoundingClientRect();
  const marker = disc.lastElementChild.getBoundingClientRect();
  // Read the white marker drawn by the upstream widget.
  const canvas = upstream[index].wheel.canvas;
  const image = canvas
    .getContext("2d")
    .getImageData(0, 0, canvas.width, canvas.height).data;
  let x = 0,
    ySum = 0,
    count = 0;
  for (let i = 0; i < image.length; i += 4) {
    if (
      image[i] < 250 ||
      image[i + 1] < 250 ||
      image[i + 2] < 250 ||
      image[i + 3] !== 255
    )
      continue;
    x += ((i / 4) % canvas.width) + 0.5;
    ySum += Math.floor(i / 4 / canvas.width) + 0.5;
    count++;
  }
  return {
    channels: [
      panel.stages[index].params,
      { red: r, green: g, blue: b, master: y },
    ],
    centers: [
      [
        marker.left + marker.width / 2 - bounds.left,
        marker.top + marker.height / 2 - bounds.top,
      ],
      [x / count, ySum / count],
    ],
  };
};
document.body.dataset.gradeInspector = "ready";
window.inspectGradeProbe = async (gpu) => {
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
  const three = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await three.init();
  three.outputColorSpace = T.LinearSRGBColorSpace;
  const cube = new T.Data3DTexture(new Float32Array(4 * 8 ** 3), 8, 8, 8);
  cube.format = T.RGBAFormat;
  cube.type = T.FloatType;
  cube.minFilter = cube.magFilter = T.LinearFilter;
  const mat = new T.MeshBasicNodeMaterial();
  mat.fragmentNode = lut3D(
    vec4(...input.map((v) => v / 255)),
    texture3D(cube),
    8,
    1,
  );
  const quad = new T.QuadMesh(mat),
    out = new T.RenderTarget(1, 1);
  const snap = async (
    entries,
    expected = reference(entries, 8),
    source = src,
  ) => {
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
    cube.image.data.set(expected);
    cube.needsUpdate = true;
    three.setRenderTarget(out);
    quad.render(three);
    const oracle = Array.from(
      await three.readRenderTargetPixelsAsync(out, 0, 0, 1, 1),
    );
    rows.push({
      max,
      pixel,
      oracle,
      stable: effect === panel.effect && texture === panel.effect.textures.lut,
    });
  };
  try {
    await snap([]);
    panel.setStages(stages);
    await snap(stages);
    const reversed = [...stages]
      .reverse()
      .map((s) =>
        s.kind === "vibrance" ? { ...s, params: { vibrance: -0.84 } } : s,
      );
    panel.setStages(reversed);
    await snap(reversed);
    const toggle = [...host.querySelectorAll("label")]
      .find((l) => l.textContent === "Enabled")
      .querySelector("input");
    toggle.click();
    await snap(
      reversed.map((s, i) => (i === 0 ? { ...s, enabled: false } : s)),
    );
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
    await snap(includeCurves);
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
    await snap(includeCurves);
    const profiler = new Inspector();
    for (const [name, params] of Object.entries(LUT_PRESETS)) {
      const upstream = new ColorGrading();
      profiler.addTab(upstream);
      try {
        upstream.load({ params });
        panel.applyPreset(name);
        const expectedOrder = upstream.pipelineOrder
          .filter((k) => k !== "renderer" && k !== "output")
          .map((k) => (k === "gammaBal" ? "gamma" : k));
        const order = panel.stages.map((s) => s.kind);
        if (order.join() !== expectedOrder.join())
          throw Error("Mismatched preset order: " + name);
        const expected = upstream.generate3DLUTData(8);
        await snap([], expected);
        panel.importProject(JSON.stringify({ params }));
        if (panel.stages.map((s) => s.kind).join() !== expectedOrder.join())
          throw Error("Mismatched legacy preset order: " + name);
        await snap([], expected);
      } finally {
        profiler.removeTab(upstream);
      }
    }
    profiler.dispose();
    if (wheelEditors) {
      const { upstream } = wheelEditors;
      const expected = ColorGrading.prototype.generate3DLUTData.call(
        {
          pipelineOrder: upstream.map((stage) => stage.id),
          modulesMap: new Map(upstream.map((stage) => [stage.id, stage])),
        },
        8,
      );
      panel.setStages(wheelEditors.panel.stages);
      await snap([], expected);
    }
    const saved = new ColorGrading(),
      sceneInspector = new Inspector();
    const converted = new RenderTarget({
      width: 1,
      height: 1,
      depth: false,
      format: "rgba16float",
    });
    sceneInspector.addTab(saved);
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
        const upstream = sample3DLUT(0.5, 0.5, 0.5, 2, oneCorner)[0];
        if (native !== 0.125 || upstream !== 0)
          throw Error(
            "Unexpected imported CUBE corner weights: " + [native, upstream],
          );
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
      saved.deserialize(JSON.parse(portable));
      // An upstream edit after opening the native project must survive saving it again.
      const imported = saved.pipelineOrder.find((id) =>
        id.startsWith("importedCube_"),
      );
      saved.modulesMap.get(imported).fromJSON({ params: { weight: 0.63 } });
      const pivot = saved.modulesMap.get("contrast");
      pivot.fromJSON({ params: { contrast: 1.18, contrastPivot: 0.46 } });
      const expected = saved.generate3DLUTData(8);
      // Force a resize of a texture already used by both renderers.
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
      const color = vec4(...input.map((v) => v / 255));
      for (const mode of [
        T.NoToneMapping,
        T.LinearToneMapping,
        T.ReinhardToneMapping,
        T.CineonToneMapping,
        T.ACESFilmicToneMapping,
        T.AgXToneMapping,
        T.NeutralToneMapping,
      ]) {
        saved.selectedToneMapping = mode;
        saved.modulesMap
          .get("renderer")
          .fromJSON({ params: { toneMapping: mode, exposure: 0.75 } });
        panel.importProject(JSON.stringify(saved.serialize()));
        renderer.renderEffect({
          kind: "effect",
          source: src.colorTexture,
          target: converted,
          effect: panel.outputEffect,
        });
        three.toneMappingExposure = 0.75;
        const display = renderOutput(color, mode, T.SRGBColorSpace);
        // Native scene targets carry straight RGB; r187 supports this input convention on RenderOutputNode.
        display.premultipliedAlpha = false;
        mat.fragmentNode = lut3D(display, texture3D(cube), 8, 1);
        mat.needsUpdate = true;
        await snap([], expected, converted);
        rows.at(-1).mode = mode;
      }
    } finally {
      converted.dispose();
      sceneInspector.removeTab(saved);
      sceneInspector.dispose();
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
    out.dispose();
    cube.dispose();
    mat.dispose();
    three.dispose();
  }
};

window.mountCurveEditors = () => {
  const wrap = document.createElement("div");
  wrap.style.cssText = "display:flex;align-items:flex-start;gap:40px";
  const boxes = ["native-curve", "r187-curve"].map((id) => {
    const element = document.createElement("section");
    element.id = id;
    element.style.width = "256px";
    wrap.appendChild(element);
    return element;
  });
  document.body.appendChild(wrap);
  const grade = new ColorGradingInspector(boxes[0], [{ kind: "curves" }], 5);
  const reference = new CurveEditor();
  boxes[1].appendChild(reference.domElement);
  window.curveEditorState = () => [
    grade.stages[0].curves.rgb,
    reference.getCurves().rgb,
  ];
  window.resizeCurveEditors = (width) => {
    for (const box of boxes) box.style.width = width + "px";
  };
};
