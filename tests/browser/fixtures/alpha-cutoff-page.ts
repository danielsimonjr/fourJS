import { Matrix3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import {
  LitMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as registerGlPicking,
  registerStandardPipeline,
  registerShadowPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as registerGpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Draws a textured mask in front of a blue plane drawn later to verify colour and depth. */
export async function probeAlphaCutoff(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  registerShadowPipeline();
  registerGlPicking();
  registerGpuPicking();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(16, 16);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.uvs1 = geometry.uvs!.map((v, i) => (i % 2 ? v : 1 - v));
  const texture = new Texture({
    width: 2,
    height: 1,
    data: new Uint8Array([255, 255, 255, 64, 255, 255, 255, 255]),
    role: "data",
    filter: "nearest",
  });
  const emission = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(64, 0, 0, 255, 192, 0, 0, 255),
    filter: "nearest",
  });
  const frontMaterial = new StandardMaterial({
    shadowSide: "double",
    baseColor: [1, 0, 0, 0.5],
    emissive: [1, 0, 0],
    alphaCutoff: 0.5,
    map: texture,
  });
  const backMaterial = new UnlitMaterial({ color: [0, 0, 1, 1] });
  const front = new Mesh(geometry, frontMaterial);
  const back = new Mesh(geometry, backMaterial);
  back.transform.position.z = -0.5;
  back.renderOrder = 1;
  const scene = new Scene();
  scene.add(front, back);
  resolveWorldTransforms(scene);
  const target = new RenderTarget({ width: 16, height: 16 });
  const samples = async (vertical = false) => {
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    const at = (x: number, y = 8) =>
      Array.from(pixels.slice((y * 16 + x) * 4, (y * 16 + x) * 4 + 4));
    return vertical ? [at(7, 3), at(7, 12)] : [at(3), at(12)];
  };
  const receiverMaterial = new LitMaterial({ color: [1, 1, 1, 1] });
  const override = new UnlitMaterial({ color: [0, 1, 0, 1] });
  const picking = renderer.createPickingService();
  try {
    const masked = await samples();
    frontMaterial.setTextureTransform("map", {
      matrix: new Matrix3().set(1, 1, -0.5, 0, 1, 0, 0, 0, 1),
    });
    const sheared = await samples(true);
    frontMaterial.setTextureTransform("map", null);
    scene.overrideMaterial = override;
    const overridden = await samples();
    picking.update(scene, view);
    const overridePick = await picking.pick({
      viewport: view,
      ndcX: -0.5,
      ndcY: 0,
    });
    frontMaterial.allowOverride = false;
    const protectedFront = await samples();
    scene.overrideMaterial = null;
    const restored = await samples();
    frontMaterial.allowOverride = true;
    picking.update(scene, view);
    const left = await picking.pick({ viewport: view, ndcX: -0.5, ndcY: 0 });
    const right = await picking.pick({ viewport: view, ndcX: 0.5, ndcY: 0 });
    frontMaterial.setTextureTransform("map", {
      repeat: [-1, 1],
      offset: [1, 0],
    });
    const mirrored = await samples();
    frontMaterial.setTextureTransform("map", { texCoord: 1 });
    const secondary = await samples();
    frontMaterial.emissiveMap = emission;
    const separateSlots = await samples();
    frontMaterial.setTextureTransform("emissiveMap", {
      texCoord: 1,
      offset: [0.01, 0],
    });
    const secondaryEmission = await samples();
    frontMaterial.setTextureTransform("emissiveMap", null);
    frontMaterial.emissiveMap = null;
    picking.update(scene, view);
    const mirroredLeft = await picking.pick({
      viewport: view,
      ndcX: -0.5,
      ndcY: 0,
    });
    const mirroredRight = await picking.pick({
      viewport: view,
      ndcX: 0.5,
      ndcY: 0,
    });
    frontMaterial.setTextureTransform("map", null);
    frontMaterial.alphaCutoff = 0;
    const zero = await samples();
    frontMaterial.alphaCutoff = null;
    const disabled = await samples();
    // Hide the caster from the colour pass and read its shadow on a white receiver.
    scene.remove(back);
    const receiver = new Mesh(geometry, receiverMaterial);
    receiver.transform.position.z = -0.5;
    receiver.receiveShadow = true;
    receiver.castShadow = false;
    const sun = new DirectionalLight({
      castShadow: true,
      shadow: { extent: 2, mapSize: 64, far: 10 },
    });
    sun.transform.position.z = 2;
    scene.add(receiver, sun);
    frontMaterial.colorWrite = false;
    frontMaterial.depthWrite = false;

    resolveWorldTransforms(scene);
    front.castShadow = true;
    frontMaterial.alphaCutoff = 0.5;
    const shadow = await samples();
    frontMaterial.setTextureTransform("map", {
      repeat: [-1, 1],
      offset: [1, 0],
    });
    const mirroredShadow = await samples();
    frontMaterial.setTextureTransform("map", { texCoord: 1 });
    const secondaryShadow = await samples();
    frontMaterial.setTextureTransform("map", null);
    const vertexColors = new Float32Array(geometry.vertexCount * 4);
    for (let index = 0; index < geometry.vertexCount; index++) {
      vertexColors.set(
        [0, 1, 0, geometry.positions[index * 3] < 0 ? 0 : 1],
        index * 4,
      );
    }
    geometry.colors = vertexColors;
    frontMaterial.vertexColors = true;
    frontMaterial.map = null;
    frontMaterial.baseColor.fill(1);
    const vertexShadow = await samples();
    scene.remove(receiver, sun);
    scene.add(back);
    scene.ambientLight.fill(1);
    frontMaterial.colorWrite = frontMaterial.depthWrite = true;
    frontMaterial.metalness = 0;
    frontMaterial.emissive.fill(0);
    const vertexOnly = await samples();
    const picks = async () => {
      picking.update(scene, view);
      const left = await picking.pick({ viewport: view, ndcX: -0.5, ndcY: 0 });
      const right = await picking.pick({ viewport: view, ndcX: 0.5, ndcY: 0 });
      return [left.nodeId === back.id, right.nodeId === front.id];
    };
    const vertexPick = await picks();
    if (!texture.data) throw new Error("Missing alpha fixture bytes");
    texture.data[3] = 255;
    texture.data[7] = 0;
    texture.markDirty();
    frontMaterial.map = texture;
    const combined = await samples();
    const combinedPick = await picks();
    frontMaterial.setTextureTransform("map", {
      repeat: [-1, 1],
      offset: [1, 0],
    });
    const transformed = await samples();
    const transformedPick = await picks();
    return {
      overridden,
      protectedFront,
      restored,
      overridePickedFront: overridePick.nodeId === front.id,
      transformed,
      transformedPick,
      mirrored,
      mirroredShadow,
      secondary,
      separateSlots,
      secondaryEmission,
      secondaryShadow,
      mirroredPicks: [
        mirroredLeft.nodeId === front.id,
        mirroredRight.nodeId === back.id,
      ],
      vertexShadow,
      vertexOnly,
      vertexPick,
      combined,
      combinedPick,
      shadow,
      masked,
      sheared,
      zero,
      disabled,
      picked: [left.nodeId === back.id, right.nodeId === front.id],
    };
  } finally {
    override.dispose();
    picking.dispose();
    receiverMaterial.dispose();
    geometry.dispose();
    texture.dispose();
    emission.dispose();
    frontMaterial.dispose();
    backMaterial.dispose();
    target.dispose();
    renderer.dispose();
  }
}
