import { BufferGeometry } from "@fourjs/geometry";
import { srgbToLinear } from "@fourjs/math";
import { StandardMaterial } from "@fourjs/materials";
import { RenderTarget, Renderable, Texture } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  PointLight,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { fixture } from "../../../tools/reference/babylon/scene.mjs";

const size = 64;
// Fold exposure into a linear emission tint. No display transform in either draw.
const tint = [0.04, 0.5, 0.9];
const exposure = 1.25;
const canvas = () =>
  Object.assign(document.createElement("canvas"), {
    width: size,
    height: size,
  });
const { translation, scale } = fixture.parent;
const normals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
const uvs = [0, 0, 1, 0, 0.333333, 1];
const labels = new Uint8Array([32, 96, 180, 255, 192, 128, 16, 255]);
const orm = new Uint8Array([64, 210, 48, 32, 192, 180, 120, 64]);
const bump = new Uint8Array([128, 210, 225, 255, 128, 45, 225, 255]);
const samples = (pixels) =>
  [
    [28, 31],
    [43, 31],
    [16, 31],
    [34, 27],
  ].map(([x, y]) => {
    const p = (y * size + x) * 4;
    return Array.from(pixels.slice(p, p + 4));
  });
window.renderReadings = async (gpu) => {
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: size, height: size });
  const texture = new Texture({
    width: 2,
    height: 1,
    data: labels,
    role: "data",
    filter: "nearest",
  });
  const packedMap = new Texture({
    width: 2,
    height: 1,
    data: orm,
    role: "data",
    filter: "nearest",
  });
  const normalMap = new Texture({
    width: 2,
    height: 1,
    data: bump,
    role: "data",
    filter: "nearest",
  });
  const geometry = new BufferGeometry({
    positions: new Float32Array(fixture.positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array([0, 1, 2]),
  });
  const mat = new StandardMaterial({
    emissive: [1, 1, 1],
    emissiveMap: texture,
    baseColor: [1, 1, 1, 1],
    metalness: 0,
    roughness: 1,
  });
  try {
    await renderer.initialize({ canvas: canvas() });
    renderer.resize(size, size);
    const scene = new Scene();
    const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
      near: 0.1,
      far: 50,
    });
    camera.position.set(1, 2, 1);
    camera.updateProjectionMatrix(gpu ? "zero-to-one" : "negative-one-to-one");
    resolveWorldTransforms(camera);
    const mesh = new Renderable(geometry, mat);
    mesh.position.set(...translation);
    mesh.scale.set(...scale);
    const light = new PointLight({ intensity: 0, range: 5, decay: 2 });
    light.position.set(1, 2, -1);
    scene.add(mesh, light);
    resolveWorldTransforms(scene);
    const view = {
      ...createFullscreenViewport(camera),
      clearColor: [0, 0, 0, 1],
    };
    async function draw() {
      renderer.render(scene, [view], undefined, target);
      return samples(new Uint8Array(await renderer.readPixels(target)));
    }
    const emission = await draw();
    for (let i = 0; i < 3; i++)
      mat.emissive[i] = srgbToLinear(tint[i]) * exposure;
    const exposed = await draw();
    mat.emissive.fill(0);
    // fourJS normalizes the Lambert factor differently for this path.
    light.intensity = 6 / Math.PI;
    const lit = await draw();
    mat.metalness = 1;
    mat.metalRoughnessMap = packedMap;
    mat.occlusionMap = packedMap;
    const packed = await draw();
    light.intensity = 0;
    // Babylon scales the white ambient diffuse by 1 − dielectric F0.
    scene.ambientLight.fill(0.96);
    const ao = await draw();
    scene.ambientLight.fill(0);
    // fourJS normalizes the Lambert factor differently for this path.
    light.intensity = 6 / Math.PI;
    mat.normalMap = normalMap;
    const normal = await draw();
    mat.normalMapFlipY = true;
    const inverted = await draw();
    return {
      exposed,
      packed,
      ao,
      normal,
      inverted,
      view: Array.from(camera.viewMatrix.elements),
      projection: Array.from(camera.projectionMatrix.elements),
      emission,
      lit,
    };
  } finally {
    texture.dispose();
    packedMap.dispose();
    normalMap.dispose();
    geometry.dispose();
    mat.dispose();
    target.dispose();
    renderer.dispose();
  }
};
