import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  CubeCamera,
  bakeLightProbeGrid,
  createRadianceCube,
  Mesh,
  RenderTarget,
  Texture,
  setCubeBackground,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  LightProbeGrid,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";

/** Captures a directional color pattern and a moving foreground object, then samples the published cube on the GPU. */
export async function captureCube(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(16, 16);
  const size = 8,
    bytes = new Uint8Array(6 * size * size * 4);
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = ((face * size + y) * size + x) * 4;
        bytes.set(
          [
            ((face & 1) !== 0) !== x < 4 ? 255 : 0,
            ((face & 2) !== 0) !== y < 4 ? 255 : 0,
            face & 4 ? 255 : 0,
            255,
          ],
          i,
        );
      }
  const sky = new Texture({
    width: size,
    height: size,
    dimension: "cube",
    filter: "nearest",
    colorSpace: "linear",
    data: bytes,
  });
  const rig = new CubeCamera({ size });
  const source = new Scene();
  source.add(rig);
  rig.position.set(5, 2, 3);
  setCubeBackground(source, sky);
  const output = new Scene();
  setCubeBackground(output, rig.texture);
  const geometry = planeGeometry({ width: 1, height: 1 });
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const mesh = new Mesh(geometry, material);
  mesh.position.set(5, 2, 1);
  const target = new RenderTarget({ width: 8, height: 8 });
  const viewer = new PerspectiveCamera({ fieldOfView: Math.PI / 2, aspect: 1 });
  try {
    const captured = await rig.update(renderer, source);
    const differences = bytes.reduce(
      (n, v, i) => n + Number(captured.data![i] !== v),
      0,
    );
    source.add(mesh);
    await rig.update(renderer, source);
    const foreground = Array.from(
      captured.data!.slice(
        (5 * size * size + 4 * size + 4) * 4,
        (5 * size * size + 4 * size + 4) * 4 + 4,
      ),
    );
    renderer.render(
      output,
      [createFullscreenViewport(viewer)],
      undefined,
      target,
    );
    const outputBytes = new Uint8Array(await renderer.readPixels(target));
    const sampled = Array.from(
      outputBytes.slice((4 * size + 4) * 4, (4 * size + 4) * 4 + 4),
    );
    mesh.position.set(20, 2, 1);
    await rig.update(renderer, source);
    // Render the near red plane under a separate layer at the 1×1 cube level only.
    const solid = new Texture({
      width: 1,
      height: 1,
      dimension: "cube",
      colorSpace: "linear",
      data: Uint8Array.from({ length: 24 }, (_, i) => [0, 255, 0, 255][i % 4]),
    });
    let filtered: number[], masked: number[];
    try {
      setCubeBackground(source, solid);
      mesh.position.set(5, 2, 1);
      mesh.layers = 2;
      rig.layers = 1;
      rig.activeMipmapLevel = Math.log2(size);
      await rig.update(renderer, source);
      setCubeBackground(output, rig.texture, { blurriness: 1 });
      const center = async () => {
        renderer.render(
          output,
          [createFullscreenViewport(viewer)],
          undefined,
          target,
        );
        const pixels = new Uint8Array(await renderer.readPixels(target));
        return Array.from(
          pixels.slice((4 * size + 4) * 4, (4 * size + 4) * 4 + 4),
        );
      };
      masked = await center();
      rig.layers = 2;
      await rig.update(renderer, source);
      filtered = await center();
    } finally {
      solid.dispose();
      mesh.layers = 1;
      mesh.position.set(20, 2, 1);
    }
    const hdr = createRadianceCube({
      width: 1,
      height: 1,
      data: Float32Array.from({ length: 24 }, (_, i) => [2, 1, 0.5, 1][i % 4]),
    });
    const grid = new LightProbeGrid(8, 2, 2, 2, 1, 1);
    grid.position.set(7, 2, 3);
    source.add(grid);
    let ambient: number[], near: number[], far: number[];
    try {
      setCubeBackground(source, hdr);
      await bakeLightProbeGrid(renderer, source, grid);
      ambient = Array.from(grid.coefficients.slice(0, 3));
      mesh.position.set(5, 2, 2);
      await bakeLightProbeGrid(renderer, source, grid);
      near = Array.from(grid.coefficients.slice(0, 9));
      far = Array.from(grid.coefficients.slice(27, 30));
    } finally {
      hdr.dispose();
    }
    return {
      ambient,
      near,
      far,
      filtered,
      masked,
      differences,
      foreground,
      sampled,
      restored: bytes.every((v, i) => captured.data![i] === v),
    };
  } finally {
    rig.dispose();
    sky.dispose();
    geometry.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    fourCubeCameraProbe?: typeof captureCube;
  }
}
window.fourCubeCameraProbe = captureCube;
document.body.dataset["cubeCapture"] = "ready";
