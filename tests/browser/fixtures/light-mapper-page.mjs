import { compareVoxelScreen } from "./voxel-screen-reference.mjs";
import * as T from "three/webgpu";
import {
  voxelFixture,
  compareVoxelCones,
} from "./voxel-irradiance-reference.mjs";
import { vec3 } from "three/tsl";
import { LightMapper as Reference } from "three/addons/lighting/LightMapper.js";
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

async function check(gpu, voxel = false) {
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const size = 32;
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.uvs1 = geometry.uvs.map((v, i) =>
    i % 2 === 0 ? (7 + v * 16) / size : (4 + v * 18) / size,
  );
  const rg = new T.BufferGeometry();
  for (const [name, values, width] of [
    ["position", geometry.positions, 3],
    ["normal", geometry.normals, 3],
    ["uv", geometry.uvs, 2],
    ["uv1", geometry.uvs1, 2],
  ]) {
    rg.setAttribute(name, new T.Float32BufferAttribute(values, width));
  }
  if (geometry.indices) rg.setIndex(new T.BufferAttribute(geometry.indices, 1));
  const mat = new StandardMaterial(),
    rm = new T.MeshStandardNodeMaterial();
  mat.lightMapChannel = 1;
  const mesh = new Mesh(geometry, mat),
    rmesh = new T.Mesh(rg, rm);
  const scene = new Scene().add(mesh),
    rs = new T.Scene().add(rmesh);
  mesh.position.set(0.1, -0.1, 0);
  rmesh.position.set(0.1, -0.1, 0);
  const radiance = (pos, normal, i, out) =>
    out.set(
      1.5 + pos.x * 0.4,
      0.4 + pos.y * 0.2 + normal.z * 0.3,
      0.2 + i * 0.12,
    );
  const light = new DirectionalLight({ intensity: 0.12 });
  const sun = new T.DirectionalLight(0xffffff, 0.12 * Math.PI);
  sun.position.set(0, 0, 1);
  sun.updateMatrixWorld();
  const field = voxel ? voxelFixture(gpu) : null;
  const mapper = new LightMapper(size, field?.native ?? radiance, {
    lights: [light],
  });
  const oracle = new Reference(
    ref,
    size,
    field?.reference ??
      ((p, n, i) =>
        vec3(
          p.x.mul(0.4).add(1.5),
          p.y.mul(0.2).add(n.z.mul(0.3)).add(0.4),
          i.mul(0.12).add(0.2),
        )),
    { lights: [sun] },
  );
  mapper.addObjects([mesh]);
  oracle.addObjects([rmesh]);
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
        }),
    rc = perspective
      ? new T.PerspectiveCamera(40, 1, 0.1, 10)
      : new T.OrthographicCamera(-1.1, 1.1, 1.1, -1.1, 0.1, 10);
  c.position.set(0, 0, 3);
  rc.position.set(0, 0, 3);
  const target = new RenderTarget({ width: size, height: size }),
    rt = new T.RenderTarget(size, size);
  rt.texture.colorSpace = T.NoColorSpace;
  const frames = [];
  try {
    if (voxel === "screen" || perspective)
      return await compareVoxelScreen(
        renderer,
        ref,
        field,
        scene,
        rs,
        c,
        rc,
        gpu,
      );
    for (const count of [1, 5, 2]) {
      if (count === 2) {
        mapper.reset();
        oracle.reset();
        mesh.scale.set(0.8, 0.9, 1.3);
        rmesh.scale.set(0.8, 0.9, 1.3);
      }
      mapper.update(count);
      oracle.update(count);
      const reference = await ref.readRenderTargetPixelsAsync(
        oracle._renderTarget,
        0,
        0,
        size,
        size,
      );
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
      rm.lightMap = oracle.texture;
      rm.needsUpdate = true;
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      ref.setRenderTarget(rt);
      ref.setClearColor(0, 1);
      ref.render(rs, rc);
      const pixels = new Uint8Array(await renderer.readPixels(target));
      const expected = await ref.readRenderTargetPixelsAsync(
        rt,
        0,
        0,
        size,
        size,
      );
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
        refSamples: oracle.samples,
      });
    }
    if (voxel) {
      const comparison = await compareVoxelCones(ref);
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
    field?.dispose();
    mapper.dispose();
    oracle.dispose();
    renderer.dispose();
    ref.dispose();
    target.dispose();
    rt.dispose();
    mat.dispose();
    rm.dispose();
    geometry.dispose();
    rg.dispose();
  }
}
window.lightMapperProbe = check;
document.body.dataset.lightMapper = "ready";
