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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-grade-connection-page.json" with { type: "json" };
const recorded = recordedPage(recording);

window.gradeConnectionProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const color = [48 / 255, 92 / 255, 176 / 255, 1];
  const source = new RenderTarget({ width: 1, height: 1, depth: false }),
    dest = new RenderTarget({
      width: 1,
      height: 1,
      depth: false,
      colorSpace: "srgb",
    });
  const panelHost = document.createElement("section"),
    rows = [];
  document.body.appendChild(panelHost);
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
      async function snapshot(state) {
        graph.execute(renderer);
        const actual = Array.from(
          new Uint8Array(await renderer.readPixels(dest)),
        );
        const expected = r187("pixel");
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
        json.selectedToneMapping = 4; // r187 ACESFilmicToneMapping
        json.modules.renderer.params = {
          toneMapping: 4,
          exposure: 0.85,
        };
        grade.importProject(JSON.stringify(json));
        grade.connect(graph, "screen");
        await snapshot("enabled");
        grade.setStages([
          { kind: "saturation", params: { saturation: 0 } },
          { kind: "brightness", params: { brightness: -0.12 } },
        ]);
        // r187 drew the recorded pixels from exactly this exported project.
        const exported = grade.exportProject();
        if (exported !== r187("loaded project"))
          throw Error("The exported grading project changed: " + exported);
        await snapshot("edited");
        toggle();
        await snapshot("disabled");
        toggle();
        await snapshot("reenabled");
        grade.dispose();
        await snapshot("disposed");
      } finally {
        grade.dispose();
        graph.dispose();
      }
    }
    return rows;
  } finally {
    panelHost.remove();
    source.dispose();
    dest.dispose();
    renderer.dispose();
  }
};
document.body.dataset.gradeConnection = "ready";
