import { wideLineGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderLineDashMask } from "@fourjs/materials";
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
import * as Three from "three/webgpu";
import { uniform } from "three/tsl";
import { Line2 } from "three/addons/lines/webgpu/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineSegments2 } from "three/addons/lines/webgpu/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";

async function probe(gpu) {
  const width = 64,
    height = 48;
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    referenceRenderer = new Three.WebGPURenderer({
      canvas: document.createElement("canvas"),
      forceWebGL: !gpu,
    });
  const target = new RenderTarget({ width: width, height: height }),
    referenceTarget = new Three.RenderTarget(width, height);
  const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: width / height,
      near: 1,
      far: 12,
    }),
    referenceCamera = new Three.PerspectiveCamera(90, width / height, 1, 12);
  camera.updateProjectionMatrix();
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(1, 1, 1, 1);
  builder.output.coverage = shaderLineDashMask(builder, {
    length: builder.uniform("length", "float"),
    gap: builder.uniform("gap", "float"),
    scale: builder.uniform("scale", "float"),
    offset: builder.uniform("offset", "float"),
  });
  const material = builder.build(),
    referenceUniforms = [uniform(0.55), uniform(0.31), uniform(1), uniform(0)];
  const referenceMaterial = new Three.Line2NodeMaterial({
    linewidth: 4,
    dashed: true,
    color: 0xffffff,
  });
  [
    referenceMaterial.dashSizeNode,
    referenceMaterial.gapSizeNode,
    referenceMaterial.dashScaleNode,
    referenceMaterial.offsetNode,
  ] = referenceUniforms;
  const frames = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    renderer.resize(width, height);
    await referenceRenderer.init();
    referenceRenderer.setSize(width, height);
    referenceRenderer.setClearColor(0x000000);
    referenceRenderer.setRenderTarget(referenceTarget);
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
      const referenceGeometry = segments
        ? new LineSegmentsGeometry()
        : new LineGeometry();
      referenceGeometry.setPositions(coordinates);
      const line = segments
        ? new LineSegments2(referenceGeometry, referenceMaterial)
        : new Line2(referenceGeometry, referenceMaterial);
      line.computeLineDistances();
      const scene = new Scene(),
        referenceScene = new Three.Scene();
      scene.add(new Mesh(geometry, material));
      referenceScene.add(line);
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
            referenceUniforms[i].value = values[i];
          }
          resolveWorldTransforms(scene);
          renderer.render(
            scene,
            [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          referenceRenderer.render(referenceScene, referenceCamera);
          const native = new Uint8Array(await renderer.readPixels(target)),
            reference = await referenceRenderer.readRenderTargetPixelsAsync(
              referenceTarget,
              0,
              0,
              width,
              height,
            );
          let mismatches = 0,
            ink = 0;
          for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
              const actual = native[4 * (y * width + x)] > 128;
              const expected =
                reference[4 * ((gpu ? height - 1 - y : y) * width + x)] > 128;
              if (actual !== expected) mismatches++;
              if (expected) ink++;
            }
          frames.push({ mismatches, ink });
        }
      } finally {
        geometry.dispose();
        referenceGeometry.dispose();
      }
    }
    return frames;
  } finally {
    target.dispose();
    referenceTarget.dispose();
    material.dispose();
    referenceMaterial.dispose();
    renderer.dispose();
    await referenceRenderer.dispose();
  }
}
window.dashLineProbe = probe;
document.body.dataset.dashLine = "ready";
