import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShadowMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerShadowPipeline,
  registerGlShadowAtlas,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  SunLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** A fully shadowed receiver moves across both custom splits and the far transition. */
export async function probeCascadeFade(backend: "webgl" | "webgpu") {
  registerGlShadowAtlas();
  registerShadowPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  await renderer.initialize({ canvas });
  renderer.resize(16, 16);
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 5,
    });
  camera.position.set(0, 0, 4);
  camera.updateProjectionMatrix();
  const geometry = planeGeometry({ width: 2, height: 2 }),
    half = planeGeometry({ width: 4, height: 4 });
  const material = new ShadowMaterial(),
    hidden = new UnlitMaterial({
      shadowSide: "double",
      colorWrite: false,
      depthWrite: false,
    });
  const receiver = new Mesh(geometry, material),
    blocker = new Mesh(half, hidden);
  const builder = new NodeMaterialBuilder();
  const visibility = builder.directionalShadow(
    builder.binary(
      "add",
      builder.attribute("position"),
      builder.uniform("offset", "vec3"),
    ),
    builder.attribute("normal"),
  );
  builder.output.color = builder.vec4(visibility, visibility, visibility, 1);
  const nodeMaterial = builder.build();
  const nodeReceiver = new Mesh(geometry, nodeMaterial);
  nodeReceiver.castShadow = false;
  nodeReceiver.visible = false;
  receiver.castShadow = false;
  blocker.position.set(0, 0, 3);
  const sun = new SunLight({
    castShadow: true,
    shadow: {
      mapSize: 64,
      cascades: 2,
      cascadeDistance: 4,
      cascadeFade: 0.5,
      cascadeBreaks: () => [0.5, 1],
      far: 6,
      bias: 0,
    },
  });
  sun.position.set(0, 0, 2);
  scene.add(camera, receiver, nodeReceiver, blocker, sun);
  const target = new RenderTarget({ width: 16, height: 16 });
  const sampleRow = async (depth: number) => {
    receiver.position.set(0, 0, 4 - depth);
    nodeReceiver.position.copy(receiver.position);
    nodeMaterial.setUniform("offset", [0, 0, 4 - depth]);
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [1, 1, 1, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return Array.from({ length: 16 }, (_, x) => bytes[(8 * 16 + x) * 4]);
  };
  try {
    const values = [];
    for (const depth of [1.75, 2, 2.5, 3, 3.25, 3.5, 3.75, 4, 4.25])
      values.push((await sampleRow(depth))[8]);
    // Move the same sun into the extra-light slots with an unshadowed primary.
    const primary = new SunLight({ castShadow: false });
    scene.remove(sun);
    scene.add(primary, sun);
    const extraValues = [];
    for (const depth of [1.75, 2, 2.5, 3, 3.25, 3.5, 3.75, 4, 4.25])
      extraValues.push((await sampleRow(depth))[8]);
    scene.remove(primary);
    receiver.visible = false;
    nodeReceiver.visible = true;
    const nodeValues = [];
    for (const depth of [1.75, 2, 2.5, 3, 3.25, 3.5, 3.75, 4, 4.25])
      nodeValues.push((await sampleRow(depth))[8]);
    receiver.visible = true;
    nodeReceiver.visible = false;
    sun.shadow.cascadeFade = 0;
    const hard = (await sampleRow(3.75))[8];
    receiver.visible = false;
    nodeReceiver.visible = true;
    const hardNode = [];
    for (const depth of [1.75, 2.5, 3.75, 4.25])
      hardNode.push((await sampleRow(depth))[8]);
    receiver.visible = true;
    nodeReceiver.visible = false;
    // With the light parallel to the camera, translating the receiver in depth
    // keeps each tile's filter pattern stationary while its blend weight changes.
    sun.shadow.cascadeFade = 0.5;
    sun.shadow.mapSize = 8;
    blocker.position.set(-1.8, 0, 3.8);
    const nearEdge = await sampleRow(1);
    const midpoint = await sampleRow(1.525);
    const farEdge = await sampleRow(2);
    blocker.position.set(0, 0, 3);
    sun.shadow.mapSize = 64;
    sun.position.set(4, 0, 1);
    const movedSun = (await sampleRow(3))[8];
    camera.near = 1;
    camera.updateProjectionMatrix();
    sun.position.set(0, 0, 2);
    sun.shadow.cascadeFade = 0.1;
    sun.shadow.cascadeBreaks = undefined;
    const solarRows: number[][][] = [];
    for (const [start, end] of [
      [2.125, 2.25],
      [3.825, 4],
    ]) {
      const overlap = end === 2.25;
      blocker.position.set(overlap ? -1.8 : 0, 0, 3.8);
      sun.shadow.mapSize = overlap ? 8 : 64;
      const rows: number[][] = [];
      for (const t of [0, 0.25, 0.5, 0.75, 1])
        rows.push(await sampleRow(start + (end - start) * t));
      solarRows.push(rows);
    }
    return {
      values,
      extraValues,
      nodeValues,
      hardNode,
      hard,
      nearEdge,
      midpoint,
      farEdge,
      movedSun,
      solarRows,
    };
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    half.dispose();
    material.dispose();
    nodeMaterial.dispose();
    hidden.dispose();
  }
}

declare global {
  interface Window {
    cascadeFadeProbe: typeof probeCascadeFade;
  }
}
window.cascadeFadeProbe = probeCascadeFade;
document.body.dataset["cascadeFade"] = "ready";
