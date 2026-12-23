import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerSkinningPipeline as registerGlSkinning,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerSkinningPipeline as registerGpuSkinning,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/three-object-rigs-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const BONE_HEIGHTS = [0, 0.375];

export async function probeThreeObjectRigs(backend: "webgl" | "webgpu") {
  const r187 = recorded("rigged scene");
  const asset = parseThreeObject(r187.wire),
    s = asset.root as Scene;
  const camera = new OrthographicCamera({
    left: -1.5,
    right: 1.5,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  s.add(camera);
  registerGlSkinning();
  registerGpuSkinning();
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(48, 32);
  const target = new RenderTarget({ width: 48, height: 32 });
  try {
    const results = [];
    for (const [pose, y] of BONE_HEIGHTS.entries()) {
      asset.nodes.get(r187.bone)!.position.set(0, y, 0);
      const expected = r187.frames[pose];
      resolveWorldTransforms(s);
      native.render(
        s,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await native.readPixels(target));
      let max = 0,
        red = 0,
        green = 0,
        blueY = 0;
      for (let i = 0; i < actual.length; i += 4) {
        for (let c = 0; c < 4; c++)
          max = Math.max(max, Math.abs(actual[i + c] - expected[i + c]));
        if (actual[i] > 0) red++;
        if (actual[i + 1] > 0) green++;
        if (actual[i + 2] > 0) blueY += Math.floor(i / (4 * 48));
      }
      const errors = Array.from(
        { length: 4 },
        (_, c) =>
          actual.filter((v, i) => i % 4 === c && Math.abs(v - expected[i]) > 1)
            .length,
      );
      results.push({ max, red, green, blueY, errors });
    }
    return results;
  } finally {
    native.dispose();
    target.dispose();
    asset.dispose();
  }
}
