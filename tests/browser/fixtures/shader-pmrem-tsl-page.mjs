import { planeGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  PmremGenerator,
  RenderTarget,
  Renderable,
  decodeFloat16,
  pmremCaptureSize,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  CAPTURE_SIZE,
  FACE_COLORS,
  MAX_LOD,
  SAMPLE_TEXELS,
  sampledDirection,
} from "./shader-pmrem-tsl-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-pmrem-tsl-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const WALL = 2,
  EDGE = 10;

/**
 * The box interior that fourJS captures, and that the recorded r187 texels
 * captured: six planes two units from the origin, each carrying its GL face
 * colour, so the camera sits inside a closed box and no clear colour can leak
 * into any direction. A 90-degree camera two units from a ten-unit plane fills the frame exactly, which is what makes the
 * capture independent of the clear colour.
 */
function nativeBox() {
  const scene = new Scene(),
    geometry = planeGeometry({ width: EDGE, height: EDGE });
  const placements = [
    { axis: [0, 1, 0], angle: Math.PI / 2, position: [WALL, 0, 0] },
    { axis: [0, 1, 0], angle: -Math.PI / 2, position: [-WALL, 0, 0] },
    { axis: [1, 0, 0], angle: -Math.PI / 2, position: [0, WALL, 0] },
    { axis: [1, 0, 0], angle: Math.PI / 2, position: [0, -WALL, 0] },
    { axis: [0, 1, 0], angle: Math.PI, position: [0, 0, WALL] },
    { axis: [0, 1, 0], angle: 0, position: [0, 0, -WALL] },
  ];
  for (const [i, placement] of placements.entries()) {
    const b = new NodeMaterialBuilder();
    b.output.color = b.vec4(...FACE_COLORS[i]);
    const material = b.build();
    material.side = "double";
    const plane = new Renderable(geometry, material);
    plane.transform.position.set(...placement.position);
    plane.transform.rotation.setFromAxisAngle(
      new Vector3(...placement.axis),
      placement.angle,
    );
    scene.add(plane);
  }
  return scene;
}

/**
 * Draws one cube lookup with fourJS: a fullscreen quad whose colour is the
 * PMREM sampled along `direction` at `lod`, read back through fourJS's own
 * `readPixels`. The row therefore exercises fourJS's cube sampler as well as
 * the bytes the filter published.
 */
async function drawNativeSample(renderer, texture, direction, lod) {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(
    b
      .sampler("pmrem", b.uniform("direction", "vec3"), "cube")
      .level(b.uniform("lod", "float")),
  );
  const material = b.build();
  material.setTexture("pmrem", texture);
  material.setUniform("direction", direction);
  material.setUniform("lod", lod);
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 5,
  });
  camera.position.z = 2;
  const quad = new Renderable(planeGeometry({ width: 2, height: 2 }), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  try {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera, "pmrem-sample")],
      undefined,
      target,
    );
    return Array.from(new Float32Array(await renderer.readPixels(target)));
  } finally {
    target.dispose();
    material.dispose();
  }
}

/** The nearest texel level `lod` publishes at `(column, row)`, straight from fourJS's bytes. */
function publishedTexel(texture, lod, column, row) {
  const size = Math.max(1, texture.width >> lod);
  const level = lod === 0 ? texture.data : texture.radianceMips?.[lod - 1];
  if (!level) throw new Error("Missing PMREM level " + String(lod));
  const words = new Uint16Array(
    level.buffer,
    level.byteOffset,
    level.byteLength / 2,
  );
  const index =
    (Math.min(row, size - 1) * size + Math.min(column, size - 1)) * 4;
  return [0, 1, 2, 3].map((channel) => decodeFloat16(words[index + channel]));
}

window.pmremTslProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const generator = new PmremGenerator(native);
  try {
    const result = await generator.fromScene(nativeBox(), 0);
    const rows = [];
    for (const [texelIndex, texel] of SAMPLE_TEXELS.entries())
      for (let lod = 0; lod <= MAX_LOD; lod++) {
        const sample = sampledDirection(lod, texel);
        rows.push({
          texel: texelIndex,
          lod,
          direction: Array.from(sample.direction, (component) =>
            Number(component.toFixed(6)),
          ),
          column: sample.column,
          row: sample.row,
          published: publishedTexel(
            result.texture,
            lod,
            sample.column,
            sample.row,
          ),
          actual: await drawNativeSample(
            native,
            result.texture,
            sample.direction,
            lod,
          ),
          reference: r187("samples"),
        });
      }

    // The two fromScene arguments the sharp capture never exercises: a sigma
    // above zero must blur, and a far plane below the box walls (two units
    // away) must clip them to the background.
    const blurredNative = await generator.fromScene(nativeBox(), 0.35);
    const clippedNative = await generator.fromScene(nativeBox(), 0, 0.1, 1.5);
    const firstTexel = SAMPLE_TEXELS[0];
    const extraRow = async (lod, nativeTexture) => {
      const sample = sampledDirection(lod, firstTexel);
      return {
        column: sample.column,
        row: sample.row,
        native: await drawNativeSample(
          native,
          nativeTexture,
          sample.direction,
          lod,
        ),
        reference: r187("extra"),
      };
    };
    const extra = {
      blurred: {
        mip0: await extraRow(0, blurredNative.texture),
        last: await extraRow(MAX_LOD, blurredNative.texture),
      },
      clipped: {
        mip0: await extraRow(0, clippedNative.texture),
        last: await extraRow(MAX_LOD, clippedNative.texture),
      },
    };

    return {
      gpu,
      size: result.texture.width,
      maxLod: result.maxLod,
      levels: (result.texture.radianceMips?.length ?? 0) + 1,
      /** What a 64-texel request resolves to — r187's `MIN_SIZE` floor. */
      clampedSize: pmremCaptureSize(64),
      captureSize: CAPTURE_SIZE,
      rows,
      extra,
    };
  } finally {
    generator.dispose();
    native.dispose();
  }
};
document.body.dataset.pmremTsl = "ready";
