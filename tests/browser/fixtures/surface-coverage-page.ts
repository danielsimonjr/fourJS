import { orderedLocalColor } from "./ordered-shader-locals.mjs";
import { subBuildColor, scopedColor } from "./shader-fragment-colors.mjs";
import { signatureColor } from "./shader-signature-color.mjs";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/surface-coverage-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(
  gpu: boolean,
  flow?: "functions" | "constructors" | "scopes" | "sub-builds" | "signature",
) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} ${flow}`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const front = new NodeMaterialBuilder(),
    back = new NodeMaterialBuilder();
  if (flow === "sub-builds") front.output.color = subBuildColor(front);
  else if (flow === "signature") front.output.color = signatureColor(front);
  else if (flow === "scopes") front.output.color = scopedColor(front);
  else if (flow) front.output.color = orderedLocalColor(front);
  else {
    front.output.coverage = front
      .uv()
      .swizzle("x")
      .compare(">=", front.uniform("cutoff", "float"));
    front.output.color = front.vec4(1, 0, 0, 1);
  }
  back.output.color = back.vec4(0, 0, 1, 1);
  const a = front.build(),
    b = back.build({ transparent: true });
  const scene = new Scene(),
    far = new Mesh(geometry, b);
  far.position.z = -1;
  scene.add(new Mesh(geometry, a), far);
  resolveWorldTransforms(scene);
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 2;
  const target = new RenderTarget({ width: 4, height: 1 });
  const view = createFullscreenViewport(c);
  const frames = [];
  try {
    for (const value of [0, 0.5, 1]) {
      a.setUniform("cutoff", value);
      native.render(scene, [view], undefined, target);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(target))],
        expected: r187("expected"),
      });
    }
    return frames;
  } finally {
    a.dispose();
    b.dispose();
    geometry.dispose();
    target.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    surfaceCoverageProbe: typeof probe;
  }
}
window.surfaceCoverageProbe = probe;
document.body.dataset.surfaceCoverage = "ready";
