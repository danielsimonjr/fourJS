import { createThreeObjectLoader } from "fourJS";
import { RenderTarget, getEnvironmentLight } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerSkinningPipeline as registerGlSkinning,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerSkinningPipeline as registerGpuSkinning,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  resolveWorldTransforms,
  type OrthographicCamera,
} from "@fourjs/scene";
import { AnimationMixer } from "@fourjs/animation";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/three-mixed-scene-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const TIMES = [0, 0.85],
  WIDTH = 96,
  HEIGHT = 48;

/** The RGB of each object's test pixels, and the number of white line pixels. */
function measure(pixels: Uint8Array) {
  const samples = [
    [12, 36],
    [36, 36],
    [60, 36],
    [84, 36],
    [12, 9],
    [60, 12],
    [84, 12],
    [94, 2],
  ].map(([x, y]) =>
    Array.from(pixels.subarray(4 * (x + y * WIDTH), 4 * (x + y * WIDTH) + 3)),
  );
  let line = 0;
  for (let y = 9; y <= 14; y++)
    for (let x = 29; x <= 43; x++) {
      const i = 4 * (x + y * WIDTH);
      if (pixels[i] > 240 && pixels[i + 1] > 240 && pixels[i + 2] > 240) line++;
    }
  return { samples, line };
}

/** Loads and renders one mixed r187 scene through the public asset loader and reads two animation poses. */
export async function probeMixedThreeScene(backend: "webgl" | "webgpu") {
  return [
    ...(await compare(backend, false)),
    ...(await compare(backend, true)),
  ];
}
async function compare(
  backend: "webgl" | "webgpu",
  textureBackground: boolean,
) {
  const {
    wire,
    ids,
    frames: expected,
  } = recorded(textureBackground ? "texture background" : "color background");
  const asset = await createThreeObjectLoader().load(
      new Response(wire),
      "mixed.json",
    ),
    cam = asset.nodes.get(ids.camera) as OrthographicCamera;
  const rig = asset.nodes.get(ids.skin)!,
    bone = asset.nodes.get(ids.bone)!;
  bone.transformAuthority = "animation";
  const nativeMixer = new AnimationMixer(asset.animationTarget(rig)),
    action = nativeMixer.play(asset.animations.get(ids.clip));
  registerStandardPipeline();
  registerGlSkinning();
  registerGpuSkinning();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(WIDTH, HEIGHT);
  const target = new RenderTarget({ width: WIDTH, height: HEIGHT });
  try {
    const frames = [];
    for (const [i, time] of TIMES.entries()) {
      action.seek(time);
      resolveWorldTransforms(asset.root);
      renderer.render(
        asset.root,
        [createFullscreenViewport(cam)],
        undefined,
        target,
      );
      const actual = measure(new Uint8Array(await renderer.readPixels(target))),
        reference = expected[i];
      frames.push({
        samples: actual.samples.map((rgb, k) => [rgb, reference.samples[k]]),
        line: [actual.line, reference.line],
        nodeCount: asset.nodes.size,
        environment: getEnvironmentLight(asset.root)?.intensity,
      });
    }
    return frames;
  } finally {
    target.dispose();
    renderer.dispose();
    asset.dispose();
  }
}
