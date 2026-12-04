import { Text } from "fourJS/text/node";
import { SdfTextMaterial } from "fourJS/text/sdf";
import { RenderTarget, Texture } from "fourJS/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "fourJS/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "fourJS/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "fourJS/scene";
import { buildGlyphAtlas, createMsdfGlyphAtlas } from "fourJS/text";
import { buildMsdfFixtureField, MSDF_RANGE } from "./msdf-text-expected.mjs";

const size = 96;
const layout = buildGlyphAtlas();
const cell = layout.glyphs.get("I");

const atlas = createMsdfGlyphAtlas(
  layout,
  buildMsdfFixtureField(layout, cell),
  MSDF_RANGE,
);

// Encoded channels at the two corner sentinels, in cell texel coordinates:
// the notch texel one diagonal step out of the concave corner at (4, 3), and
// the joint texel one diagonal step inside it. The check decodes these
// CPU-side to prove the median combine keeps the corner a mean would round
// off.
const sentinelChannels = (x, y) => {
  const texel = ((cell.y + y) * layout.width + cell.x + x) * 4;
  return [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
};
const sentinels = {
  inner: sentinelChannels(5, 5),
  elbow: sentinelChannels(2, 2),
};

window.msdfTextProbe = async (gpu) => {
  if (gpu) registerWebgpuNodeMaterialPipeline();
  else registerNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: size, height: size });
  const texture = new Texture({
    ...atlas,
    filter: "linear",
    colorSpace: "linear",
  });
  const material = new SdfTextMaterial(texture, { channels: "rgb" });
  const label = new Text(atlas, material, { text: "I" });
  const scene = new Scene();
  scene.add(label);
  const camera = new OrthographicCamera({
    left: 0,
    right: size,
    bottom: 0,
    top: size,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const view = createFullscreenViewport(camera);
  const rows = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    for (const [scale, opacity, shift, clearAlpha] of [
      [1, 1, 0.25, 1],
      [3, 1, -0.25, 1],
      [8, 1, 0.375, 0],
      [8, 0.5, 0.125, 0.25],
    ]) {
      label.size = atlas.lineHeight * scale;
      label.position.set(
        size / 2 - 3 * scale + shift,
        size / 2 - (6 - atlas.descent) * scale,
        0,
      );
      material.setUniform("ink", [1, 0, 0, opacity]);
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...view, clearColor: [0, 0, 0, clearAlpha] }],
        undefined,
        target,
      );
      rows.push({
        scale,
        opacity,
        shift,
        clearAlpha,
        pixels: Array.from(new Uint8Array(await renderer.readPixels(target))),
      });
    }
    return {
      atlasData: Array.from(atlas.data),
      atlasWidth: atlas.width,
      atlasHeight: atlas.height,
      cellX: cell.x,
      cellY: cell.y,
      sentinels,
      rows,
    };
  } finally {
    label.dispose();
    material.dispose();
    texture.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.msdfText = "ready";
