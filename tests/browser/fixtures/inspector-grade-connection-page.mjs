import { ColorGradingInspector } from "fourJS/diagnostics";
import { COPY_EFFECT, RenderGraph, RenderTarget } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerEffectPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import * as T from "three/webgpu";
import { vec4 } from "three/tsl";
import { Inspector } from "three/addons/inspector/Inspector.js";
import { ColorGrading } from "three/addons/inspector/extensions/color-grading/ColorGrading.js";

window.gradeConnectionProbe = async (gpu) => {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const three = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await three.init();
  const color = [48 / 255, 92 / 255, 176 / 255, 1];
  const source = new RenderTarget({ width: 1, height: 1, depth: false }),
    dest = new RenderTarget({
      width: 1,
      height: 1,
      depth: false,
      colorSpace: "srgb",
    });
  const referenceTarget = new T.RenderTarget(1, 1);
  const profiler = new Inspector(),
    panelHost = document.createElement("section"),
    rows = [];
  document.body.appendChild(panelHost);
  three.inspector = profiler;
  try {
    for (const output of [false, true]) {
      const grade = new ColorGradingInspector(
        panelHost,
        [{ kind: "brightness", params: { brightness: 0.2 } }],
        8,
      );
      const graph = new RenderGraph();
      graph.addPass("scene", {
        root: new Scene(),
        views: [
          {
            ...createFullscreenViewport(new OrthographicCamera()),
            clearColor: color,
          },
        ],
        target: source,
      });
      graph.addPass(
        "screen",
        {
          kind: "effect",
          source: source.colorTexture,
          target: dest,
          effect: output
            ? { kind: "output-transform", toneMapping: "reinhard", exposure: 1 }
            : COPY_EFFECT,
        },
        { inputs: ["scene"] },
      );
      const extension = new ColorGrading();
      profiler.addTab(extension);
      const original = vec4(...color),
        pipeline = new T.RenderPipeline(three, original);
      pipeline.outputColorTransform = output;
      three.outputColorSpace = T.SRGBColorSpace;
      three.toneMapping = T.ReinhardToneMapping;
      three.toneMappingExposure = 1;
      let removed = false;
      async function snapshot(state) {
        graph.execute(renderer);
        const actual = Array.from(
          new Uint8Array(await renderer.readPixels(dest)),
        );
        three.setRenderTarget(referenceTarget);
        if (state === "before") {
          await new Promise((resolve, reject) => {
            void three.setAnimationLoop(() => {
              void three.setAnimationLoop(null);
              try {
                pipeline.render();
                resolve();
              } catch (error) {
                reject(error);
              }
            });
          });
        } else pipeline.render();
        const expected = Array.from(
          await three.readRenderTargetPixelsAsync(referenceTarget, 0, 0, 1, 1),
        );
        rows.push({ output, state, actual, expected });
      }
      const toggle = () => {
        const label = [...panelHost.querySelectorAll("label")].find(
          (el) => el.textContent === "Grade scene",
        );
        label.querySelector("input").click();
      };
      try {
        await snapshot("before");
        const json = JSON.parse(grade.exportProject());
        json.selectedToneMapping = T.ACESFilmicToneMapping;
        json.modules.renderer.params = {
          toneMapping: T.ACESFilmicToneMapping,
          exposure: 0.85,
        };
        grade.importProject(JSON.stringify(json));
        extension.load(json);
        grade.connect(graph, "screen");
        extension._toggleSceneGrading(true);
        await snapshot("enabled");
        grade.setStages([
          { kind: "saturation", params: { saturation: 0 } },
          { kind: "brightness", params: { brightness: -0.12 } },
        ]);
        extension.load(JSON.parse(grade.exportProject()));
        await snapshot("edited");
        toggle();
        extension._toggleSceneGrading(false);
        if (
          pipeline.outputNode !== original ||
          pipeline.outputColorTransform !== output ||
          three.toneMapping !== T.ReinhardToneMapping ||
          three.toneMappingExposure !== 1
        )
          throw Error("r187 did not restore the application pipeline");
        await snapshot("disabled");
        toggle();
        extension._toggleSceneGrading(true);
        await snapshot("reenabled");
        grade.dispose();
        profiler.removeTab(extension);
        removed = true;
        await snapshot("disposed");
      } finally {
        if (!removed) profiler.removeTab(extension);
        grade.dispose();
        graph.dispose();
        pipeline.dispose();
      }
    }
    return rows;
  } finally {
    profiler.dispose();
    panelHost.remove();
    source.dispose();
    dest.dispose();
    renderer.dispose();
    referenceTarget.dispose();
    three.dispose();
  }
};
document.body.dataset.gradeConnection = "ready";
