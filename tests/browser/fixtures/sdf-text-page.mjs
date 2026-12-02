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
import { buildGlyphAtlas, createSdfGlyphAtlas } from "fourJS/text";

const size = 96;
const layout = buildGlyphAtlas();
const glyph = layout.glyphs.get("I");
// Euclidean signed distance to a rectangular ink stem, in local glyph texels.
const field = new Float32Array(layout.width * layout.height).fill(-4);
for (let y = 0; y < glyph.height; y++) {
  for (let x = 0; x < glyph.width; x++) {
    const dx = Math.abs(x + 0.5 - 3) - 1.25;
    const dy = Math.abs(y + 0.5 - 6) - 3.5;
    field[(glyph.y + y) * layout.width + glyph.x + x] = -(
      Math.hypot(Math.max(0, dx), Math.max(0, dy)) +
      Math.min(0, Math.max(dx, dy))
    );
  }
}
const atlas = createSdfGlyphAtlas(layout, field, 2);

window.sdfTextProbe = async (gpu) => {
  if (gpu) registerWebgpuNodeMaterialPipeline();
  else registerNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: size, height: size });
  const texture = new Texture({
    ...atlas,
    filter: "linear",
    colorSpace: "linear",
  });
  const material = new SdfTextMaterial(texture);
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
      const pixels = new Uint8Array(await renderer.readPixels(target));
      rows.push({
        scale,
        opacity,
        shift,
        clearAlpha,
        pixels: Array.from(
          pixels.subarray(
            ((size * size) / 2) * 4,
            ((size * size) / 2 + size) * 4,
          ),
        ),
      });
    }
    return rows;
  } finally {
    label.dispose();
    material.dispose();
    texture.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.sdfText = "ready";
