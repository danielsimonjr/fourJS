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
import {
  createOpenTypeMsdfAtlas,
  openTypeGlyphOutline,
} from "fourJS/text/opentype";
import {
  decodeFontBytes,
  GLYPH_CHARACTER,
  MSDF_RANGE,
  PIXELS_PER_EM,
} from "./opentype-sdf-expected.mjs";

const size = 96;
const bytes = decodeFontBytes();
const atlas = createOpenTypeMsdfAtlas(bytes, {
  characters: GLYPH_CHARACTER,
  pixelsPerEm: PIXELS_PER_EM,
  distanceRange: MSDF_RANGE,
});
const cell = atlas.glyphs.get(GLYPH_CHARACTER);
// The outline the oracle measures against, straight from the same bounded
// decoder the generator uses: font units, plus the em density the atlas
// rasterized at.
const outline = openTypeGlyphOutline(bytes, GLYPH_CHARACTER);

window.opentypeSdfProbe = async (gpu) => {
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
  const label = new Text(atlas, material, { text: GLYPH_CHARACTER });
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
      [2, 1, -0.25, 1],
      [2, 1, 0.375, 0],
      [2, 0.5, 0.125, 0.25],
    ]) {
      label.size = atlas.lineHeight * scale;
      // The node's origin is the baseline's left edge, so cell-local (0,
      // descent) sits there; the cell's centre lands on the frame centre plus
      // the row's shift (§7a Y-up).
      label.position.set(
        size / 2 + shift - (atlas.cellWidth / 2) * scale,
        size / 2 - (atlas.cellHeight / 2 - atlas.descent) * scale,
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
    const cellData = new Uint8Array(cell.width * cell.height * 4);
    for (let y = 0; y < cell.height; y++) {
      for (let x = 0; x < cell.width; x++) {
        const src = ((cell.y + y) * atlas.width + (cell.x + x)) * 4;
        const dst = (y * cell.width + x) * 4;
        cellData.set(atlas.data.subarray(src, src + 4), dst);
      }
    }
    return {
      cellData: Array.from(cellData),
      atlasWidth: cell.width,
      atlasHeight: cell.height,
      distanceRange: atlas.distanceRange,
      cell: { x: 0, y: 0, width: cell.width, height: cell.height },
      metrics: {
        ascent: atlas.ascent,
        descent: atlas.descent,
        cellWidth: atlas.cellWidth,
        cellHeight: atlas.cellHeight,
        lineHeight: atlas.lineHeight,
      },
      unitsPerEm: outline.unitsPerEm,
      commands: outline.commands,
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
document.body.dataset.opentypeSdf = "ready";
