import { wideLineGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderLineDashMask,
  shaderLineDashDistance,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/dashed-screen-lines-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu, inspectProperties = false) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${inspectProperties ? "properties" : "mask"}`,
  );
  const width = 64,
    height = 48;
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: width, height: height });
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 2,
    aspect: width / height,
    near: 1,
    far: 12,
  });
  camera.updateProjectionMatrix();
  const builder = new NodeMaterialBuilder();
  const length = builder.uniform("length", "float"),
    gap = builder.uniform("gap", "float");
  const phase = shaderLineDashDistance(builder, {
    scale: builder.uniform("scale", "float"),
    offset: builder.uniform("offset", "float"),
  });
  builder.output.color = inspectProperties
    ? builder.vec4(length, gap, phase.multiply(0.073).add(0.09), 1)
    : builder.vec4(1, 1, 1, 1);
  builder.output.coverage = shaderLineDashMask(builder, {
    length,
    gap,
    distance: phase,
  });
  const material = builder.build();
  const frames = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    renderer.resize(width, height);
    for (const segments of [false, true]) {
      // The first endpoint is nearer than the near plane. Independent segments
      // have a visible gap whose length must not advance the dash phase.
      const coordinates = segments
        ? [
            -1.1, 0.36, -0.8, 0.73, 0.36, -2.6, -2.1, -0.31, -3, 2.45, -0.31,
            -3.7,
          ]
        : [-1.1, 0.36, -0.8, 0.3, 0.36, -2.2, 2.4, 0.36, -4];
      const points = Array.from({ length: coordinates.length / 3 }, (_, i) => ({
        x: coordinates[3 * i],
        y: coordinates[3 * i + 1],
        z: coordinates[3 * i + 2],
      }));
      const geometry = wideLineGeometry(points, {
        clipFromLocal: camera.projectionMatrix,
        viewportWidth: width,
        viewportHeight: height,
        width: 4,
        segments,
        pathUvs: true,
      });
      const scene = new Scene();
      scene.add(new Mesh(geometry, material));
      try {
        for (const values of [
          [0.55, 0.31, 1, 0.09],
          [0.33, 0.57, 1.7, 0.17],
          [0.75, 0.26, 0.8, -0.45],
        ]) {
          for (const [i, name] of [
            "length",
            "gap",
            "scale",
            "offset",
          ].entries()) {
            material.setUniform(name, values[i]);
          }
          resolveWorldTransforms(scene);
          renderer.render(
            scene,
            [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          const native = new Uint8Array(await renderer.readPixels(target)),
            reference = r187("pixels");
          let mismatches = 0,
            ink = 0,
            maxPhaseError = 0;
          const lengths = new Set(),
            gaps = new Set(),
            phases = new Set();
          for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
              const a = 4 * (y * width + x),
                r = 4 * ((gpu ? height - 1 - y : y) * width + x);
              const visible = reference[r] !== 0;
              if (visible) ink++;
              if (inspectProperties) {
                if (
                  native[a] !== reference[r] ||
                  native[a + 1] !== reference[r + 1] ||
                  native[a + 3] !== reference[r + 3]
                )
                  mismatches++;
                maxPhaseError = Math.max(
                  maxPhaseError,
                  Math.abs(native[a + 2] - reference[r + 2]),
                );
                if (visible) {
                  lengths.add(reference[r]);
                  gaps.add(reference[r + 1]);
                  phases.add(reference[r + 2]);
                }
              } else if (native[a] > 128 !== visible) mismatches++;
            }
          frames.push({
            mismatches,
            ink,
            maxPhaseError,
            length: [...lengths],
            gap: [...gaps],
            phases: phases.size,
          });
        }
      } finally {
        geometry.dispose();
      }
    }
    return frames;
  } finally {
    target.dispose();
    material.dispose();
    renderer.dispose();
  }
}
window.dashLineProbe = probe;
document.body.dataset.dashLine = "ready";
