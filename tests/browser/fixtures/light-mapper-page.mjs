import { compareVoxelScreen } from "./voxel-screen-reference.mjs";
import {
  voxelFixture,
  compareVoxelCones,
} from "./voxel-irradiance-reference.mjs";
import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  Scene,
  DirectionalLight,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { LightMapper, Mesh, RenderTarget, decodeFloat16 } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/light-mapper-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function check(gpu, voxel = false) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} ${voxel}`);
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const size = 32;
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.uvs1 = geometry.uvs.map((v, i) =>
    i % 2 === 0 ? (7 + v * 16) / size : (4 + v * 18) / size,
  );
  const mat = new StandardMaterial();
  mat.lightMapChannel = 1;
  const mesh = new Mesh(geometry, mat);
  const scene = new Scene().add(mesh);
  mesh.position.set(0.1, -0.1, 0);
  const radiance = (pos, normal, i, out) =>
    out.set(
      1.5 + pos.x * 0.4,
      0.4 + pos.y * 0.2 + normal.z * 0.3,
      0.2 + i * 0.12,
    );
  const light = new DirectionalLight({ intensity: 0.12 });
  const field = voxel ? voxelFixture(gpu) : null;
  const mapper = new LightMapper(size, field?.native ?? radiance, {
    lights: [light],
  });
  mapper.addObjects([mesh]);
  const perspective = voxel === "screen-perspective";
  const c = perspective
    ? new PerspectiveCamera({
        fieldOfView: (40 * Math.PI) / 180,
        aspect: 1,
        autoAspect: false,
        near: 0.1,
        far: 10,
      })
    : new OrthographicCamera({
        left: -1.1,
        right: 1.1,
        bottom: -1.1,
        top: 1.1,
        near: 0.1,
        far: 10,
      });
  c.position.set(0, 0, 3);
  const target = new RenderTarget({ width: size, height: size });
  const frames = [];
  try {
    if (voxel === "screen" || perspective)
      return await compareVoxelScreen(renderer, field, scene, c, gpu, voxel);
    for (const count of [1, 5, 2]) {
      if (count === 2) {
        mapper.reset();
        mesh.scale.set(0.8, 0.9, 1.3);
      }
      mapper.update(count);
      const reference = r187("atlas");
      const actual = new Uint16Array(mapper.texture.data.buffer);
      let error = 0,
        max = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          for (let k = 0; k < 3; k++) {
            const j = (y * size + x) * 4 + k;
            const value = decodeFloat16(actual[j]);
            max = Math.max(max, value);
            const atlasExpected = decodeFloat16(
              reference[((gpu ? y : size - 1 - y) * size + x) * 4 + k],
            );
            error = Math.max(error, Math.abs(value - atlasExpected));
          }
      mat.lightMap = mapper.texture;
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const pixels = new Uint8Array(await renderer.readPixels(target));
      const expected = r187("receiver");
      let shaded = 0;
      for (let y = 6; y < 26; y++)
        for (let x = 6; x < 26; x++)
          for (let k = 0; k < 3; k++) {
            const j = (y * size + x) * 4 + k;
            shaded = Math.max(
              shaded,
              Math.abs(
                pixels[j] -
                  expected[((gpu ? size - 1 - y : y) * size + x) * 4 + k],
              ),
            );
          }
      frames.push({
        error,
        max,
        shaded,
        samples: mapper.samples,
        refSamples: r187("samples"),
      });
    }
    if (voxel) {
      const comparison = await compareVoxelCones(gpu);
      if (
        comparison.error > 2 ||
        comparison.outputs[0] === comparison.outputs[1] ||
        comparison.outputs[8] !== 0
      )
        throw new Error(
          "Voxel directional/AO differential: " + JSON.stringify(comparison),
        );
    }
    return frames;
  } finally {
    mapper.dispose();
    renderer.dispose();
    target.dispose();
    mat.dispose();
    geometry.dispose();
  }
}
window.lightMapperProbe = check;
document.body.dataset.lightMapper = "ready";
