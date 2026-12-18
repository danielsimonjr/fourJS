import { Engine } from "@babylonjs/core/Engines/engine.js";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine.js";
import { Scene as BScene } from "@babylonjs/core/scene.js";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Color4, Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial.js";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture.js";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture.js";
import { PointLight as BLight } from "@babylonjs/core/Lights/pointLight.js";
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
import { fixture } from "../../../tools/babylon-scene.mjs";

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
async function reference(gpu) {
  const engine = gpu
    ? new WebGPUEngine(canvas(), {
        antialias: false,
        enableAllFeatures: false,
        setMaximumLimits: false,
        doNotHandleContextLost: true,
      })
    : new Engine(canvas(), false, { preserveDrawingBuffer: true });
  try {
    if (gpu) await engine.initAsync();
    else if (engine.webGLVersion !== 2) throw new Error("WebGL 2 required");
    const scene = new BScene(engine);
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0, 0, 0, 1);
    scene.imageProcessingConfiguration.applyByPostProcess = true;
    const camera = new ArcRotateCamera(
      "orbit",
      Math.PI / 2,
      Math.PI / 2,
      4,
      new Vector3(...translation),
      scene,
    );
    camera.fov = Math.PI / 2;
    camera.minZ = 0.1;
    camera.maxZ = 50;
    const mesh = new Mesh(fixture.targets[0], scene);
    const data = new VertexData();
    Object.assign(data, {
      positions: fixture.positions.slice(),
      normals: normals.slice(),
      uvs: uvs.slice(),
      indices: [0, 1, 2],
    });
    data.applyToMesh(mesh);
    mesh.position.set(...translation);
    mesh.scaling.set(...scale);
    const mat = new PBRMaterial(fixture.materials[0], scene);
    mesh.material = mat;
    mat.backFaceCulling = false;
    mat.emissiveColor = Color3.White();
    const tex = RawTexture.CreateRGBATexture(
      labels,
      2,
      1,
      scene,
      false,
      false,
      1,
    );
    tex.gammaSpace = false;
    mat.emissiveTexture = tex;
    mat.metallic = 0;
    mat.roughness = 1;
    const light = new BLight("point", new Vector3(1, 2, -1), scene);
    light.falloffType = BLight.FALLOFF_GLTF;
    light.range = 5;
    light.intensity = 0;
    const target = new RenderTargetTexture("linear", size, scene, false);
    target.renderList = [mesh];
    target.activeCamera = camera;
    async function draw() {
      await scene.whenReadyAsync();
      scene.updateTransformMatrix(true);
      target.render();
      const pixels = await target.readPixels();
      return samples(pixels);
    }
    const emission = await draw();
    mat.emissiveColor = new Color3(...tint).toLinearSpace(true).scale(exposure);
    const exposed = await draw();
    mat.emissiveColor = Color3.Black();
    light.intensity = 6;
    const lit = await draw();
    mat.metallic = 1;
    const packedMap = RawTexture.CreateRGBATexture(
      orm,
      2,
      1,
      scene,
      false,
      false,
      1,
    );
    packedMap.gammaSpace = false;
    mat.metallicTexture = packedMap;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = false;

    const packed = await draw();
    light.intensity = 0;
    // Babylon packed AO also affects direct lighting. Isolate indirect light here.
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    scene.ambientColor = Color3.White();
    mat.ambientColor = Color3.White();
    const ao = await draw();
    mat.useAmbientOcclusionFromMetallicTextureRed = false;
    scene.ambientColor = Color3.Black();
    light.intensity = 6;
    mat.bumpTexture = RawTexture.CreateRGBATexture(
      bump,
      2,
      1,
      scene,
      false,
      false,
      1,
    );
    const normal = await draw();
    mat.invertNormalMapY = true;
    const inverted = await draw();
    return {
      exposed,
      packed,
      ao,
      normal,
      inverted,
      view: Array.from(camera.getViewMatrix().m),
      projection: Array.from(camera.getProjectionMatrix().m),
      emission,
      lit,
    };
  } finally {
    engine.dispose();
  }
}
async function native(gpu) {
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
}
window.babylonRender = async (gpu) => ({
  reference: await reference(gpu),
  native: await native(gpu),
});
