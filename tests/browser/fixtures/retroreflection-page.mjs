import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  createPrefilteredEnvironment,
  setEnvironmentLight,
} from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/retroreflection-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare an oblique reflecting surface under a near-camera or mirror-direction light. */
window.retroreflectionProbe = async (gpu, dielectric = false) => {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} ${dielectric}`);
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 32, height: 32 });
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
  const normals = new Float32Array([
      0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8,
    ]),
    indices = new Uint16Array([0, 1, 2, 1, 3, 2]);
  const geometry = new BufferGeometry({ positions, normals, indices });
  const material = new StandardMaterial({
    side: "double",
    roughness: 0.5,
    metalness: 1,
  });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 20,
    });
  camera.position.set(0, 0, 5);
  const light = new DirectionalLight({ intensity: 0.12 });
  scene.ambientLight.fill(0);
  scene.add(camera, light, new Mesh(geometry, material));
  const faces = [0, 0, 0, 0, 196, 0].map((gray) =>
    Uint8Array.from({ length: 32 * 32 * 4 }, (_, i) =>
      i % 4 === 3 ? 255 : gray,
    ),
  );
  const sky = createPrefilteredEnvironment(
    {
      width: 32,
      height: 32,
      data: Float32Array.from(
        faces.flatMap((face) => Array.from(face)),
        (x) => x / 255,
      ),
    },
    { faceSize: 32, samples: 64 },
  );
  const rows = [];
  try {
    if (dielectric) {
      material.roughness = 0.85;
      material.ior = 3;
      material.specularColor[0] = 1;
      material.specularColor[1] = 0.35;
      material.specularColor[2] = 0;
      light.intensity = 0.8;
    }
    for (const angle of dielectric ? [0, 0.85] : [0, 2 * Math.asin(0.6), -1]) {
      if (angle === -1) {
        light.intensity = 0;
        material.roughness = 0.18;
        setEnvironmentLight(scene, sky, 1);
      }
      light.transform.rotation.set(
        0,
        Math.sin(angle / 2),
        0,
        Math.cos(angle / 2),
      );
      for (const weight of [0, 0.5, 1, 0]) {
        if (dielectric) material.metalness = weight * 0.6;
        else material.retroreflectivity = weight;
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const native = new Uint8Array(await renderer.readPixels(target)),
          expected = new Uint8Array(32 * 32 * 4);
        expected.set(r187("expected"));
        const center = (16 * 32 + 16) * 4;
        for (let channel = 0; channel < (dielectric ? 3 : 1); channel++)
          rows.push([native[center + channel], expected[center + channel]]);
      }
    }
    return rows;
  } finally {
    sky.dispose();
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
};
document.body.dataset.retroreflection = "ready";
